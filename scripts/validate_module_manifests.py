#!/usr/bin/env python3
"""Validate the ODK core installation inventory and module-owned install manifests."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path, PurePosixPath
from typing import Any


DEFAULT_CATALOG = ".opendevkit/agents/manifest.json"
DEFAULT_CORE_INVENTORY = ".opendevkit/agents/core-installation.json"
PATH_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")


def _safe_relative_path(value: Any, label: str, errors: list[str]) -> str | None:
    if not isinstance(value, str) or not value:
        errors.append(f"{label}: expected a non-empty relative path")
        return None
    if (
        "\\" in value
        or ":" in value
        or PATH_CONTROL_CHARS.search(value)
        or value.startswith("/")
    ):
        errors.append(f"{label}: unsafe path {value!r}")
        return None
    path = PurePosixPath(value)
    if any(part in ("", ".", "..") for part in value.split("/")):
        errors.append(f"{label}: path must not contain empty, '.' or '..' components")
        return None
    if path.as_posix() != value or ".git" in path.parts:
        errors.append(f"{label}: unsafe or non-canonical path {value!r}")
        return None
    return value


def _read_json(root: Path, relative_path: str, label: str,
               errors: list[str]) -> Any | None:
    path = root / relative_path
    try:
        resolved = path.resolve(strict=True)
        resolved.relative_to(root.resolve())
    except (OSError, ValueError):
        errors.append(f"{label}: file does not exist inside repository: {relative_path}")
        return None
    if not resolved.is_file():
        errors.append(f"{label}: not a file: {relative_path}")
        return None
    try:
        return json.loads(resolved.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        errors.append(f"{label}: cannot read valid JSON ({exc})")
        return None


def _check_source(root: Path, source: Any, label: str,
                  errors: list[str]) -> str | None:
    relative = _safe_relative_path(source, label, errors)
    if relative is None:
        return None
    path = root / relative
    try:
        resolved = path.resolve(strict=True)
        resolved.relative_to(root.resolve())
    except (OSError, ValueError):
        errors.append(f"{label}: source does not exist inside repository: {relative}")
        return relative
    if not resolved.is_file():
        errors.append(f"{label}: source is not a file: {relative}")
    return relative


def _check_destination(destination: Any, label: str,
                       errors: list[str]) -> str | None:
    return _safe_relative_path(destination, label, errors)


def _validate_copilot_profile(root: Path, source: str, label: str,
                              errors: list[str]) -> None:
    try:
        path = (root / source).resolve(strict=True)
        path.relative_to(root)
        lines = path.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeError, ValueError) as exc:
        errors.append(f"{label}: cannot read profile inside repository ({exc})")
        return
    if not lines or lines[0].strip() != "---":
        errors.append(f"{label}: missing YAML frontmatter")
        return
    try:
        end = next(i for i, line in enumerate(lines[1:], 1) if line.strip() == "---")
    except StopIteration:
        errors.append(f"{label}: missing closing YAML frontmatter delimiter")
        return

    flags = {"user-invocable": [], "disable-model-invocation": []}
    for line in lines[1:end]:
        if not line.strip() or line.lstrip().startswith("#") or line[0].isspace():
            continue
        match = re.match(r"^([A-Za-z][A-Za-z0-9_-]*):(?:\s|$)(.*)$", line)
        if not match:
            errors.append(f"{label}: unsupported top-level frontmatter entry {line!r}")
            continue
        key, value = match.groups()
        if key in flags:
            flags[key].append(value)
    for key, values in flags.items():
        if len(values) != 1 or not re.fullmatch(r"false\s*(?:#.*)?", values[0]):
            errors.append(f"{label}: {key} must be declared once as the boolean false")


def _validate_core_inventory(
    root: Path,
    inventory_path: str,
    errors: list[str],
    all_targets: dict[str, str],
) -> dict[str, dict[str, Any]]:
    inventory_relative = _safe_relative_path(
        inventory_path, "core inventory path", errors
    )
    if inventory_relative is None:
        return {}
    inventory = _read_json(root, inventory_relative, "core inventory", errors)
    if not isinstance(inventory, dict):
        if inventory is not None:
            errors.append("core inventory: expected a JSON object")
        return {}
    if inventory.get("schemaVersion") != 1:
        errors.append("core inventory: schemaVersion must be 1")
    files = inventory.get("files")
    if not isinstance(files, list):
        errors.append("core inventory: files must be an array")
        return {}

    adapters = inventory.get("adapters")
    if not isinstance(adapters, dict):
        errors.append("core inventory: adapters must be an object")
        adapters = {}
    for adapter_id, adapter in adapters.items():
        if not isinstance(adapter_id, str) or not adapter_id:
            errors.append("core inventory: adapter ids must be non-empty strings")
        if not isinstance(adapter, dict):
            errors.append(f"core inventory adapter {adapter_id!r}: expected an object")

    file_by_id: dict[str, dict[str, Any]] = {}
    by_source: dict[str, dict[str, Any]] = {}
    for index, file_entry in enumerate(files):
        label = f"core inventory files[{index}]"
        if not isinstance(file_entry, dict):
            errors.append(f"{label}: expected an object")
            continue
        file_id = file_entry.get("id")
        if not isinstance(file_id, str) or not file_id:
            errors.append(f"{label}: id must be a non-empty string")
        elif file_id in file_by_id:
            errors.append(f"{label}: duplicate file id {file_id!r}")
        else:
            file_by_id[file_id] = file_entry

        source = _safe_relative_path(file_entry.get("source"), f"{label} source", errors)
        if source is not None:
            _check_source(root, source, f"{label} source", errors)
            by_source[source] = file_entry
        target = _check_destination(
            file_entry.get("installAs"), f"{label} installAs", errors
        )
        host = file_entry.get("host")
        valid_hosts = {"core", *(
            adapter_id for adapter_id in adapters
            if isinstance(adapter_id, str) and adapter_id
        )}
        if not isinstance(host, str) or host not in valid_hosts:
            errors.append(
                f"{label}: host must be 'core' or a declared adapter"
            )
        kind = file_entry.get("kind")
        if not isinstance(kind, str) or kind not in {
            "core", "metadata", "configuration"
        }:
            errors.append(
                f"{label}: kind must be 'core', 'metadata' or 'configuration'"
            )
        if target is not None:
            previous = all_targets.get(target)
            if previous is not None:
                errors.append(
                    f"{label}: duplicate install target {target!r} "
                    f"(also declared by {previous})"
                )
            else:
                all_targets[target] = label

    for adapter_id, adapter in adapters.items():
        if not isinstance(adapter, dict):
            continue
        adapter_label = f"core inventory adapter {adapter_id!r}"
        profiles = adapter.get("agentProfiles")
        if not isinstance(profiles, list):
            errors.append(f"{adapter_label}: agentProfiles must be an array")
        else:
            for file_id in profiles:
                declared = file_by_id.get(file_id) if isinstance(file_id, str) else None
                if declared is None:
                    errors.append(
                        f"{adapter_label}: agentProfiles must reference declared file ids"
                    )
                elif declared.get("host") != adapter_id:
                    errors.append(
                        f"{adapter_label}: agentProfiles must reference adapter files"
                    )
        commands = adapter.get("commands")
        if not isinstance(commands, list) or not all(
            isinstance(item, str) and item for item in commands
        ):
            errors.append(f"{adapter_label}: commands must be an array of names")
        skills = adapter.get("skills")
        if not isinstance(skills, list):
            errors.append(f"{adapter_label}: skills must be an array")
            continue
        for index, skill in enumerate(skills):
            skill_label = f"{adapter_label} skills[{index}]"
            if not isinstance(skill, dict):
                errors.append(f"{skill_label}: expected an object")
                continue
            if not isinstance(skill.get("name"), str) or not skill["name"]:
                errors.append(f"{skill_label}: name must be a non-empty string")
            file_id = skill.get("file")
            declared = file_by_id.get(file_id) if isinstance(file_id, str) else None
            if declared is None:
                errors.append(f"{skill_label}: file must reference a declared file id")
            elif declared.get("host") != adapter_id:
                errors.append(f"{skill_label}: file must reference its adapter's file")

    inventory_entry = by_source.get(inventory_relative)
    if (
        inventory_entry is None
        or inventory_entry.get("kind") != "metadata"
        or inventory_entry.get("installAs") != inventory_relative
    ):
        errors.append(
            "core inventory: inventory must map itself as metadata to its source path"
        )
    return by_source


def validate_catalog(
    root: Path,
    catalog_path: str = DEFAULT_CATALOG,
    core_inventory_path: str = DEFAULT_CORE_INVENTORY,
) -> list[str]:
    """Return all catalog/module validation errors; an empty list means valid."""
    root = root.resolve()
    errors: list[str] = []
    all_targets: dict[str, str] = {}
    core_by_source = _validate_core_inventory(
        root, core_inventory_path, errors, all_targets
    )
    catalog_relative = _safe_relative_path(catalog_path, "catalog path", errors)
    if catalog_relative is None:
        return errors
    catalog_entry = core_by_source.get(catalog_relative)
    if (
        catalog_entry is None
        or catalog_entry.get("kind") != "metadata"
        or catalog_entry.get("installAs") != catalog_relative
    ):
        errors.append(
            "catalog: catalog must be included as metadata in the core inventory"
        )
    metadata_sources = {
        source for source, entry in core_by_source.items()
        if entry.get("kind") == "metadata"
    }
    catalog = _read_json(root, catalog_relative, "catalog", errors)
    if not isinstance(catalog, dict):
        if catalog is not None:
            errors.append("catalog: expected a JSON object")
        return errors
    if catalog.get("schemaVersion") != 1:
        errors.append("catalog: schemaVersion must be 1")
    modules = catalog.get("optionalModules")
    if not isinstance(modules, dict):
        errors.append("catalog: optionalModules must be an object")
        return errors

    data_roots: dict[str, str] = {}
    for module_id, reference in modules.items():
        label = f"module {module_id!r}"
        if (not isinstance(module_id, str) or not module_id
                or "/" in module_id or "\\" in module_id
                or module_id in (".", "..")):
            errors.append(f"{label}: invalid module id")
            continue
        if not isinstance(reference, dict):
            errors.append(f"{label}: catalog reference must be an object")
            continue

        manifest_path = _safe_relative_path(
            reference.get("manifest"), f"{label} manifest reference", errors
        )
        guide_path = _safe_relative_path(
            reference.get("installGuide"), f"{label} installGuide reference", errors
        )
        base = f".opendevkit/modules/{module_id}"
        if manifest_path != f"{base}/manifest.json":
            errors.append(f"{label}: manifest reference must be {base}/manifest.json")
        if guide_path != f"{base}/install.md":
            errors.append(f"{label}: installGuide reference must be {base}/install.md")
        if guide_path is not None:
            guide_entry = core_by_source.get(guide_path)
            if (
                guide_entry is None
                or guide_entry.get("kind") != "metadata"
                or guide_entry.get("installAs") != guide_path
            ):
                errors.append(
                    f"{label}: install guide must be included as metadata "
                    "in the core inventory"
                )
            guide_file = root / guide_path
            try:
                guide_resolved = guide_file.resolve(strict=True)
                guide_resolved.relative_to(root)
                if not guide_resolved.is_file():
                    raise ValueError
            except (OSError, ValueError):
                errors.append(f"{label}: install guide does not exist inside repository: {guide_path}")

        if manifest_path is None:
            continue
        manifest_entry = core_by_source.get(manifest_path)
        if (
            manifest_entry is None
            or manifest_entry.get("kind") != "metadata"
            or manifest_entry.get("installAs") != manifest_path
        ):
            errors.append(
                f"{label}: manifest must be included as metadata "
                "in the core inventory"
            )
        manifest = _read_json(root, manifest_path, f"{label} manifest", errors)
        if not isinstance(manifest, dict):
            if manifest is not None:
                errors.append(f"{label} manifest: expected a JSON object")
            continue
        if manifest.get("schemaVersion") != 1:
            errors.append(f"{label} manifest: schemaVersion must be 1")
        if manifest.get("id") != module_id:
            errors.append(f"{label} manifest: id must match catalog key {module_id!r}")

        roots = manifest.get("runtimeDataRoots")
        if not isinstance(roots, list):
            errors.append(f"{label} manifest: runtimeDataRoots must be an array")
        else:
            for index, value in enumerate(roots):
                root_label = f"{label} manifest runtimeDataRoots[{index}]"
                data_root = _safe_relative_path(value, root_label, errors)
                if data_root is not None:
                    if data_root in data_roots:
                        errors.append(f"{root_label}: duplicate runtime data root {data_root!r}")
                    else:
                        data_roots[data_root] = root_label

        files = manifest.get("files")
        if not isinstance(files, list):
            errors.append(f"{label} manifest: files must be an array")
            continue
        file_by_id: dict[str, dict[str, Any]] = {}
        for index, file_entry in enumerate(files):
            file_label = f"{label} manifest files[{index}]"
            if not isinstance(file_entry, dict):
                errors.append(f"{file_label}: expected an object")
                continue
            file_id = file_entry.get("id")
            if not isinstance(file_id, str) or not file_id:
                errors.append(f"{file_label}: id must be a non-empty string")
            elif file_id in file_by_id:
                errors.append(f"{file_label}: duplicate file id {file_id!r}")
            else:
                file_by_id[file_id] = file_entry
            source = _check_source(
                root, file_entry.get("source"), f"{file_label} source", errors
            )
            if source in metadata_sources:
                errors.append(
                    f"{file_label}: source must not be lightweight core metadata"
                )
            target = _check_destination(
                file_entry.get("installAs"), f"{file_label} installAs", errors
            )
            host = file_entry.get("host")
            adapters = manifest.get("adapters")
            valid_hosts = {"core"}
            if isinstance(adapters, dict):
                valid_hosts.update(adapters.keys())
            if not isinstance(host, str) or host not in valid_hosts:
                errors.append(f"{file_label}: host must be 'core' or a declared adapter")
            if target is not None:
                previous = all_targets.get(target)
                if previous is not None:
                    errors.append(
                        f"{file_label}: duplicate install target {target!r} "
                        f"(also declared by {previous})"
                    )
                else:
                    all_targets[target] = file_label

        if "readinessWorkflow" in manifest:
            readiness_workflow = manifest["readinessWorkflow"]
            if not isinstance(readiness_workflow, str) or not readiness_workflow:
                errors.append(
                    f"{label} manifest: readinessWorkflow must reference a declared file id"
                )
            elif readiness_workflow not in file_by_id:
                errors.append(
                    f"{label} manifest: readinessWorkflow must reference a declared file id"
                )

        adapters = manifest.get("adapters")
        if not isinstance(adapters, dict):
            errors.append(f"{label} manifest: adapters must be an object")
            continue
        if "github-copilot" not in adapters:
            errors.append(f"{label} manifest: github-copilot adapter is required")
        for adapter_id, adapter in adapters.items():
            adapter_label = f"{label} adapter {adapter_id!r}"
            if not isinstance(adapter, dict):
                errors.append(f"{adapter_label}: expected an object")
                continue
            agent = adapter.get("agent")
            if not isinstance(agent, dict):
                errors.append(f"{adapter_label}: agent must be an object")
            else:
                for field, expected_host in (
                    ("specialistFile", "core"),
                    ("profileFile", adapter_id),
                ):
                    file_id = agent.get(field)
                    declared = file_by_id.get(file_id) if isinstance(file_id, str) else None
                    if declared is None:
                        errors.append(f"{adapter_label}: {field} must reference a declared file id")
                    elif declared.get("host") != expected_host:
                        errors.append(
                            f"{adapter_label}: {field} must reference a {expected_host!r} file"
                        )
                    if adapter_id == "github-copilot" and declared is not None:
                        expected_source = (
                            f"{base}/core/agent.core.md" if field == "specialistFile"
                            else f"{base}/adapters/github-copilot/odk-{module_id}.agent.md"
                        )
                        if declared.get("source") != expected_source:
                            errors.append(
                                f"{adapter_label}: {field} must reference {expected_source}"
                            )
                        elif field == "profileFile":
                            _validate_copilot_profile(root, expected_source, adapter_label, errors)
            commands = adapter.get("commands")
            if not isinstance(commands, list) or not all(
                isinstance(item, str) and item for item in commands
            ):
                errors.append(f"{adapter_label}: commands must be an array of names")
            skills = adapter.get("skills")
            if not isinstance(skills, list):
                errors.append(f"{adapter_label}: skills must be an array")
                continue
            for index, skill in enumerate(skills):
                skill_label = f"{adapter_label} skills[{index}]"
                if not isinstance(skill, dict):
                    errors.append(f"{skill_label}: expected an object")
                    continue
                file_id = skill.get("file")
                declared = file_by_id.get(file_id) if isinstance(file_id, str) else None
                if declared is None:
                    errors.append(f"{skill_label}: file must reference a declared file id")
                elif declared.get("host") != adapter_id:
                    errors.append(f"{skill_label}: file must reference its adapter's file")

    def resolve_destination(path: str, label: str) -> Path | None:
        try:
            resolved = (root / path).resolve()
            resolved.relative_to(root)
            return resolved
        except (OSError, RuntimeError, ValueError):
            errors.append(f"{label}: path resolves outside repository or cannot be resolved: {path}")
            return None

    resolved_roots = {
        path: resolve_destination(path, label) for path, label in data_roots.items()
    }
    for path, label in all_targets.items():
        target = resolve_destination(path, label)
        if target is None:
            continue
        for data_root, resolved_root in resolved_roots.items():
            if resolved_root is not None and (
                target == resolved_root
                or target in resolved_root.parents
                or resolved_root in target.parents
            ):
                errors.append(f"{label}: install target {path!r} overlaps runtime data root {data_root!r}")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--catalog", default=DEFAULT_CATALOG)
    parser.add_argument("--core-inventory", default=DEFAULT_CORE_INVENTORY)
    args = parser.parse_args()
    errors = validate_catalog(args.root, args.catalog, args.core_inventory)
    if errors:
        print("\n".join(f"ERROR: {error}" for error in errors), file=sys.stderr)
        return 1
    print(
        "Valid core installation inventory, module catalog and manifests: "
        f"{args.catalog}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
