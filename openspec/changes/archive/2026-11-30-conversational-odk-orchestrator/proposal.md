# Proposal

## Why

ODK's orchestrator primarily describes routing and reporting, leaving its role as a conversational thinking partner implicit. Users need an agent that contributes useful judgment without adding friction to straightforward work.

## What Changes

- Make ODK a concise, collaborative partner throughout user interactions, offering ideas and tradeoffs relevant to the user's goal.
- Have ODK raise material, evidence-based concerns about a requested approach, suggest an alternative when useful, and pause for the user's decision.
- Let clear, low-risk requests proceed without an unnecessary discussion, while preserving existing approvals and delegation boundaries.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dev-kit-bootstrap`: Extend the orchestrator's user-facing behavior to include collaborative discussion and material pushback while retaining concise responses and delegation.

## Impact

- ODK's canonical orchestrator guidance and, if needed, its Copilot facade and user documentation.
- Behavioral validation of conversational scenarios, alongside existing workflow checks.
- No new specialist, dependency, configuration setting, or workflow.
