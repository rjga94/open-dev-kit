# Design

## Context

See the proposal for motivation. Bootstrap currently records `source.repository` and `source.commit`; Readiness resolves module assets from that commit. The central catalog references module manifests and install guides, while each module manifest maps functional sources to installed destinations. Core bootstrap also installs module setup metadata even for unselected modules. The existing installer and Readiness are agent-followed guidance, not an executable package manager.

## Goals / Non-Goals

**Goals:**
- Keep one human-readable release identity for all installed ODK components.
- Give the update workflow enough ownership evidence to replace old files safely, including Copilot files outside module directories.
- Preserve existing approval, project-data, and explicit error-reporting boundaries.

**Non-Goals:**
- Per-module releases, independent component updates, or support for arbitrary Git refs.
- Migration of existing commit-based installations or transformations of project data.
- Promise atomic rollback after an I/O failure.

## Decisions

### Use GitHub releases as the installation identity

Store `source.repository` and `source.release` (the published `v`-prefixed semantic-version tag) in project configuration. Do not retain a commit as the project's version. On installation, enumerate published releases, including pre-releases and excluding drafts; compare valid semantic versions using SemVer precedence rather than dates or GitHub's stable-only latest endpoint. Fail explicitly on unavailable, ambiguous, or invalid eligible release metadata; a requested tag must correspond to a published release.

Resolve a selected release tag to its commit transiently for each operation, retrieve all inputs from that resolved commit, and recheck the release/tag before applying. This provides a consistent snapshot without making a commit hash the installed version. Published release tags must not be moved; because the project does not persist the commit, this approach cannot detect a tag moved between separate operations. Report unavailable or inconsistent releases instead of falling back to another repository, ref, or version.

**Alternative:** Store a commit as the version or install from the default branch. Rejected because the project's installation should point to a published release.

### Use one release for core and optional modules

Bootstrap installs core plus lightweight catalog-referenced module metadata, records the release, and still leaves modules disabled until selected. Later Readiness setup and enabled-module readiness resolve module inputs from that same release, retaining existing selection, safety, and approval rules. Missing or invalid release metadata is a blocker; the old commit-based legacy refresh is not migrated.

The new `/odk-update` is a core Copilot skill routed through ODK. It updates core and all enabled modules together and leaves the selection unchanged. It defaults to the highest eligible release and permits an explicit newer published release; equal versions are a no-op and older versions are rejected.

**Alternative:** Update individual modules or keep Readiness on a separate commit. Rejected because either permits an installation assembled from different releases.

### Determine ownership from both releases

Add a release-owned, machine-readable core installation inventory that identifies managed source/destination mappings, including core adapters, the update skill, catalog, and lightweight module metadata. Keep module functional mappings owned by their existing manifests. Bootstrap and update use these inventories consistently; verify mappings are unique, safe, and do not claim project data. The old inventory plus manifests for enabled modules defines the installed managed destinations. The target inventory plus its enabled-module manifests defines the desired destinations. Compute additions, replacements, and removals from the two sets, including moved host adapter files and removed core files.

Every cataloged module manifest declares a required `runtimeDataRoots` array of safe project-relative directory paths; an empty array explicitly means the module has no runtime data. Wiki declares `.opendevkit/wiki`. Validate declarations for all cataloged modules in both releases, including disabled, added, and removed modules, and fail closed if any declaration is absent, malformed, unsafe, or unavailable. Protect the union of those roots, because data may persist after a module is disabled or removed. Reject every managed destination equal to, inside, or an ancestor of a protected root, including paths that resolve to an overlap through symlinks. Check source and target release inventories and recheck project destination paths before writes.

Resolve the old release as the baseline for content comparison: if a currently installed managed file differs from its old release content and is to be replaced or removed, flag it as locally modified. A new target colliding with an unowned file is a blocker, not implicit ownership. Preserve `.opendevkit/config.json` settings through a targeted merge rather than blindly replacing project configuration; preserve module runtime data such as `.opendevkit/wiki/` and all unrelated files. Require complete, unambiguous inventories and sources before preparing an actionable plan.

**Alternative:** Delete and recopy the module directory. Rejected because adapter destinations also live elsewhere and the directory may contain data or unowned files.

### Stage, approve, apply, and verify

Resolve both releases and validate all sources, destination paths, ownership collisions, symlinks, and staged target content before writes. Present one exact plan with the release versions, complete file additions/replacements/removals, local modifications, config changes, and checks. Obtain plan approval and explicit approval for each locally modified managed file to be replaced or removed; if any is declined, change nothing. Recheck all targets and tag identities after approval, then each target immediately before writing or deleting. A changed or unsafe target stops the operation and requires a revised plan; after writes have begun report the exact partial state.

Apply the approved managed-file changes, verify the complete target installation and preserved configuration, and only then write the new release identity. If any write, verification, or final configuration update fails, report changed, failed, and unattempted paths and the actual recorded version; never claim success or silently roll back. An interrupted or partial update may require manual recovery, not a component-by-component success claim.

**Alternative:** Overwrite or delete files as they are discovered. Rejected because it prevents complete review and risks data loss.

## Risks / Trade-offs

- **A release tag moves between separate runs** -> Publishing policy forbids moving tags; transient commit resolution and rechecks detect movement during an operation but cannot prove historical identity without recording a hash.
- **An enabled module disappears or its required source is missing** -> Stop before writes and explain the incompatible release.
- **A file changes after approval or an I/O failure interrupts application** -> Recheck, stop affected work, disclose partial state, and leave the recorded release unchanged unless final verification and recording succeed.
- **An old or target release lacks a complete inventory** -> Stop rather than guess ownership. Commit-based installations and older releases without the new contract are outside migration scope.
- **Module data is undeclared or a managed destination overlaps it** -> Reject invalid or incomplete root declarations and overlapping paths from both releases before an update can write.

## Migration Plan

Implement and publish the release-aware bootstrap, inventory, Readiness integration, and update command together in a future release. New installations start with that release's metadata; existing commit-based installations receive no automatic migration. Future releases must retain valid inventories to support updates. If publication must be rolled back, stop recommending the new release and publish a corrected newer release; do not move an existing published tag or rely on unsupported downgrade behavior.
