# Design

## Context

See the proposal for motivation. The canonical orchestrator guidance already owns user communication, specialist delegation, and concise responses; the Copilot facade directs ODK to that guidance. Existing workflows prescribe boundaries and approvals and, in places, exact questions.

## Goals / Non-Goals

**Goals:**

- Make conversational judgment explicit without weakening established workflow contracts.
- Validate observable behavior, including when to pause and when not to create friction.

**Non-Goals:**

- Change workflow or specialist ownership, add a discovery process, or create a new conversation mode or setting.
- Guarantee a particular personality, fixed wording, or response length.

## Decisions

### Put the interaction contract in canonical orchestrator guidance

Extend the user-facing section of `.opendevkit/agents/orchestrator.md` to cover goal-relevant ideas, focused questions, evidence-based material concerns, pausing for a decision, and direct handling of clear low-risk requests. Retain the existing brevity rule and necessary detail for decisions. The facade already points to the canonical guidance; change it only if needed for consistency.

An independent skill or a duplicate persona in the facade would fragment the default behavior and make installed guidance harder to keep consistent.

### Treat collaboration as a layer, not a workflow override

The conversational contract applies throughout interactions, but it does not grant permission to write, override prescribed prompts or approvals, or move specialist domain work into the orchestrator. On a material concern supported by available evidence, pause the affected work and present a concise concern and useful alternative; after an informed user decision, continue within applicable boundaries rather than repeating the same objection. If an available past decision is relevant, communicate its rationale and uncertainty without treating it as immutable.

Requiring discussion before every task would add friction and blur user intent.

### Validate behavior rather than fixed prose

Use focused scenarios covering a clear low-risk task, an available conflicting past decision, a grounded material concern and user decision, unrelated ideas, and existing workflow boundaries. Reuse existing guidance checks and, where practical, the opt-in Copilot SDK fixture harness for conversational behavior; do not make exact phrasing the acceptance criterion. Keep internal specialist handoff detail outside the user-facing brevity rule.

Static string checks alone cannot establish that the agent pauses or avoids unnecessary questions; model-based checks can vary, so make fixtures and expected observable decisions clear.

## Risks / Trade-offs

- [Over-interviewing or invented objections] -> Test the straightforward-task and no-established-concern cases alongside pushback.
- [Conciseness hides a decision or risk] -> Require the concern and useful alternative to be understandable, not an arbitrary word limit.
- [Conflicting workflow guidance] -> Preserve explicit workflow approvals, exact prompts, and specialist ownership.
- [Model behavior varies] -> Use representative behavioral scenarios and report any unavailable or inconclusive runtime validation.

## Migration Plan

Update the core guidance and directly related documentation and checks; distribute through the existing release and update process. Existing installations retain their current behavior until updated. Roll back by restoring the prior guidance through the normal release process.
