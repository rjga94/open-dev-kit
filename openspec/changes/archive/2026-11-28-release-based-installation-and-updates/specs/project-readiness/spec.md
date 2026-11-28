# Spec Delta

## REMOVED Requirements

### Requirement: Readiness fetches module assets from one resolved ODK commit
**Reason**: Release-based installations replace commit-based source identity and the legacy commit refresh.

**Migration**: New installations record a published release; migration of existing commit-based installations is out of scope.

## ADDED Requirements

### Requirement: Modules declare runtime-data roots
Every module manifest SHALL explicitly declare all project-relative runtime-data roots, using an empty list when the module has no runtime data. Invalid or missing declarations SHALL be rejected before module installation or update planning.

#### Scenario: Module owns project data
- **WHEN** a module stores runtime data in a consuming project
- **THEN** its manifest declares each runtime-data root

#### Scenario: Module has no runtime data
- **WHEN** a module stores no runtime data in a consuming project
- **THEN** its manifest declares an empty list of runtime-data roots

#### Scenario: A declaration is missing or unsafe
- **WHEN** a module's runtime-data declaration is missing, malformed, or unsafe
- **THEN** installation or update planning reports the invalid declaration and stops before writes

### Requirement: Readiness fetches module assets from the installed ODK release
Readiness SHALL fetch selected optional-module assets and enabled-module readiness inputs from the repository and published release recorded during core bootstrap. It SHALL NOT mix releases or silently substitute another source.

#### Scenario: The recorded source is available
- **WHEN** readiness prepares an optional-module installation plan from the recorded source
- **THEN** every fetched module asset comes from the recorded repository release

#### Scenario: The recorded release cannot be retrieved
- **WHEN** readiness cannot retrieve the recorded repository release or a required module asset from it
- **THEN** it reports the failure and does not install or enable that module

#### Scenario: Source release metadata is absent or invalid
- **WHEN** readiness cannot determine the installed repository and release from valid metadata
- **THEN** it reports the missing or invalid source and does not select a different release or install module assets
