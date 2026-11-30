# Design

## Context

The core installation inventory already copies the optional-module catalog,
manifests, and install guides into a consuming project while leaving functional
module assets out. Readiness then uses the catalog to plan project-local module
installation. The existing behavior is aligned with this model, but the
specifications, prompts, and guidance use "enable" in places where users need to
understand that files are being installed only in the current project.

## Goals / Non-Goals

**Goals:**

- Make the release-versus-project boundary explicit in the orchestrator and
  readiness guidance.
- Rename the project-local selection field while preserving its list semantics
  and existing setup state behavior.
- Ensure user-facing prompts distinguish module availability from project-local
  installation.
- Add focused regression coverage for the clarified lifecycle.

**Non-Goals:**

- Automatically migrating existing project configuration or supporting the
  former field as a compatibility fallback.
- Changing module manifests, module runtime behavior, or release packaging.
- Installing optional modules into the ODK source repository as part of this
  change.
- Changing the module selection order, approval model, or readiness hooks.

## Decisions

### Rename the project-local selection field

Replace `enabledModules` with `installedModules`, a list of modules installed
and active in the current project. Update the core configuration, bootstrap,
readiness, update, and module-dispatch consumers together, along with examples
and tests. Do not retain the old field as a fallback or automatically migrate
it. Missing or invalid required selection data must be reported rather than
silently treated as an empty selection. Keeping the old name was rejected
because it perpetuates the ambiguous installation terminology.

### Change terminology at user-facing boundaries

Use "install the `<module>` module in this project" for selection prompts and
describe declined modules as "not installed in this project." Keep "enabled"
only where it describes the resulting active configuration or an internal
dispatch condition. This preserves the distinction between catalog discovery,
installation, and runtime activation.

### Test the lifecycle at the guidance boundary

Extend the existing guidance and manifest tests rather than introducing a new
test framework or implementation abstraction. Assertions should cover the
prompt wording, preservation of the catalog after a decline, project-local
selection recording, and the no-module path.

## Risks / Trade-offs

- [Risk] Some existing documentation or tests may intentionally use "enable" for
  post-install runtime dispatch. -> Mitigation: change only selection and
  installation language; retain "enabled" where appropriate for dispatch
  semantics.
- [Risk] Broad text replacement could alter unrelated approval or feature
  wording. -> Mitigation: update the readiness and bootstrap sections by
  behavior, then run targeted guidance tests and search for remaining ambiguous
  module-selection prompts.
- [Risk] Existing projects and workflows may rely on `enabledModules`. ->
  Mitigation: disclose the breaking change and report missing required selection
  data explicitly instead of silently assuming no modules are installed.

## Migration Plan

No automatic data migration or compatibility fallback is provided. Existing
projects adopting the new field may need a deliberate configuration change; the
setup marker and the selection's list semantics otherwise remain unchanged.
Rolling back the kit also requires restoring the prior configuration field name.
