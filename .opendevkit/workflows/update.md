# Whole-installation update

This is the canonical workflow for `/odk-update`. It updates ODK core and all
currently installed modules as one release-aligned installation. It is
agent-followed guidance, not an executable installer or package manager.
Command invocation starts discovery and planning only; it is not permission to
write.

## Validate required module selection

Before release discovery, read `.opendevkit/config.json` and require
`installedModules` to be a present, unique list of string module IDs. An empty
list is valid. If the field is missing or has an invalid shape, report a
configuration error and stop the update before release discovery, module
readiness inspection, planning, or writes. Do not assume an empty list, parse
or consult the former `enabledModules` field, or automatically migrate it.

## Resolve the release

1. Read `.opendevkit/config.json`. Require a valid GitHub `source.repository`
   and a published, exact `v`-prefixed semantic-version `source.release`.
   Commit-based installations, missing or malformed metadata, invalid
   semantic versions, drafts, unavailable releases, and ambiguous release
   identities are blockers. Do not migrate, infer, or silently substitute a
   source.
2. Enumerate all published releases for that repository, excluding drafts but
   including pre-releases. Select by SemVer precedence, not dates, lexical
   order, or GitHub's stable-only “latest” endpoint. With no requested target,
   select the highest eligible release. An explicit target must be an exact
   published release tag in that repository and strictly newer than the
   installed release. An equal target is a no-op; an older, unavailable, or
   non-release target is rejected without writes. A higher pre-release is
   eligible.
3. If the selected release equals the installed version, report that ODK is
   current and do nothing. Otherwise resolve the installed tag and selected
   tag to full commit snapshots for this operation only. Retrieve every
   required inventory, catalog, manifest, and managed source from its
   corresponding snapshot. These commit IDs are transient evidence, never
   installation identity; do not write them to configuration. Verify that
   each tag still names the same published release and resolves to the same
   snapshot before applying.

Any discovery, parsing, source, or identity failure stops before writes. Do not
fall back to another repository, release, branch, default branch, tag, or
commit. Report the exact blocker.

## Establish complete ownership and protected data

Use the validated `installedModules` selection without changing it. After
loading the authoritative catalog from the installed release, require every
recorded ID to be present in that catalog; unknown IDs are a configuration
error, not an empty or reduced selection. The breaking rename has no automatic
migration or compatibility fallback.
For each of the installed (old) and selected (new) releases:

- Validate the complete core installation inventory, adapter declarations,
  catalog, and source-to-destination mappings. Require safe canonical
  project-relative destinations, unique IDs and destinations, complete
  readable sources, valid hosts, and a complete ownership inventory. Resolve
  paths against the target project; reject traversal, absolute paths,
  control characters, `.git` paths, symlink escapes, aliases, ambiguous
  case/normalization collisions, and unsafe or non-directory parent paths.
- Load every catalog-referenced module manifest, not just installed modules.
  Every manifest must have a valid `runtimeDataRoots` array (an empty array
  means none). Validate every declaration, including roots from disabled,
  added, removed, and otherwise unselected modules in both releases. Missing,
  malformed, unsafe, unavailable, or ambiguous declarations block the update.
- Protect the union of all old and new cataloged module runtime-data roots.
  Reject any old or new managed destination equal to, inside, or an ancestor
  of any protected root. Resolve existing symlinks and aliases when checking
  overlap; do not read, write, move, or delete module runtime data.
- For managed destinations, use each release's core inventory plus the
  manifests of modules in the unchanged `installedModules` selection. Require
  every installed module to exist and have all required manifests and sources
  in both releases. An installed module missing from either release is a
  blocker before planning writes. Do not install disabled modules or change
  module selection.

The old release's complete managed destination set is the ownership baseline;
the new release's set is the desired installation. Include core files,
metadata, host adapter files outside module directories, and installed-module
files. A destination in the new set that already exists but was not in the
old owned set is an unowned collision and blocks the update; never assume
ownership or overwrite it. Validate source and destination mappings from
both snapshots even for destinations that will be removed. Missing inventories
or sources are blockers, not grounds to guess.

## Compare and stage without writes

Inspect every old-owned, target-owned, and configuration destination before
writing. Resolve destination aliases and symlinks and capture enough state to
detect changes (existence, object type, canonical path, link target, and file
content). Do not follow a target symlink to overwrite an aliased file. A path
that escapes the project, overlaps protected data, has an unsafe parent, or
cannot be safely inspected is a blocker.

For every old-owned managed file other than the project configuration entry,
retrieve old release bytes and compare them with the installed file. A differing file that the update would replace or
remove is locally modified. Compare to the old release baseline, not to the
new release and not merely to a timestamp. Treat unreadable or unverifiable
baseline content as a blocker. An old-owned destination missing locally is
reported as missing and planned for replacement if still in the new set; do
not represent it as a locally modified file.

Treat the inventory's `configuration` entry separately: its installed content
is project-specific and is not compared with or replaced by the release's
default configuration. Stage and validate all other target-release content and
the exact configuration merge before proposing a plan. Preserve all unrelated project files and all
unrelated configuration, including `installedModules`, preferences, and
`source.repository`; change only `source.release` to the selected tag. Do not
blindly replace `.opendevkit/config.json`. Do not stage operations on runtime
data roots.

Compute the full diff from old ownership to target ownership:

- additions (newly owned destinations),
- replacements (destinations retained but with new target content),
- removals (old-owned destinations absent from target ownership),
- configuration change,
- missing old files, if any, and every locally modified replacement or
  removal.

A module adapter or any other old-owned destination absent from the target
ownership set is an explicit removal; never remove an unowned destination.
Locally modified obsolete files are identified as locally modified removals,
not omitted because the target no longer contains them.

The exact preview must name the installed and target repository/release,
transient snapshots, unchanged module selection, every path and its operation,
whether it is locally modified or unowned, relevant proposed contents or
diffs, configuration changes, data roots checked, source/inventory checks,
and verification steps. Include every obsolete managed destination, including
adapter files. Do not omit unchanged-but-validated owned targets from the
verification scope. If any proposed content or effect is not determinable,
stop without presenting an actionable partial plan or writing.

No file or configuration writes are allowed on a preflight failure, including
an unsafe path, unowned collision, invalid module metadata, unavailable source,
or incomplete inventory.

## Approval, recheck, and apply

Present one exact complete plan and obtain explicit approval of that plan.
Then obtain a separate explicit replace/remove decision for **each** locally
modified managed file affected by the plan. These are distinct approvals; plan
approval does not approve any locally modified file. If the plan is declined,
or any required local-modification approval is declined, make no writes at all:
leave every managed file, configuration value, and recorded release unchanged.
This includes each locally modified obsolete file planned for removal. Do not
continue with a reduced plan.

After all approvals and before the first write, recheck both release tags,
published-release identities, and resolved snapshots; recheck every inspected
destination and its parent/alias safety against the captured state. If
anything changed or became unsafe, do not write; prepare and approve a revised
complete plan. Keep the staged bytes tied to the verified target snapshot.
Resolve both tags again at this point; a release listing or a snapshot retained
from planning alone does not establish that the tags are unchanged.

Apply only the approved staged plan. Recheck every target immediately before
each write or deletion, including absent addition targets. A target that
changed, appeared, disappeared unexpectedly, became a symlink, or became
unsafe must not be overwritten or deleted. If detected before writes begin,
stop with no writes and require a revised plan. If detected after writes have
begun, stop affected work and report the exact partial state; do not claim
atomicity or silently roll back.

Write approved additions, replacements, and removals, preserving configuration
until all managed-file changes are applied. Verify every non-configuration target
file against the staged target-release bytes, verify every planned removal is absent,
verify unchanged `installedModules` and unrelated configuration, and verify
protected runtime data was not touched. Recheck the target release tag and
snapshot by resolving the tag again after verification. Only after all
managed changes and these checks succeed, update
`source.release` to the selected tag as the final write. Preserve
`source.repository` and all other config values. Read back and verify the
recorded release from the project configuration, rather than relying on the
write result. Do not write a commit hash as the installed version.

If any write, deletion, verification, or final release-record write fails,
stop and report the exact changed, failed, and unattempted paths, whether
managed files were verified, the actual readable configuration and recorded
release, and required manual recovery. A failure after writes begin can leave
a partial installation; do not claim rollback, successful installation, or
the new release identity unless it was actually written and verified. In
particular, the release record is never written before all managed changes
and their verification succeed.
