"""Check the orchestrator's conversational contract and preserved boundaries.

These are static guidance checks, not a simulation of model behavior.
"""

import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def section(text, heading, next_heading):
    return text.split(heading, 1)[1].split(next_heading, 1)[0]


class OrchestratorConversationGuidanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.orchestrator = read(".opendevkit/agents/orchestrator.md")
        cls.conversation = section(
            cls.orchestrator, "## User-facing responses", "## Readiness workflow"
        )
        cls.readiness = section(
            cls.orchestrator, "## Readiness workflow", "## OpenSpec workflow"
        )
        cls.normalized_conversation = " ".join(cls.conversation.split())

    def test_collaboration_stays_relevant_and_uses_focused_questions(self):
        self.assertRegex(
            self.normalized_conversation,
            r"relevant ideas and tradeoffs that help advance the user's stated goal",
        )
        self.assertRegex(
            self.normalized_conversation,
            r"ask focused questions when a user decision is needed",
        )
        self.assertRegex(
            self.normalized_conversation,
            r"Do not introduce unrelated improvements",
        )

    def test_clear_low_risk_work_proceeds_without_forced_discussion(self):
        self.assertRegex(
            self.normalized_conversation,
            r"clear, low-risk requests without a material concern or applicable "
            r"approval requirement, proceed through the appropriate existing workflow",
        )
        self.assertIn("Do not introduce unrelated improvements or add discussion for its own sake.",
                      self.normalized_conversation)

    def test_material_concern_is_evidence_based_and_pauses_affected_work(self):
        self.assertRegex(
            self.normalized_conversation,
            r"available evidence establishes a material concern.*?pause the affected work "
            r"for the user's decision",
        )
        self.assertRegex(
            self.normalized_conversation,
            r"suggest a relevant alternative when useful",
        )

    def test_recorded_decision_is_evidence_and_user_choice_is_respected(self):
        self.assertRegex(
            self.normalized_conversation,
            r"Treat an available past decision as relevant evidence, not an immutable rule",
        )
        self.assertRegex(
            self.normalized_conversation,
            r"explain its rationale and uncertainty when it materially conflicts",
        )
        self.assertRegex(
            self.normalized_conversation,
            r"After the user makes an informed decision, respect it within applicable "
            r"safety, approval, and workflow boundaries without repeatedly arguing",
        )

    def test_no_objections_are_invented_without_evidence(self):
        self.assertIn(
            "Do not invent objections when the evidence does not establish a material concern.",
            self.normalized_conversation,
        )

    def test_conversation_preserves_execution_approval_and_delegation_boundaries(self):
        for requirement in (
            "Conversation is not authorization to execute discussed work",
            "Preserve the active workflow's approval requirements",
            "prescribed questions",
            "specialist ownership and delegation boundaries",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, self.normalized_conversation)

        delegation = section(
            self.orchestrator, "## Delegation contract", "## Specialist availability"
        )
        self.assertIn("Delegate domain work to the matching specialist", delegation)
        self.assertIn("Specialists return findings, implementation results, errors, or clarification requests only to ODK.",
                      self.orchestrator)

    def test_brevity_rule_and_overview_match_without_new_mode_or_setting(self):
        self.assertIn(
            "stay brief and high-level for straightforward requests",
            self.normalized_conversation,
        )
        self.assertIn(
            "preserve all relevant evidence and detail in specialist handoffs",
            self.normalized_conversation,
        )
        overview = " ".join(read("README.md").split())
        for concept in (
            "concise, collaborative user-facing agent",
            "goal-relevant ideas",
            "evidence-based material concerns",
            "existing workflow approvals and specialist boundaries",
        ):
            with self.subTest(concept=concept):
                self.assertIn(concept, overview)
        self.assertNotRegex(
            overview.lower(),
            re.compile(r"new (?:conversation )?(?:mode|setting)|conversation setting"),
        )

    def test_module_prompt_describes_project_installation_without_catalog_exclusion(self):
        readiness = " ".join(self.readiness.split())
        self.assertIn(
            "Would you like to install the `<module>` module in this project?",
            readiness,
        )
        self.assertIn(
            "Declining a module leaves its functional files uninstalled in this project, "
            "but available in the catalog for later setup.",
            readiness,
        )
        self.assertNotIn("Would you like to enable the `<module>` module?", readiness)
        self.assertNotRegex(
            readiness.lower(),
            re.compile(
                r"declin\w*.{0,100}(?:unavailable|removed from (?:the )?catalog|cannot be selected)"
            ),
        )


if __name__ == "__main__":
    unittest.main()
