# Tasks

## 1. Release identity and ownership

- [x] 1.1 Define a machine-readable core installation inventory and require module manifests to declare `runtimeDataRoots` (including Wiki's data root); validate safe, unique destinations and data-root non-overlap, document the contributor contract, and test valid, empty, missing, unsafe, duplicate, missing-source, and data-overlap cases.
- [x] 1.2 Update bootstrap configuration and installation guidance to select published releases, including pre-releases, record the repository and release tag, resolve a consistent transient snapshot, and reject arbitrary refs; update the configuration examples and bootstrap tests for selection, source failures, and preserved settings.
- [x] 1.3 Update user-facing installation documentation and verify it describes release-only installation, default selection, and the separation between core and optional modules.

## 2. Release-aligned optional setup

- [x] 2.1 Update Readiness, orchestrator, and readiness skill guidance to use the recorded release for selected assets and enabled-module readiness, removing commit-based legacy fallback; verify missing or invalid metadata and retrieval failures stop setup without writes.
- [x] 2.2 Update focused readiness tests to cover single-release source consistency, existing module selection and approvals, and no module-data operations during installation; run the readiness test suite.

## 3. Whole-installation updates

- [x] 3.1 Add and register `/odk-update` as a core ODK-routed skill, and include it in the core installation inventory; verify discovery with and without enabled modules.
- [x] 3.2 Write the update workflow for release selection and whole-installation planning from old and new core inventories and module manifests; protect data roots of all cataloged modules in both releases, including disabled or removed modules, and test latest/pre-release, explicit newer target, equal and older versions, missing declarations or modules, removed destinations, data-root overlaps, unowned collisions, and unsafe paths.
- [x] 3.3 Define staging, locally modified file detection, exact previews, separate approvals, rechecks, and post-verification release recording; test declined approvals, modified obsolete files, concurrent changes, partial write failures, and release-record failures.
- [x] 3.4 Document the update command, approval behavior, preservation of project configuration and module data, and limitations for old installations; verify documentation matches the workflow.

## 4. Integration verification

- [x] 4.1 Run focused bootstrap, readiness, inventory, and update tests together and verify a release update plans core, enabled modules, removed managed files, and preserved Wiki data as one installation.
- [x] 4.2 Run module manifest validation and `git diff --check`; confirm all new release-based guidance and inventories agree and report any remaining failures.
