# Proposal

## Why

Installed projects currently identify ODK by a Git commit rather than a published version, making release discovery and updates difficult to understand. Projects should install and update ODK as one release, including its enabled modules.

## What Changes

- **BREAKING** Install only from published GitHub releases and record the repository and release tag instead of a commit as the project's ODK version. When no release is specified, choose the newest eligible release, including pre-releases.
- Make optional-module setup use the same recorded release as the core installation.
- Add `/odk-update` to discover a newer release and update core and every enabled module together. Support an explicitly requested newer release, but not downgrades.
- Require module manifests to declare runtime-data roots so managed-file inventories cannot claim project data.
- Preview the complete managed-file replacement, including obsolete files, and obtain approval before changing locally modified managed files. Preserve project data and unrelated files.
- Report incomplete updates without claiming the new release was installed.

Out of scope: per-module versions, independent module upgrades, migration of commit-based installations, and changes to module runtime data.

## Capabilities

### New Capabilities

- `odk-release-updates`: Discover and apply approved, whole-installation ODK release updates.

### Modified Capabilities

- `dev-kit-bootstrap`: Install from and record a published GitHub release instead of an arbitrary revision and commit.
- `project-readiness`: Resolve optional-module sources from the installed release rather than a recorded or legacy commit.

## Impact

- Installation and readiness guidance, ODK configuration and catalog, orchestrator and Copilot skill registration.
- A new update workflow and skill, managed-file inventories, module manifests, focused tests and user documentation.
- GitHub release and tag discovery, including pre-releases, and safe handling of release availability and replacement conflicts.
