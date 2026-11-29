"""Focused standard-library tests for module catalog and mapping validation."""

import json
import tempfile
import unittest
from pathlib import Path

from scripts.validate_module_manifests import validate_catalog


ROOT = Path(__file__).resolve().parents[1]


class ModuleManifestValidatorTests(unittest.TestCase):
    def test_current_catalog_is_valid(self):
        self.assertEqual(validate_catalog(ROOT), [])

    def test_browser_use_metadata_installs_hidden_specialist(self):
        catalog = json.loads((ROOT / ".opendevkit/agents/manifest.json").read_text())
        entry = catalog["optionalModules"]["browser-use"]
        manifest = json.loads((ROOT / entry["manifest"]).read_text())
        inventory = json.loads((ROOT / ".opendevkit/agents/core-installation.json").read_text())
        metadata_sources = {
            item["source"] for item in inventory["files"] if item["kind"] == "metadata"
        }
        self.assertTrue({entry["manifest"], entry["installGuide"]} <= metadata_sources)
        files = {item["id"]: item for item in manifest["files"]}
        adapter = manifest["adapters"]["github-copilot"]["agent"]
        self.assertFalse(adapter["userInvocable"])
        self.assertEqual(files[adapter["profileFile"]]["installAs"],
                         ".github/agents/odk-browser-use.agent.md")
        self.assertTrue((ROOT / files["chrome"]["source"]).is_file())
        self.assertIn("odkBrowserUse/*", adapter["tools"])

    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        (self.root / ".opendevkit/agents").mkdir(parents=True)
        (self.root / ".opendevkit/modules/wiki").mkdir(parents=True)
        (self.root / "source.md").write_text("source", encoding="utf-8")
        self.catalog_path = ".opendevkit/agents/manifest.json"
        self.module_path = ".opendevkit/modules/wiki/manifest.json"
        self.guide_path = ".opendevkit/modules/wiki/install.md"
        self.agent_path = ".opendevkit/modules/wiki/core/agent.core.md"
        self.profile_path = (
            ".opendevkit/modules/wiki/adapters/github-copilot/odk-wiki.agent.md"
        )
        for path in (self.agent_path, self.profile_path):
            (self.root / path).parent.mkdir(parents=True, exist_ok=True)
        (self.root / self.guide_path).write_text("guide", encoding="utf-8")
        (self.root / self.agent_path).write_text("agent instructions", encoding="utf-8")
        self.profile = (
            "---\nname: ODK Wiki\ndescription: Wiki agent\n"
            "user-invocable: false\ndisable-model-invocation: false\n---\n"
            "Follow the agent instructions.\n"
        )
        (self.root / self.profile_path).write_text(self.profile, encoding="utf-8")
        self.catalog = {
            "schemaVersion": 1,
            "optionalModules": {
                "wiki": {"manifest": self.module_path, "installGuide": self.guide_path}
            },
        }
        self.inventory_path = ".opendevkit/agents/core-installation.json"
        self.inventory = {
            "schemaVersion": 1,
            "files": [
                {"id": "inventory", "source": self.inventory_path,
                 "installAs": self.inventory_path, "host": "core", "kind": "metadata"},
                {"id": "catalog", "source": self.catalog_path,
                 "installAs": self.catalog_path, "host": "core", "kind": "metadata"},
                {"id": "module-manifest", "source": self.module_path,
                 "installAs": self.module_path, "host": "core", "kind": "metadata"},
                {"id": "module-guide", "source": self.guide_path,
                 "installAs": self.guide_path, "host": "core", "kind": "metadata"},
                {"id": "core-adapter", "source": "source.md",
                 "installAs": ".github/agents/odk.agent.md",
                 "host": "github-copilot", "kind": "core"},
            ],
            "adapters": {
                "github-copilot": {
                    "agentProfiles": ["core-adapter"],
                    "commands": [],
                    "skills": [],
                }
            },
        }
        self.module = {
            "schemaVersion": 1,
            "id": "wiki",
            "runtimeDataRoots": [".opendevkit/wiki"],
            "files": [
                {"id": "specialist", "source": self.agent_path,
                 "installAs": self.agent_path, "host": "core"},
                {"id": "profile", "source": self.profile_path,
                 "installAs": ".github/agents/wiki.agent.md", "host": "github-copilot"},
                {"id": "skill", "source": "source.md",
                 "installAs": ".github/skills/wiki/SKILL.md", "host": "github-copilot"},
            ],
            "adapters": {
                "github-copilot": {
                    "agent": {
                        "specialistFile": "specialist",
                        "profileFile": "profile",
                    },
                    "commands": ["wiki"],
                    "skills": [{"name": "wiki", "file": "skill"}],
                }
            },
        }
        self.write_fixtures()

    def tearDown(self):
        self.temp_dir.cleanup()

    def write_fixtures(self):
        (self.root / self.catalog_path).write_text(
            json.dumps(self.catalog), encoding="utf-8"
        )
        (self.root / self.module_path).write_text(
            json.dumps(self.module), encoding="utf-8"
        )
        (self.root / self.inventory_path).write_text(
            json.dumps(self.inventory), encoding="utf-8"
        )

    def errors(self):
        return validate_catalog(self.root)

    def test_required_base_files_and_copilot_adapter(self):
        self.assertEqual(self.errors(), [])
        for path in (self.module_path, self.guide_path, self.agent_path, self.profile_path):
            with self.subTest(path=path):
                original = (self.root / path).read_bytes()
                (self.root / path).unlink()
                self.assertTrue(self.errors())
                (self.root / path).write_bytes(original)

        self.module["adapters"] = {}
        self.write_fixtures()
        self.assertTrue(any("github-copilot" in error for error in self.errors()))

    def test_base_paths_and_adapter_references_must_match(self):
        for field in ("specialistFile", "profileFile"):
            with self.subTest(field=field):
                self.module["adapters"]["github-copilot"]["agent"][field] = "skill"
                self.write_fixtures()
                self.assertTrue(any(field in error for error in self.errors()))
                self.module["adapters"]["github-copilot"]["agent"][field] = (
                    "specialist" if field == "specialistFile" else "profile"
                )
        self.module["files"][1]["source"] = "source.md"
        self.write_fixtures()
        self.assertTrue(any("profileFile" in error for error in self.errors()))

    def test_metadata_must_use_module_base_paths(self):
        self.catalog["optionalModules"]["wiki"]["installGuide"] = "source.md"
        self.write_fixtures()
        self.assertTrue(any("installGuide reference must be" in error for error in self.errors()))
        self.catalog["optionalModules"]["wiki"]["manifest"] = "source.md"
        self.write_fixtures()
        self.assertTrue(any("manifest reference must be" in error for error in self.errors()))

    def test_copilot_profile_flags_are_explicit_false_booleans(self):
        for flag in ("user-invocable", "disable-model-invocation"):
            for value in ("true", "'false'", ""):
                with self.subTest(flag=flag, value=value):
                    replacement = f"{flag}: {value}" if value else ""
                    text = self.profile.replace(f"{flag}: false", replacement)
                    (self.root / self.profile_path).write_text(text, encoding="utf-8")
                    self.assertTrue(any(flag in error for error in self.errors()))
        (self.root / self.profile_path).write_text(
            self.profile.replace("user-invocable: false", "user-invocable: false\nuser-invocable: true"),
            encoding="utf-8",
        )
        self.assertTrue(any("user-invocable" in error for error in self.errors()))

    def test_profile_flags_must_be_in_unambiguous_frontmatter(self):
        for text in (
            self.profile.replace("---\n", "", 1),
            self.profile.replace("user-invocable: false", "'user-invocable': false"),
            self.profile.replace("user-invocable: false", "<<: *defaults\nuser-invocable: false"),
        ):
            with self.subTest(text=text):
                (self.root / self.profile_path).write_text(text, encoding="utf-8")
                self.assertTrue(self.errors())

    def test_valid_readiness_workflow_reference(self):
        self.module["files"].append(
            {"id": "readiness-workflow", "source": "source.md",
             "installAs": ".opendevkit/modules/wiki/readiness.md", "host": "core"}
        )
        self.module["readinessWorkflow"] = "readiness-workflow"
        self.write_fixtures()
        self.assertEqual(self.errors(), [])

    def test_missing_readiness_workflow_reference_fails(self):
        self.module["readinessWorkflow"] = "missing-workflow"
        self.write_fixtures()
        self.assertTrue(any("readinessWorkflow" in error for error in self.errors()))

    def test_absent_readiness_workflow_reference_is_valid(self):
        self.assertNotIn("readinessWorkflow", self.module)
        self.assertEqual(self.errors(), [])

    def test_missing_catalog_manifest_reference_fails(self):
        self.catalog["optionalModules"]["wiki"]["manifest"] = (
            ".opendevkit/modules/missing/manifest.json"
        )
        self.write_fixtures()
        self.assertTrue(any("does not exist" in error for error in self.errors()))

    def test_missing_source_path_fails(self):
        self.module["files"][0]["source"] = "missing.md"
        self.write_fixtures()
        self.assertTrue(any("source does not exist" in error for error in self.errors()))

    def test_unsafe_install_destination_fails(self):
        self.module["files"][0]["installAs"] = "../outside.md"
        self.write_fixtures()
        self.assertTrue(any("installAs" in error and "path" in error
                            for error in self.errors()))

    def test_duplicate_install_target_fails(self):
        self.module["files"][1]["installAs"] = self.module["files"][0]["installAs"]
        self.write_fixtures()
        self.assertTrue(any("duplicate install target" in error for error in self.errors()))

    def test_inventory_includes_metadata_and_host_adapters(self):
        self.assertEqual(self.errors(), [])

    def test_duplicate_core_and_module_destinations_fail(self):
        self.module["files"][1]["installAs"] = ".github/agents/odk.agent.md"
        self.write_fixtures()
        self.assertTrue(any("duplicate install target" in error for error in self.errors()))

    def test_duplicate_core_destinations_fail(self):
        self.inventory["files"][1]["installAs"] = self.inventory["files"][0]["installAs"]
        self.write_fixtures()
        self.assertTrue(any("duplicate install target" in error for error in self.errors()))

    def test_unsafe_core_destination_fails(self):
        self.inventory["files"][0]["installAs"] = "../outside.json"
        self.write_fixtures()
        self.assertTrue(any("installAs" in error and "path" in error
                            for error in self.errors()))

    def test_missing_core_source_fails(self):
        self.inventory["files"][0]["source"] = "missing-inventory.json"
        self.write_fixtures()
        self.assertTrue(any("source does not exist" in error
                            for error in self.errors()))

    def test_module_functional_source_cannot_be_core_metadata(self):
        self.module["files"][0]["source"] = self.module_path
        self.write_fixtures()
        self.assertTrue(any("must not be lightweight core metadata" in error
                            for error in self.errors()))

    def test_module_without_data_has_explicit_empty_roots(self):
        self.module["runtimeDataRoots"] = []
        self.write_fixtures()
        self.assertEqual(self.errors(), [])

    def test_missing_or_unsafe_data_roots_fail(self):
        for value in (None, "wiki", ["../outside"], ["."], [".git/data"]):
            with self.subTest(value=value):
                if value is None:
                    self.module.pop("runtimeDataRoots", None)
                else:
                    self.module["runtimeDataRoots"] = value
                self.write_fixtures()
                self.assertTrue(any("runtimeDataRoots" in error for error in self.errors()))

    def test_managed_targets_cannot_overlap_data_roots(self):
        for target in (".opendevkit/wiki", ".opendevkit/wiki/index.md", ".opendevkit"):
            with self.subTest(target=target):
                self.inventory["files"][4]["installAs"] = target
                self.write_fixtures()
                self.assertTrue(any("overlaps runtime data root" in error for error in self.errors()))

    def test_symlink_alias_cannot_target_data_root(self):
        (self.root / ".opendevkit/wiki").mkdir()
        (self.root / "alias").symlink_to(self.root / ".opendevkit/wiki", target_is_directory=True)
        self.module["files"][0]["installAs"] = "alias/index.md"
        self.write_fixtures()
        self.assertTrue(any("overlaps runtime data root" in error for error in self.errors()))


if __name__ == "__main__":
    unittest.main()
