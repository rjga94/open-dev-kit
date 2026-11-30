---
name: odk-update
description: Safely plan and update the complete ODK installation to a published release
---

This core skill enters through the ODK orchestrator and is available whether
or not optional modules are installed. Follow
`.opendevkit/workflows/update.md` as the canonical workflow. ODK delegates
discovery and planning to Readiness and handles user communication and
approvals; Readiness applies and verifies only the approved plan.

Invocation authorizes release discovery and a read-only exact plan only. It
does not authorize file changes. Obtain the distinct approvals required by the
workflow before applying any staged changes. Report blockers, refusals, and
partial failures explicitly; never claim an update succeeded unless the
managed installation was verified and the target `source.release` was written
and verified last.
