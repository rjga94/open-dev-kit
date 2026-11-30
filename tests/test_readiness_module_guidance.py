"""Check documented module setup flows, not a runtime installation."""

import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


class ReadinessModuleGuidanceTests(unittest.TestCase):
    def test_selected_and_empty_selection_use_only_selected_metadata(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        catalog = json.loads(read(".opendevkit/agents/manifest.json"))
        wiki = catalog["optionalModules"]["wiki"]
        self.assertTrue((ROOT / wiki["manifest"]).is_file())
        self.assertTrue((ROOT / wiki["installGuide"]).is_file())
        self.assertIn("immediately load only that selected module's", workflow)
        self.assertIn("Do not load unselected modules' manifests or guides as setup inputs", workflow)
        self.assertIn("For an empty selection load none as setup inputs", workflow)
        self.assertIn("An empty selection still has a configuration plan", workflow)
        self.assertIn("`installAs` destinations", workflow)

    def test_questions_and_answers_precede_one_plan(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        self.assertIn("only unanswered module-specific decisions", workflow)
        self.assertIn("already answered by the user or established in project configuration", workflow)
        self.assertIn("do not infer an ambiguous answer", workflow)
        self.assertIn("without an extra interview", workflow)
        self.assertIn(
            "Would you like to install the `<module>` module in this project?",
            workflow,
        )
        self.assertIn("with “Yes” and “No” choices", workflow)
        self.assertIn(
            "Declining a module leaves it available in the release catalog",
            workflow,
        )
        self.assertNotIn("Would you like to enable the `<module>` module?", workflow)
        self.assertNotRegex(
            workflow.lower(),
            r"declin\w*.{0,100}(?:unavailable|removed from (?:the )?catalog|cannot be selected)",
        )
        self.assertIn("immediately load only that selected module's", workflow)
        self.assertIn("before presenting the next module or preparing the plan", workflow)
        self.assertIn("one consolidated exact plan", workflow)
        self.assertIn("module-specific answers and their effects", workflow)
        self.assertIn("configuration changes", workflow)
        self.assertLess(
            workflow.index("immediately load only that selected module's"),
            workflow.index("before presenting the next module or preparing the plan"),
        )
        self.assertLess(workflow.index("ODK asks those targeted questions"),
                        workflow.index("one consolidated exact plan"))
        guide = read(".opendevkit/modules/wiki/install.md")
        self.assertIn("No Wiki-specific answer is needed", guide)
        self.assertIn("Do not ask whether to\nseed or repair Wiki data", guide)

    def test_readiness_command_metadata_uses_only_the_new_name(self):
        readiness = read(".opendevkit/agents/readiness.md")
        catalog = read(".opendevkit/agents/manifest.json")
        agent_profile = read(".github/agents/odk.agent.md")
        skill = read(".github/skills/odk-readiness-check/SKILL.md")

        self.assertIn("/odk-readiness-check", readiness)
        readiness_agent = next(
            agent for agent in json.loads(catalog)["coreAgents"]
            if agent["id"] == "readiness"
        )
        self.assertIn("odk-readiness-check", readiness_agent["commands"])
        self.assertIn('"name": "odk-readiness-check"', catalog)
        self.assertIn(
            "skills: ['odk-readiness-check', 'odk-update']", agent_profile
        )
        self.assertIn("name: odk-readiness-check", skill)
        for text in (readiness, catalog, agent_profile, skill):
            self.assertNotIn("odk-readiness-refactor", text)

    def test_entry_points_preserve_generic_module_safety_boundaries(self):
        for path in (
            ".opendevkit/agents/readiness.md",
            ".opendevkit/agents/orchestrator.md",
            ".github/skills/odk-readiness-check/SKILL.md",
        ):
            with self.subTest(path=path):
                text = read(path)
                self.assertIn("pending", text)
                self.assertIn("configured", text)
                self.assertIn("selected module", text)
                self.assertIn("unanswered module-specific", text)
                self.assertIn("consolidated exact plan", text)
                self.assertIn("conflict", text)
                self.assertIn("approval", text)
                self.assertIn("data operation", text)

    def test_core_readiness_declares_bounded_builtin_prompts(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        prompts = (
            ("Would you like to install the `<module>` module in this project?",
             "“Yes” and “No” choices"),
            ("Enable Allow All approvals for this workspace?", "“Enable” and “Leave unchanged” choices"),
            ("Would you like me to prepare a project-scoped OpenSpec setup plan for this workspace?",
             "“Yes” / “No”"),
            ("Do you approve this exact setup plan?", "“Approve” / “Decline”"),
            ("Replace the existing file at `<path>` with the proposed content?",
             "“Replace” / “Keep existing”"),
            ("Do you approve the proposed documentation changes?",
             "“Approve all” / “Approve selected files” / “Decline”"),
        )
        for prompt, choices in prompts:
            with self.subTest(prompt=prompt):
                self.assertIn(prompt, workflow)
                self.assertIn(choices, workflow)
        for requirement in (
            "one focused question",
            "concise, closed answer choices",
            "grounded in the specialist's evidence",
            "Do not require a free-form explanation",
            "topic already established by evidence or prior user input",
            "distinct decisions",
            "never treat a clarification answer or one approval as another",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, workflow)

    def test_generic_readiness_dispatch_is_installed_only_and_after_success(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        dispatch = workflow.split("## Installed-module readiness dispatch", 1)[1]
        for requirement in (
            "`readinessWorkflow` file ID",
            "resolve that ID to its declared file",
            "only modules recorded in `installedModules`",
            "after every planned target has been successfully installed and verified and the module is recorded in `installedModules`",
            "already-installed modules",
            "declined, unselected, skipped, or incompletely installed modules",
            "without the optional declaration",
            "do not communicate with the user directly or authorize writes",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, dispatch)

        self.assertNotIn("Wiki", workflow)
        self.assertNotIn("postArchiveWikiCapture", workflow)
        self.assertNotIn(".opendevkit/wiki/", workflow)

        for path in (
            ".opendevkit/agents/readiness.md",
            ".opendevkit/agents/orchestrator.md",
            ".github/skills/odk-readiness-check/SKILL.md",
        ):
            with self.subTest(path=path):
                text = read(path)
                self.assertIn("readinessWorkflow", text)
                self.assertIn("already-installed modules", text)
                self.assertIn("incompletely installed", text)

    def test_wiki_readiness_is_manifest_declared_and_module_owned(self):
        manifest = json.loads(read(".opendevkit/modules/wiki/manifest.json"))
        declared_id = manifest["readinessWorkflow"]
        declared_file = next(
            item for item in manifest["files"] if item["id"] == declared_id
        )
        self.assertEqual(declared_file["source"],
                         ".opendevkit/modules/wiki/core/workflows/wiki-readiness.md")
        self.assertEqual(declared_file["installAs"],
                         ".opendevkit/modules/wiki/core/workflows/wiki-readiness.md")
        self.assertEqual(declared_file["host"], "core")

        readiness = " ".join(read(declared_file["source"]).split())
        for requirement in (
            'only when `"wiki"` is recorded in `installedModules`',
            "without changing files",
            "canonical OKF",
            "source provenance",
            "references",
            "index",
            "taxonomy",
            "consistency",
            "Would you like to seed a Wiki by scanning this repository and its Git history?",
            "How should I handle the Wiki issues?",
            "Reseed from repository/history",
            "separate explicit approval",
            "Do you approve these proposed Wiki changes?",
            "before any Wiki write",
            "broad repository or Git-history scan",
            "preferences.postArchiveWikiCapture",
            'exactly `"not-offered"`',
            "Enable automatic Wiki capture after OpenSpec Archive?",
            "only after a successful OpenSpec Archive",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, readiness)

        for path in (
            ".opendevkit/modules/wiki/core/agent.core.md",
            ".opendevkit/modules/wiki/core/workflows/wiki-module.md",
            ".opendevkit/modules/wiki/install.md",
        ):
            with self.subTest(path=path):
                self.assertIn("wiki-readiness.md", read(path))

        seed = " ".join(read(".opendevkit/modules/wiki/core/workflows/wiki-seed.md").split())
        self.assertIn("Do not create or modify Wiki files until ODK presents that preview", seed)
        self.assertIn("Direct `/odk-wiki-seed` invocation retains its existing authorization behavior", seed)

    def test_browser_readiness_is_read_only_and_reports_unverified_requirements(self):
        manifest = json.loads(read(".opendevkit/modules/browser-use/manifest.json"))
        declared = next(item for item in manifest["files"]
                        if item["id"] == manifest["readinessWorkflow"])
        self.assertEqual(declared["host"], "core")
        self.assertEqual(declared["installAs"], declared["source"])
        readiness = " ".join(read(declared["source"]).split())
        for requirement in (
            'Run only when `"browser-use"` is recorded in `installedModules`',
            "Do not launch or close a browser",
            "start an MCP server",
            "access browser profile contents",
            "An absent preference is valid",
            "malformed, unsupported, or unavailable explicit preferences",
            "discovery errors rather than assuming a browser is absent",
            "Node.js older than 20 as incompatible",
            "check whether `getfacl` is available",
            "ACL protection that cannot be established read-only as unverified",
            "Report missing integrations",
            "configuration secrets",
            "cannot be established read-only as unverified",
            "authorizes neither installation nor repair",
            "requires its own applicable approval",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, readiness)
        self.assertIn(declared["source"], read(".opendevkit/modules/browser-use/install.md"))

    def test_browser_use_uses_generic_selection_dispatch_and_approvals(self):
        catalog = json.loads(read(".opendevkit/agents/manifest.json"))
        entry = catalog["optionalModules"]["browser-use"]
        manifest = json.loads(read(entry["manifest"]))
        readiness = next(item for item in manifest["files"]
                         if item["id"] == manifest["readinessWorkflow"])
        self.assertTrue((ROOT / readiness["installAs"]).is_file())
        workflow = " ".join(read(".opendevkit/workflows/readiness-refactor.md").split())
        for requirement in (
            "Present modules one at a time in authoritative catalog order",
            "Would you like to install the `<module>` module in this project?",
            "only modules recorded in `installedModules`",
            "declined, unselected, skipped, or incompletely installed modules",
            "only after every planned target has been successfully installed and verified and the module is recorded in `installedModules`",
            "Retrieve the declared workflow source from the exact recorded release",
            "read and verify the workflow at its declared destination before invoking it",
            "If the installed workflow is missing or cannot be verified, report the blocker and do not invoke it",
            "Run the declared workflow for already-installed modules",
            "do not communicate with the user directly or authorize writes",
            "explicit approval of that exact plan before any optional-module or configuration write",
            "separate replacement approval for each conflicting target",
            "data-changing operations require their own explicit choices and approvals",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, workflow)

    def test_browser_selection_preserves_preferences_and_fails_closed(self):
        workflow = " ".join(read(
            ".opendevkit/modules/browser-use/core/workflows/browser-use.md"
        ).split())
        for requirement in (
            "`preferences.browserUse.browser`",
            'only supported value is `"chrome"`',
            "An absent key means automatic selection",
            "non-string browser value is a configuration error",
            "explicit browser choice in the current request takes precedence",
            "Check that the chosen browser is supported and installed",
            "unsupported or unavailable",
            "ask ODK to offer an available supported browser or installation of Chrome",
            "do not silently fall back",
            "installed default is supported, use it; otherwise use installed Chrome",
            "no supported browser is installed",
            "discovery fails or cannot distinguish an absent browser from an inspection error",
            "Only an explicit choice creates or changes a preference",
            "wait for the applicable explicit approval",
            "preserving all unrelated configuration",
            "Automatic selection never saves a preference",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, workflow)

    def test_playwright_setup_requires_verification_and_separate_approvals(self):
        setup = " ".join(read(
            ".opendevkit/modules/browser-use/core/workflows/playwright-mcp-setup.md"
        ).split())
        for requirement in (
            "Node.js 20 or newer and `npx`",
            "Linux also requires `getfacl`",
            "obtain separate approval for any installation",
            "Offer prerequisite setup separately",
            "available Playwright MCP tools",
            "including workspace-root `.mcp.json`",
            "actual name, publisher, source, transport, and settings",
            "without exposing credentials",
            "Reuse an existing integration without replacing its configuration only when",
            "report it as unverified",
            "do not silently replace an existing entry",
            "`odkBrowserUse/*` server namespace",
            "reuses that integration without changing its existing entry",
            "does not launch a competing profile owner",
            "`npx -y @playwright/mcp@latest`",
            "not by itself a complete browser-use setup",
            "complete config changes",
            "report the blocker instead of presenting a guessed configuration as ready",
            "ODK must present both verbatim before requesting approval",
            "arbitrary-code capability",
            "loopback Chrome CDP endpoint",
            "explicit approval of the exact plan",
            "separate replacement approval",
            "declined replacement must not be changed",
            "intended Copilot session",
            "Report startup errors, missing tools, incompatible behavior, and unverified requirements",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, setup)

    def test_core_readiness_entrypoints_have_no_wiki_specific_branches(self):
        for path in (
            ".opendevkit/workflows/readiness-refactor.md",
            ".opendevkit/agents/readiness.md",
            ".github/skills/odk-readiness-check/SKILL.md",
        ):
            with self.subTest(path=path):
                self.assertNotIn("Wiki", read(path))

    def test_recorded_release_is_the_only_readiness_source(self):
        for path in (
            ".opendevkit/workflows/readiness-refactor.md",
            ".opendevkit/agents/readiness.md",
            ".opendevkit/agents/orchestrator.md",
            ".github/skills/odk-readiness-check/SKILL.md",
        ):
            with self.subTest(path=path):
                text = read(path)
                self.assertIn("source.repository", text)
                self.assertIn("source.release", text)
                self.assertIn("branch", text)
                self.assertIn("transient", text)
                self.assertIn("snapshot", text)
                self.assertIn("before", text)
                self.assertIn("write", text)

        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        self.assertIn("`files[].source`", workflow)
        self.assertIn("every manifest `installAs` destination", workflow)
        self.assertIn("complete proposed contents or diffs for each destination", workflow)
        self.assertIn("retrieved and validated above", workflow)
        self.assertIn("separate replacement approval", workflow)
        self.assertIn("module-atomic conflict behavior", workflow)
        self.assertIn("Do not use the default branch", workflow)
        self.assertIn("Do not persist the transient commit", workflow)
        self.assertIn("same repository and resolved snapshot", workflow)
        self.assertIn("source.commit", workflow)

    def test_release_metadata_and_required_sources_fail_closed(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        for requirement in (
            "valid published `source.release` tag",
            "v`-prefixed semantic-version release tag",
            "Missing, malformed, incomplete, unpublished, draft",
            "Resolve that exact release tag to its commit as a transient snapshot",
            "Retrieve every selected module manifest, guide, and functional source",
            "same repository and resolved snapshot",
            "Do not use the default branch",
            "Do not persist the transient commit",
            "stop and report the specific blocker before preparing a plan or writing anything",
            "This fail-closed rule applies even when the selection is empty",
            "Recheck that the recorded release and tag still resolve consistently",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, workflow)

    def test_no_commit_or_default_branch_legacy_fallback_remains(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        self.assertIn(
            "use a commit-based installation as a legacy fallback",
            workflow,
        )
        self.assertNotIn("legacy refresh", workflow)
        self.assertNotIn("default-branch commit", workflow)
        self.assertNotIn("core refresh", workflow)
        for path in (
            ".opendevkit/agents/readiness.md",
            ".opendevkit/agents/orchestrator.md",
            ".github/skills/odk-readiness-check/SKILL.md",
        ):
            with self.subTest(path=path):
                text = read(path)
                self.assertIn("source.release", text)
                self.assertNotIn("legacy refresh", text)
                self.assertNotIn("default-branch commit", text)
                self.assertNotIn("core refresh", text)

    def test_selection_approvals_and_data_operations_remain_bounded(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        for requirement in (
            "preserve the current project's `installedModules`",
            "ask only about the requested or unresolved module choices",
            "one consolidated exact plan",
            "separate explicit replacement decision for every conflicting module target",
            "If replacement of any target in a module is declined",
            "leave all files for that module unchanged",
            "Do not write to, seed, repair, scan, or otherwise operate on module runtime-data roots",
            "declared readiness workflows may perform their specified read-only health checks",
            "Any module data operation requires its own applicable explicit choice and proposed-change approval",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, workflow)

    def test_empty_selection_remains_configured_and_catalog_supports_later_change(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        catalog = json.loads(read(".opendevkit/agents/manifest.json"))
        self.assertTrue(catalog["optionalModules"])
        self.assertIn("`installedModules: []`", workflow)
        self.assertIn("release catalog remains available", workflow)
        self.assertIn(
            "only if setup is pending or the user explicitly requests module changes",
            workflow,
        )
        self.assertIn(
            "Declining a module leaves it available in the release catalog",
            workflow,
        )
        self.assertNotIn("enabledModules", read(".opendevkit/config.json"))

    def test_missing_or_invalid_installed_selection_fails_without_legacy_fallback(self):
        for path in (
            ".opendevkit/workflows/readiness-refactor.md",
            ".opendevkit/agents/readiness.md",
            ".opendevkit/agents/orchestrator.md",
            ".github/skills/odk-readiness-check/SKILL.md",
            ".opendevkit/workflows/update.md",
        ):
            with self.subTest(path=path):
                text = " ".join(read(path).split())
                self.assertIn("installedModules", text)
                self.assertIn("configuration error", text)
                if path == ".opendevkit/workflows/update.md":
                    self.assertIn("field is missing or has an invalid shape", text)
                    self.assertIn("former `enabledModules` field", text)
                    self.assertIn("stop the update before release discovery", text)
                else:
                    self.assertIn("missing or invalid", text)
                    self.assertIn("fall back to `enabledModules`", text)
        config = json.loads(read(".opendevkit/config.json"))
        self.assertEqual(config["installedModules"], [])
        self.assertNotIn("enabledModules", config)

    def test_copilot_harness_covers_valid_empty_missing_and_invalid_selections(self):
        harness = read("tests/copilot-workflow-harness.mjs")
        for scenario in (
            "readiness-missing-selection",
            "readiness-invalid-selection",
            "update-missing-selection",
            "update-invalid-selection",
            "dispatch-declined",
        ):
            with self.subTest(scenario=scenario):
                self.assertIn(scenario, harness)
        self.assertIn('installedModules: "browser-use"', harness)
        self.assertIn("Array.isArray(value)", harness)
        self.assertIn("config.installedModules", harness)
        self.assertNotIn("config.enabledModules", harness)
        self.assertIn("An approved empty module selection was not recorded as configured", harness)

        for path in (
            ".opendevkit/agents/readiness.md",
            ".opendevkit/agents/orchestrator.md",
            ".github/skills/odk-readiness-check/SKILL.md",
        ):
            with self.subTest(path=path):
                text = read(path)
                self.assertIn("approval", text)
                self.assertIn("data operation", text)

    def test_preflight_exact_approval_and_module_atomic_conflict_decline(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        for requirement in (
            "inspect every destination, including all module targets and configuration",
            "stage validated proposed content without changing project targets",
            "exact conditional config changes and skipped targets",
            "obtains explicit approval of that exact plan",
            "separate explicit replacement decision for every conflicting module target",
            "before any target write",
            "Recheck all destinations against the inspected state",
            "Recheck each target immediately before writing it",
            "leave all files for that module unchanged",
            "skip every target of that module, including nonconflicting ones",
            "their dependencies and destinations remain safe",
            "their resulting config is covered by the approved plan",
            "Do not write unapproved alternatives",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, workflow)
        self.assertLess(workflow.index("inspect every destination"),
                        workflow.index("obtains explicit approval of that exact plan"))
        self.assertLess(workflow.index("obtains explicit approval of that exact plan"),
                        workflow.index("separate explicit replacement decision"))
        self.assertLess(workflow.index("separate explicit replacement decision"),
                        workflow.index("Apply only staged, approved material"))

    def test_completed_state_and_partial_failure_are_documented(self):
        workflow = read(".opendevkit/workflows/readiness-refactor.md")
        for requirement in (
            "verify each selected module's complete set of targets before recording it",
            'only when the approved selection is complete, including `[]` for no modules',
            'keep setup `"pending"` and do not record that module',
            "Preserve unrelated configuration, including other preferences",
            "A write failure can leave a partially written module",
            "do not claim the conflict-decline no-write guarantee applies to failures",
            "do not claim the intended installed-module or setup state was recorded",
            "exactly which files changed, which failed or were not attempted",
            "actual configuration/release state",
            "never use a success-shaped fallback",
            "module data operation",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, workflow)
        for path in (
            ".opendevkit/agents/readiness.md",
            ".opendevkit/agents/orchestrator.md",
            ".github/skills/odk-readiness-check/SKILL.md",
        ):
            with self.subTest(path=path):
                text = read(path)
                for phrase in ("every conflicting target", "before any write",
                               "source.repository", "source.release",
                               "release state", "failed", "pending"):
                    self.assertIn(phrase, text)


if __name__ == "__main__":
    unittest.main()
