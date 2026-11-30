"""Check update guidance and registration, not an actual AI-driven update.

The workflow is followed by an agent; these tests inspect its written contract
and inventory metadata. They do not execute release discovery, filesystem
planning, approvals, or update writes.
"""

import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


class UpdateGuidanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workflow = read(".opendevkit/workflows/update.md")
        cls.normalized_workflow = " ".join(cls.workflow.split())

    def test_core_skill_is_routed_and_inventory_owned_without_modules(self):
        profile = read(".github/agents/odk.agent.md")
        orchestrator = read(".opendevkit/agents/orchestrator.md")
        skill = read(".github/skills/odk-update/SKILL.md")
        inventory = json.loads(read(".opendevkit/agents/core-installation.json"))
        adapter = inventory["adapters"]["github-copilot"]
        catalog = json.loads(read(".opendevkit/agents/manifest.json"))
        readiness = next(agent for agent in catalog["coreAgents"]
                         if agent["id"] == "readiness")

        self.assertIn("skills: ['odk-readiness-check', 'odk-update']", profile)
        self.assertIn("/odk-update", orchestrator)
        self.assertIn(
            "whether or not optional modules are installed",
            " ".join(orchestrator.split()),
        )
        self.assertIn("name: odk-update", skill)
        self.assertIn("`.opendevkit/workflows/update.md`", skill)
        self.assertIn("odk-update", adapter["commands"])
        self.assertIn("odk-update", readiness["commands"])
        self.assertIn("Delegate release discovery and the read-only plan to", orchestrator)
        self.assertIn("Readiness applies and verifies only the approved plan", " ".join(skill.split()))
        self.assertIn(
            {"name": "odk-update", "file": "update-skill"}, adapter["skills"]
        )
        entries = {item["id"]: item for item in inventory["files"]}
        self.assertEqual(
            entries["update-skill"]["source"],
            ".github/skills/odk-update/SKILL.md",
        )
        self.assertEqual(
            entries["update-workflow"]["source"],
            ".opendevkit/workflows/update.md",
        )
        self.assertEqual(entries["update-workflow"]["kind"], "core")

    def test_release_selection_uses_semver_and_rejects_non_newer_targets(self):
        for requirement in (
            "including pre-releases",
            "Select by SemVer precedence",
            "With no requested target, select the highest eligible release",
            "explicit target must be an exact published release tag",
            "strictly newer than the installed release",
            "An equal target is a no-op",
            "an older, unavailable, or non-release target is rejected without writes",
            "A higher pre-release is eligible",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, self.normalized_workflow)

    def test_old_and_new_cataloged_module_roots_are_validated(self):
        for requirement in (
            "every catalog-referenced module manifest, not just installed modules",
            "including roots from disabled, added, removed, and otherwise unselected modules in both releases",
            "Protect the union of all old and new cataloged module runtime-data roots",
            "equal to, inside, or an ancestor of any protected root",
            "every installed module to exist",
            "in both releases",
            "An installed module missing from either release is a blocker",
            "Do not install disabled modules or change module selection",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, self.normalized_workflow)

    def test_complete_plan_covers_removed_files_collisions_and_unsafe_paths(self):
        for requirement in (
            "complete core installation inventory",
            "safe canonical project-relative destinations",
            "symlink escapes",
            "aliases",
            "case/normalization collisions",
            "runtime-data roots",
            "unowned collision and blocks the update",
            "additions",
            "replacements",
            "removals",
            "A module adapter or any other old-owned destination absent from the target ownership set is an explicit removal",
            "Locally modified obsolete files are identified as locally modified removals",
            "every obsolete managed destination",
            "No file or configuration writes are allowed on a preflight failure",
            "without presenting an actionable partial plan",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, self.normalized_workflow)

    def test_locally_modified_obsolete_files_need_distinct_approval(self):
        for requirement in (
            "old release bytes",
            "locally modified",
            "replace or remove",
            "separate explicit replace/remove decision for **each** locally",
            "plan approval does not approve any locally modified file",
            "This includes each locally modified obsolete file planned for removal",
            "If the plan is declined",
            "or any required local-modification approval is declined",
            "make no writes at all",
            "including adapter files",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, self.normalized_workflow)

    def test_rechecks_and_partial_failures_keep_release_record_last(self):
        for requirement in (
            "recheck every inspected destination and its parent/alias safety",
            "Resolve both tags again at this point",
            "immediately before each write or deletion",
            "If detected before writes begin, stop with no writes",
            "If detected after writes have begun, stop affected work",
            "exact partial state",
            "Verify every non-configuration target file against the staged target-release bytes",
            "Only after all managed changes and these checks succeed",
            "resolving the tag again after verification",
            "recorded release from the project configuration",
            "update `source.release` to the selected tag as the final write",
            "If any write, deletion, verification, or final release-record write fails",
            "changed, failed, and unattempted paths",
            "actual readable configuration and recorded release",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, self.normalized_workflow)

    def test_config_data_and_selection_are_preserved(self):
        for requirement in (
            "Preserve all unrelated project files",
            "including `installedModules`, preferences, and `source.repository`",
            "change only `source.release`",
            "Do not blindly replace `.opendevkit/config.json`",
            "not compared with or replaced by the release's default configuration",
            "do not read, write, move, or delete module runtime data",
            "unchanged module selection",
            "verify protected runtime data was not touched",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, self.normalized_workflow)

    def test_browser_use_remains_optional_and_profile_is_not_a_managed_target(self):
        catalog = json.loads(read(".opendevkit/agents/manifest.json"))
        manifest = json.loads(read(catalog["optionalModules"]["browser-use"]["manifest"]))
        destinations = [item["installAs"] for item in manifest["files"]]
        self.assertEqual(manifest["runtimeDataRoots"], [])
        self.assertTrue(all(path.startswith((".opendevkit/", ".github/")) for path in destinations))
        guide = " ".join(read(".opendevkit/modules/browser-use/install.md").split())
        self.assertIn("Module selection alone does not authorize browser profile data operations", guide)
        self.assertIn("Do not install disabled modules or change module selection", self.normalized_workflow)
        self.assertIn("including `installedModules`, preferences, and `source.repository`",
                      self.normalized_workflow)

    def test_installed_selection_is_required_and_has_no_legacy_fallback(self):
        self.assertIn("Before release discovery", self.normalized_workflow)
        self.assertIn("Use the validated `installedModules` selection without changing it",
                      self.normalized_workflow)
        for required in (
            "require `installedModules` to be a present, unique list of string module IDs",
            "If the field is missing or has an invalid shape",
            "report a configuration error and stop the update before release discovery",
            "Do not assume an empty list",
            "Do not assume an empty list, parse or consult the former `enabledModules` field",
            "The breaking rename has no automatic migration or compatibility fallback",
            "unknown IDs are a configuration error",
        ):
            with self.subTest(required=required):
                self.assertIn(required, self.normalized_workflow)
        config = json.loads(read(".opendevkit/config.json"))
        self.assertEqual(config["installedModules"], [])
        self.assertNotIn("enabledModules", config)


if __name__ == "__main__":
    unittest.main()
