"""Validate the bootstrap guide's config example and metadata boundary.

Bootstrap is performed by an agent following the guide, not by a runtime
installer; these checks do not exercise an actual installation or GitHub.
"""

import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def assert_preserved(test, before, after):
    for key, value in before.items():
        test.assertIn(key, after)
        if isinstance(value, dict):
            test.assertIsInstance(after[key], dict)
            assert_preserved(test, value, after[key])
        else:
            test.assertEqual(after[key], value)


class BootstrapGuidanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.guide = (ROOT / "INSTALL.md").read_text(encoding="utf-8")
        cls.normalized_guide = re.sub(r"\s+", " ", cls.guide)

    def test_documented_source_merge_preserves_all_existing_settings(self):
        guide = self.guide
        blocks = re.findall(r"```json\n(.*?)\n```", guide, re.DOTALL)
        self.assertEqual(len(blocks), 2)
        before, after = (json.loads(block) for block in blocks)
        assert_preserved(self, before, after)
        self.assertEqual(after["preferences"]["optionalModulesSetup"], "pending")
        self.assertEqual(after["preferences"]["approvalChoice"], "leave-unchanged")
        self.assertEqual(after["installedModules"], ["example"])
        self.assertEqual(after["source"]["repository"], "https://github.com/example/odk")
        self.assertEqual(after["source"]["release"], "v1.2.3")
        self.assertNotIn("commit", after["source"])
        self.assertIn(
            "preserve all existing settings, installed-module selections, preferences, "
            "and approval-related values",
            self.normalized_guide,
        )
        self.assertIn(
            "Do not change workspace or user-wide VS Code approval settings",
            self.normalized_guide,
        )

    def test_default_release_selection_includes_prereleases_and_uses_semver(self):
        for required in (
            "published releases",
            "Exclude drafts, but include",
            "pre-releases",
            "SemVer precedence",
            "`v2.0.0` > `v2.0.0-rc.2`",
            "`v2.0.0-rc.10` > `v2.0.0-rc.2`",
            "Build metadata does not affect",
            "equal precedence",
            "stable-only “latest” endpoint",
        ):
            with self.subTest(required=required):
                self.assertIn(required, self.normalized_guide)

    def test_explicit_release_contract_rejects_arbitrary_refs(self):
        for required in (
            "exact `v`-prefixed",
            "published release",
            "Branches, arbitrary commits",
            "shortened SHAs",
            "tags that do not identify a published release",
            "Never interpret a branch, commit, or unassociated tag",
        ):
            with self.subTest(required=required):
                self.assertIn(required, self.normalized_guide)

    def test_release_snapshot_is_transient_and_rechecked_before_writes(self):
        for required in (
            "Resolve the selected release tag to its full commit SHA",
            "for this installation operation only",
            "Use that resolved SHA to retrieve",
            "Keep the SHA transient",
            "must not be written to project configuration",
            "Before any target write, recheck",
            "still resolves to the same SHA",
            "stop without writing",
        ):
            with self.subTest(required=required):
                self.assertIn(required, self.normalized_guide)

    def test_source_discovery_and_retrieval_failures_stop_without_writes(self):
        for required in (
            "If release discovery, validation, or lookup fails",
            "stop without writing any files",
            "If the release or source cannot be retrieved",
            "Do not fall back to another repository, release, branch, or commit",
            "stop before writing any destination",
        ):
            with self.subTest(required=required):
                self.assertIn(required, self.normalized_guide)

    def test_installation_uses_inventory_and_protects_runtime_data(self):
        for required in (
            "complete source-to-destination inventory",
            "use its `files` mappings",
            "core only",
            "`runtimeDataRoots` array",
            "no installation destination may equal, be inside, or be an",
            "including `.opendevkit/wiki/`",
            "Do not install optional agents, skills",
        ):
            with self.subTest(required=required):
                self.assertIn(required, self.normalized_guide)
        inventory = json.loads(
            (ROOT / ".opendevkit/agents/core-installation.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertTrue(inventory["files"])
        self.assertTrue(all(entry["host"] in ("core", "github-copilot")
                            for entry in inventory["files"]))
        destinations = [entry["installAs"] for entry in inventory["files"]]
        self.assertEqual(len(destinations), len(set(destinations)))

    def test_catalog_metadata_is_distinct_from_module_assets(self):
        for required in (
            "Read the inventory's agent catalog",
            "lightweight module manifests and guides",
            "Do not install optional agents, skills,",
            "Project-local optional-module installation is handled later by",
        ):
            with self.subTest(required=required):
                self.assertIn(required, self.normalized_guide)

        catalog = json.loads(
            (ROOT / ".opendevkit/agents/manifest.json").read_text(encoding="utf-8")
        )
        metadata = set()
        functional = set()
        for module in catalog["optionalModules"].values():
            metadata.update((module["manifest"], module["installGuide"]))
            manifest = json.loads((ROOT / module["manifest"]).read_text(encoding="utf-8"))
            for entry in manifest["files"]:
                functional.update((entry["source"], entry["installAs"]))
        self.assertTrue(metadata)
        self.assertTrue(all((ROOT / path).is_file() for path in metadata))
        self.assertTrue(metadata.isdisjoint(functional))
        self.assertIn("release catalog", self.normalized_guide)
        self.assertIn("functional optional-module assets", self.normalized_guide)


if __name__ == "__main__":
    unittest.main()
