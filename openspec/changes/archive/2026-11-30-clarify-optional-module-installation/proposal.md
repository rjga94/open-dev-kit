# Proposal

## Why

ODK's module lifecycle is project-local: releases ship the complete optional-module
catalog, while each consuming project chooses which module files to install through
`/odk-readiness-check`. Current specifications and prompts call this operation
"enabling a module," which makes it unclear whether a module is unavailable from
the release or simply not installed in the current project.

## What Changes

- Use project-local installation language in readiness prompts and documentation.
- **BREAKING**: Rename the project-local `enabledModules` configuration field to
  `installedModules`, retaining the list of modules installed and active in the
  current project; do not provide compatibility fallback or migration.
- State that declining a module affects only the current project's installation and
  does not remove the module from the release catalog or future setup choices.
- Add regression coverage for module availability, project-local installation,
  empty selections, and later explicit module changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-readiness`: Clarify that optional-module selection installs module assets
  into the current project and that catalog availability is independent of the
  project's installed selection.
- `dev-kit-bootstrap`: Clarify the boundary between the core-installed catalog and
  project-local optional-module installation.

## Impact

- Readiness workflow and orchestrator guidance.
- Bootstrap, readiness and update workflows, configuration, and documentation.
- Existing `project-readiness` and `dev-kit-bootstrap` specifications.
- Tests covering orchestrator prompts, bootstrap, readiness, updates, module
  manifest behavior, and configuration-dependent dispatch.
- The configuration field rename is breaking; no release format or module
  implementation change is proposed.
