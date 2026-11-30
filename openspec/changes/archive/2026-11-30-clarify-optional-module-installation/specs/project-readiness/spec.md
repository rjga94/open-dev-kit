# Spec Delta

## MODIFIED Requirements

### Requirement: Readiness interviews for optional ODK setup
After core installation, `/odk-readiness-check` SHALL ask which optional modules to install in the current project only when setup is incomplete or the user requests a change. It SHALL record an approved selection, including no modules, so completed choices are not repeatedly requested. Setup SHALL remain pending if a selected module cannot be fully installed. The catalog remains available for future setup.

#### Scenario: Optional modules are available
- **WHEN** the user invokes `/odk-readiness-check` after core installation and optional module setup is incomplete
- **THEN** the orchestrator asks which optional modules to install in the current project and explains that selecting none is valid

#### Scenario: Existing module configuration is present
- **WHEN** optional module setup is complete and the user has not requested a change
- **THEN** the orchestrator preserves the current project's installed selections and does not ask again

#### Scenario: Setup targets another workspace
- **WHEN** the user requests optional ODK setup for a workspace other than the active project
- **THEN** the orchestrator confirms the target workspace before preparing changes

#### Scenario: User selects no optional modules
- **WHEN** the user selects no optional modules and approves the setup
- **THEN** Readiness records the choice as complete, leaves optional modules uninstalled in the current project, and preserves the catalog for later explicit setup

#### Scenario: User declines a module
- **WHEN** the user declines an available optional module during project setup
- **THEN** the module remains available from the release catalog and is not installed in the current project

### Requirement: Readiness prepares and approves optional ODK changes
Before changing optional ODK module files or configuration, Readiness SHALL prepare a plan of the proposed paths and changes for installation in the current project, and ODK SHALL obtain explicit approval. Readiness SHALL preserve existing content and ask before replacing a conflicting optional-module file. It SHALL record only modules whose approved installation completed in the current project's `installedModules`.

#### Scenario: User approves optional setup
- **WHEN** the user approves the proposed optional ODK setup
- **THEN** Readiness applies only the approved module and configuration changes to the current project

#### Scenario: Optional module file conflicts
- **WHEN** an optional module target path contains different existing content in the current project
- **THEN** ODK identifies the path and asks before replacing it

#### Scenario: User declines a conflicting-file replacement
- **WHEN** the user declines replacement of an optional module file
- **THEN** Readiness leaves all files for that module unchanged, does not record that module in the current project's `installedModules`, and keeps setup pending while it may proceed with other approved modules that remain safe

#### Scenario: User declines the proposed setup
- **WHEN** the user declines the optional ODK setup plan
- **THEN** Readiness leaves optional module files and configuration unchanged in the current project

#### Scenario: Required installed selection is missing or invalid
- **WHEN** readiness requires the current project's installed module selection and `installedModules` is missing or invalid
- **THEN** readiness reports the configuration error rather than assuming an empty selection or falling back to `enabledModules`

### Requirement: Built-in readiness prompts use canonical wording and answer formats
The readiness workflow SHALL define exact text and bounded answer formats for built-in setup prompts, and SHALL present each prompt only when its existing applicability conditions are met. Prompts for optional modules SHALL describe installation in the current project and SHALL NOT imply that a declined module is unavailable from the release catalog.

#### Scenario: Optional module setup is pending
- **WHEN** optional-module setup is pending or the user explicitly requests a module change
- **THEN** the orchestrator presents modules from the authoritative catalog one at a time, asking “Would you like to install the `<module>` module in this project?” with “Yes” and “No” choices; answering “No” for every module is a valid empty selection

#### Scenario: User selects a module
- **WHEN** the user answers “Yes” for an optional module
- **THEN** before asking about the next module or preparing the setup plan, the orchestrator consults only that selected module’s manifest and install guide and asks any unanswered setup questions from the guide; if none remain, it proceeds without an extra interview

#### Scenario: User selects no modules
- **WHEN** the user answers “No” for every available module
- **THEN** readiness treats the selection as empty for the current project and does not load module manifests or guides as setup inputs

#### Scenario: Workspace Allow All is not enabled
- **WHEN** workspace approvals are absent or are not set to `allowAll`
- **THEN** the orchestrator asks “Enable Allow All approvals for this workspace?” with “Enable” and “Leave unchanged” choices

#### Scenario: OpenSpec project setup is needed
- **WHEN** readiness finds the official CLI or project-scoped OpenSpec skills are missing
- **THEN** the orchestrator asks “Would you like me to prepare a project-scoped OpenSpec setup plan for this workspace?” with “Yes” and “No” choices
