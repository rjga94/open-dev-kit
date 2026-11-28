# odk-release-updates Specification

## Purpose

Let projects discover and safely update their complete ODK installation to a published release.

## Requirements

### Requirement: ODK exposes an update command
The core kit SHALL provide `/odk-update` through the ODK orchestrator to check for and update to a published release from the installed source repository.

#### Scenario: Command is available without modules
- **WHEN** a project has ODK core installed and no optional modules enabled
- **THEN** the user can invoke `/odk-update`

### Requirement: Update targets a newer published release
The update command SHALL select the highest eligible published semantic version, including pre-releases, unless the user explicitly requests a published release. It SHALL reject older versions and treat the installed version as already current.

#### Scenario: Newest release is a pre-release
- **WHEN** the highest eligible published version is marked as a pre-release
- **THEN** the default update check selects it

#### Scenario: User requests a newer release
- **WHEN** the user explicitly requests a published version newer than the installed version
- **THEN** the command targets that version rather than the newest version

#### Scenario: User requests an older or unavailable release
- **WHEN** the requested version is older than the installed version or is not a published release
- **THEN** the command reports the reason and makes no changes

#### Scenario: The target equals the installed version
- **WHEN** the selected version equals the installed version
- **THEN** the command reports that no update is needed and makes no changes

### Requirement: Update covers the whole installation
An update SHALL replace ODK-managed core files, metadata, host integrations, and the files of every enabled module with those of the target release. It SHALL preserve the enabled module selection and SHALL NOT enable unselected modules.

#### Scenario: Multiple modules are enabled
- **WHEN** an update is approved for a project with enabled modules
- **THEN** core and every enabled module are updated to the same target release

#### Scenario: Target release lacks an enabled module
- **WHEN** the target release cannot supply an enabled module or its required files
- **THEN** the command reports the incompatibility and does not apply the update

### Requirement: Update accounts for removed managed files
The update plan SHALL identify files managed by the installed release that the target release no longer installs and include their removal. It SHALL NOT remove unowned files or module runtime data.

#### Scenario: Module adapter is removed in the target release
- **WHEN** an installed module adapter destination is absent from the target release inventory
- **THEN** the preview includes its removal without removing unrelated files

#### Scenario: Module data exists
- **WHEN** the project contains Wiki data or other module runtime data
- **THEN** the update preserves that data and does not perform module data operations

### Requirement: Managed destinations cannot overlap module data roots
Before any update write, ODK SHALL reject managed destinations that overlap a declared runtime-data root from either release, including roots of disabled or removed modules. It SHALL stop if the required declarations cannot be validated.

#### Scenario: An inventory claims Wiki data
- **WHEN** a managed destination is equal to, inside, or an ancestor of a declared Wiki runtime-data root
- **THEN** the update reports the overlap and makes no writes

#### Scenario: A disabled or removed module has data
- **WHEN** an old or target release declares runtime data for a disabled or removed module
- **THEN** that root remains protected when planning the update

#### Scenario: A release lacks valid data-root metadata
- **WHEN** a required module manifest has missing, unsafe, or invalid runtime-data roots
- **THEN** the update reports the blocker and makes no writes

### Requirement: Update requires an exact approved plan
Before writing or removing files, the command SHALL present the target release, all additions, replacements, removals, configuration changes, and locally modified managed files, and obtain explicit approval. It SHALL obtain explicit approval to replace or remove locally modified managed files.

#### Scenario: Locally modified managed file is affected
- **WHEN** a managed file differs from the installed release and the update would replace or remove it
- **THEN** the preview identifies it and the command waits for explicit replacement or removal approval

#### Scenario: The user declines the plan or a local modification replacement
- **WHEN** the user declines the plan or an affected local modification replacement
- **THEN** the update leaves the entire installation and recorded release unchanged

#### Scenario: Target changes after approval
- **WHEN** a destination changes or becomes unsafe after the preview
- **THEN** the command stops and does not overwrite that changed destination without a revised approval

### Requirement: Update validates sources and reports failures
The command SHALL validate release identity, source availability, managed paths, and the complete target inventory before writing. It SHALL report partial changes and SHALL record the target release only after all required changes and verification succeed.

#### Scenario: Source or inventory is incomplete
- **WHEN** a required release file or reliable ownership inventory cannot be retrieved or validated
- **THEN** the command reports the blocker and makes no update writes

#### Scenario: A write or verification fails
- **WHEN** an update fails after writes begin
- **THEN** the command reports changed, failed, and unattempted paths and does not claim or record a successful update

#### Scenario: Release record cannot be written
- **WHEN** all managed files are updated but the release record cannot be saved
- **THEN** the command reports the partial state and does not claim success
