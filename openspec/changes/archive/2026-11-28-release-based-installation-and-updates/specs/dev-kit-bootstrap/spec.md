# Spec Delta

## MODIFIED Requirements

### Requirement: Bootstrap retrieves kit content from GitHub
The bootstrap workflow SHALL use a published GitHub release from the repository supplied by the user as the source for kit content. It SHALL select the highest published semantic version, including pre-releases, when no version is specified, and SHALL report a resolution or retrieval failure without claiming installation succeeded.

#### Scenario: Kit source is available
- **WHEN** the user supplies an accessible GitHub repository and an available published release or no version
- **THEN** the bootstrap installs the selected kit content from the specified release or the highest eligible release

#### Scenario: The newest release is a pre-release
- **WHEN** no version is specified and the highest eligible release is a pre-release
- **THEN** bootstrap selects that release

#### Scenario: User requests a non-release revision
- **WHEN** the user requests a branch, an arbitrary commit, or a tag without a published GitHub release
- **THEN** bootstrap reports that only published releases are supported and does not install

#### Scenario: Kit source cannot be retrieved
- **WHEN** the supplied repository or selected release cannot be accessed or its required content cannot be retrieved
- **THEN** the bootstrap reports the failure and does not report a successful installation

### Requirement: Core bootstrap records its exact kit source
Core bootstrap MUST retain the source repository and published release tag used to install the core kit so later optional-module setup can use the same release. The project's recorded ODK version SHALL be the release tag rather than a commit hash.

#### Scenario: Bootstrap installs a release
- **WHEN** core bootstrap installs a published release
- **THEN** it records the repository and release tag used for the installed core kit

#### Scenario: Bootstrap uses a movable reference
- **WHEN** a branch or other non-release movable reference is requested
- **THEN** bootstrap rejects it and does not record it as an installed release

#### Scenario: Later module setup needs source files
- **WHEN** a selected optional module's functional files are not included with core ODK
- **THEN** readiness can identify the exact ODK repository and release from the installed project's metadata
