# Spec Delta

## MODIFIED Requirements

### Requirement: User selects optional kit modules during bootstrap
The GitHub-hosted install guidance SHALL install the core orchestrator, Readiness specialist, and Implementation specialist without asking about optional modules. After core installation, `/odk-readiness-check` SHALL ask which optional modules to install in the current project and SHALL install only those selected after the user approves the proposed changes. It SHALL NOT remove unselected modules from the release catalog or seed module data.

#### Scenario: User selects optional modules
- **WHEN** the user selects one or more optional modules during `/odk-readiness-check`
- **THEN** only the selected optional modules are installed in the current project in addition to the core kit

#### Scenario: User selects no modules
- **WHEN** the user selects no optional modules during `/odk-readiness-check`
- **THEN** no optional modules are installed in the current project, the catalog remains available, and the core orchestrator, Readiness specialist, and Implementation specialist remain installed

#### Scenario: Wiki is selected
- **WHEN** the user selects the Wiki module during `/odk-readiness-check`
- **THEN** the approved setup installs its commands in the current project without creating or seeding Wiki content

### Requirement: Core bootstrap retains module setup metadata without enabling modules
Core bootstrap SHALL install the optional-module catalog, each module's lightweight install manifest and setup guidance, and SHALL NOT install optional-module functional assets or data. The catalog and metadata SHALL describe modules available for later project-local installation, not modules globally enabled for every project.

#### Scenario: Core installation completes without optional modules
- **WHEN** core bootstrap completes
- **THEN** the project has the metadata needed to discover and plan optional-module installation, while optional-module agents, skills, workflows, and runtime data remain uninstalled

#### Scenario: A project declines an optional module
- **WHEN** a project declines an optional module during readiness
- **THEN** that module remains represented by the release catalog and can be selected in a later explicit project-local setup request
