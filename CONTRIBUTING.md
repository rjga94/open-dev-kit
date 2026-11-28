# Contributing to ODK

## Creating a module

Each optional module has this base source structure:

```text
.opendevkit/modules/<module>/
  manifest.json
  install.md
  core/
    agent.core.md
  adapters/
    github-copilot/
      odk-<module>.agent.md
```

- `manifest.json` identifies the module, declares its runtime data roots and installable file mappings, and references its adapter files by ID.
- `install.md` describes prerequisites, module-specific setup questions (or explicitly states there are none), and installation verification.
- `core/agent.core.md` describes the agent's responsibilities, boundaries, and how it reports results and clarification needs to ODK.
- The GitHub Copilot adapter profile describes the agent and points to its installed shared instructions. Its YAML frontmatter must explicitly contain `user-invocable: false` and `disable-model-invocation: false`, so it is hidden from the picker but available for delegation. Use plain top-level keys and unquoted boolean values for these flags.

Add shared workflows, standards, adapter skills, and other supported adapters only when needed. Register the module's manifest and install guide in `.opendevkit/agents/manifest.json` and include both as metadata in `.opendevkit/agents/core-installation.json`.

## Module maintenance

ODK modules separate shared behavior from host-specific integration. Put host-independent guidance and workflows in a module's `core/`; put host-specific agent/profile and command or skill packaging in `adapters/<host>/`.

Treat files in the module source tree as canonical. `.opendevkit/agents/manifest.json` is the central discovery catalog: each optional-module entry points to that module's `manifest.json` and `install.md`. A module manifest uses `schemaVersion: 1`, an `id` matching its catalog key, and a `files` array of unique `{id, source, installAs, host}` records (`host` is `core` or a declared adapter). Adapter agent and skill metadata refer to those file IDs rather than repeating paths; each declared source and destination appears in one mapping only. The module-owned manifest alone declares installable sources and their `installAs` destinations, including host-adapter mappings; do not duplicate file mappings in the central catalog or prose. Maintain the sources and module manifest; do not treat installed copies as the source of truth.

Keep project runtime data (for example, data created when a module is used in a consuming project) separate from ODK's module definitions, workflows, and adapter assets. Each module manifest must declare every project-relative runtime data directory in `runtimeDataRoots`, or `[]` if it has none. Managed destinations must not equal, contain, or be inside any declared data root, including through symlinks. Only claim support for host adapters that actually exist and have been validated; do not imply support for hosts without an adapter.

Before completing a module change:

- Check references in canonical sources for accuracy and confirm referenced files and paths exist.
- Parse `.opendevkit/agents/manifest.json` as JSON and verify every declared source and template exists.
- Check that each adapter's declared commands map to its skills, and that source-to-`installAs` destinations match the intended install layout.
- Run `python3 scripts/validate_module_manifests.py` and `python3 -m unittest discover -s tests -p 'test_module_manifest_validator.py'` to validate module references, source paths, safe destinations, and duplicate targets.
- Update relevant OpenSpec behavior contracts when observable module behavior changes; source-organization-only changes do not require a capability change.
- Run focused validation for the changed module and affected adapter (such as manifest/reference checks and relevant tests or install checks), then check the diff for whitespace errors.

This guidance is for maintaining ODK in this repository only. It is not installed into projects that use ODK.
