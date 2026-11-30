# Tasks

## 1. Clarify module lifecycle guidance

- [x] 1.1 Update `.opendevkit/workflows/readiness-refactor.md`, `.opendevkit/agents/orchestrator.md`, `.opendevkit/agents/readiness.md`, and the installed readiness skill to describe optional-module selection as installation in the current project; verify no catalog, source, or release behavior is changed.
- [x] 1.2 Update `README.md` and `INSTALL.md` to distinguish the release-shipped catalog and manifests from project-local functional module installation; verify the documented bootstrap-to-readiness flow is consistent.
- [x] 1.3 Rename `enabledModules` to `installedModules` in the core configuration and all bootstrap, readiness, update, and dispatch guidance and examples, retaining list and setup-marker semantics; verify all consumers use the new field and no legacy fallback is introduced.
- [x] 1.4 Document the breaking field rename and lack of automatic migration or fallback; verify missing or invalid required selections are reported rather than silently treated as empty.

## 2. Add focused regression coverage

- [x] 2.1 Update `tests/test_readiness_module_guidance.py` and `tests/test_orchestrator_conversation_guidance.py` to assert project-local installation wording and reject prompts that imply declined modules are unavailable; verify the targeted Python tests pass.
- [x] 2.2 Update `tests/test_bootstrap_guidance.py` to assert that core bootstrap retains optional-module catalog metadata while leaving functional module assets uninstalled; verify the targeted bootstrap tests pass.
- [x] 2.3 Add or update a manifest/readiness regression case covering an empty selection and a later explicit module change without catalog removal; verify the relevant test runner passes.
- [x] 2.4 Update bootstrap, readiness, update, and `tests/copilot-workflow-harness.mjs` configuration and dispatch tests for `installedModules`; verify valid and empty selections work and missing or invalid required selections fail explicitly without reading the legacy key.

## 3. Validate the integrated change

- [x] 3.1 Run the focused guidance and manifest test commands together and verify all affected tests pass.
- [x] 3.2 Run `openspec validate clarify-optional-module-installation --strict --type change` and verify the change artifacts satisfy the modified capability contracts.

## Workflow follow-up

- Archive the change after implementation review and verification are complete.
