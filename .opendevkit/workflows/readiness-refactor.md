# Readiness Check

Use this core workflow when the user invokes `/odk-readiness-check`. It is available whether or not optional modules are selected. ODK conducts the interview and owns all user communication; the internal Readiness specialist assesses the project and prepares proposed documentation changes.

## Evidence review

Inspect relevant current project guidance, documentation, configuration, tests, and source code. Review Git history only as secondary context. Exclude secrets, credentials, generated output, dependencies, vendored code, and binary files from model context. Treat explicit user decisions as evidence of intent and current project files as evidence of implemented behavior. Do not copy sensitive values into reports.

When project decisions conflict, distinguish the unresolved policy outcome from each source record's stated approval status and authority. Do not relabel an approved record as unapproved, superseded, or not current merely because it conflicts with another approved record. Preserve source records as written unless authoritative evidence or explicit user direction supports changing them; describe unresolved conflicts separately when needed.

Assess the baseline topics:

- Architecture and major project components.
- Project-specific AI guidance and supported agent workflows.
- Engineering standards, conventions, and quality expectations.
- Test strategy, test commands, and the intended scope of verification.

Assess other topics only when project evidence shows they are relevant. For each topic, record a status: `clear/current`, `partial or ambiguous`, `missing`, `stale`, or `contradictory`. A clear/current topic needs no user question or duplicate documentation.

Return concise evidence and unresolved gaps to ODK. ODK asks only the questions needed to clarify missing, partial, stale, or contradictory topics; do not ask the user to repeat established project facts.

## Clarification questions and approvals

Ask each unresolved readiness decision as one focused question with concise, closed answer choices grounded in the specialist's evidence. Do not require a free-form explanation or ask about a topic already established by evidence or prior user input. For a project-specific gap, offer a small set of evidence-based choices that directly resolve that gap. For a selected module's unanswered setup decision, use only the concise choices defined by that selected module's authoritative install guide.

Keep clarification answers separate from approvals. Use these exact prompts and choices whenever their conditions apply:

- For a complete setup plan: “Do you approve this exact setup plan?” — “Approve” / “Decline”.
- For each conflicting destination: “Replace the existing file at `<path>` with the proposed content?” — “Replace” / “Keep existing”.
- For a consolidated documentation preview: “Do you approve the proposed documentation changes?” — “Approve all” / “Approve selected files” / “Decline”.
- For workspace Allow All when approvals are absent or not `"allowAll"`: “Enable Allow All approvals for this workspace?” — “Enable” / “Leave unchanged”.
- When the official OpenSpec CLI or project-scoped OpenSpec skills are missing: “Would you like me to prepare a project-scoped OpenSpec setup plan for this workspace?” — “Yes” / “No”.

Present each prompt only when its applicability condition is met. Plan, replacement, and documentation approvals are distinct decisions; never treat a clarification answer or one approval as another.

## Change preparation

After ODK obtains the necessary answers:

1. Inspect existing AI guidance and relevant project documentation to identify their conventions and the best existing location for each topic.
2. Update an appropriate existing document instead of creating a duplicate. Propose a new document only when no suitable file or project convention exists.
3. Prepare proposed updates only to host-readable AI guidance and relevant project documentation. Do not modify implementation code, tests, or configuration as part of this refactor.
4. Return one consolidated preview to ODK. List every proposed path, whether it is new or changed, why it is needed, and the material being added or revised. Include a diff or complete proposed content when needed to make the change reviewable.
5. Wait while ODK presents the complete preview and obtains explicit user approval. Do not write, partially apply, or otherwise alter proposed files before approval.
6. After approval, apply only the approved documentation changes. If approval is declined or narrowed, leave declined files unchanged and apply only the remaining explicitly approved scope.

Report evidence, classifications, targeted clarification needs, proposed changes, and checks performed to ODK. Do not claim a change was applied unless it was approved and written successfully. Report any write failure and the exact files successfully changed; do not claim the approved set was fully applied if any write failed.

## Optional module installation

Before asking optional-module questions, inspect `.opendevkit/config.json`:

- If `preferences.optionalModulesSetup` is missing, treat setup as `"pending"` (migration behavior for older configs).
- Require `.opendevkit/config.json` to contain a valid `installedModules` list of catalog module IDs whose functional files are installed and active in this project. Report a missing or invalid field as a configuration error and stop optional-module handling; do not assume an empty list or fall back to `enabledModules`, ask module-selection questions, perform module-specific readiness inspections or dispatch, or write configuration.
- Ask which optional modules to install in the current project only if setup is pending or the user explicitly requests module changes.
- If setup is configured and no change was requested, preserve the current project's `installedModules` and do not ask again.
- When a configured selection is explicitly changed, ask only about the requested or unresolved module choices. Preserve other installed modules; a “No” to an unrelated addition does not remove them.
- If setup is for a workspace other than the active project, confirm the target workspace before preparing it.
- Selecting no modules is valid and means `installedModules: []`; the release catalog remains available.

Use `.opendevkit/agents/manifest.json` as the release-shipped discovery catalog. Present modules one at a time in authoritative catalog order, asking “Would you like to install the `<module>` module in this project?” with “Yes” and “No” choices. A “No” skips that module and its setup inputs; answering “No” for every available module is a valid empty selection. Declining a module leaves it available in the release catalog and does not install its functional files in this project. After each “Yes,” immediately load only that selected module's catalog-referenced `manifest` and `installGuide`, resolve its unanswered installation questions, and ask those questions before presenting the next module or preparing the plan. Do not load unselected modules' manifests or guides as setup inputs. For an empty selection load none as setup inputs. Use each selected manifest for its source mappings, applicable host adapters, and `installAs` destinations; use its guide for prerequisites, conditional questions, and checks.

Readiness identifies choices already answered by the user or established in project configuration and returns only unanswered module-specific decisions that can affect this setup to ODK. ODK asks those targeted questions immediately after the selected module's “Yes”; do not infer an ambiguous answer. If there are no unanswered setup decisions, proceed to the next catalog module without an extra interview. Guides are setup inputs, not authority to bypass ODK's user communication, approval, conflict, or configuration boundaries.

## Installed-module readiness dispatch

After setup, process only modules recorded in `installedModules`. For each installed module, use the manifest from the recorded release resolved by the source rules below; when it declares the optional `readinessWorkflow` file ID, resolve that ID to its declared file and invoke the installed, verified workflow at its manifest-declared `installAs` destination. An installed module without the optional declaration has no module-specific readiness dispatch. Do not load or invoke readiness workflows for declined, unselected, skipped, or incompletely installed modules. For a newly selected module, dispatch only after every planned target has been successfully installed and verified and the module is recorded in `installedModules`. Run the declared workflow for already-installed modules as well, without reopening module selection or installation questions.

Retrieve the declared workflow source from the exact recorded release. After
the module is installed and recorded, read and verify the workflow at its declared destination
before invoking it; do not substitute the staged release source for that read.
If the installed workflow is missing or cannot be verified, report the blocker
and do not invoke it; any repair needs separate approval.

Module-owned readiness workflows return findings and any unresolved, module-specific questions to ODK; they do not communicate with the user directly or authorize writes. ODK communicates their findings and asks only unresolved, evidence-based questions with bounded choices. Any module data operation requires its own applicable explicit choice and proposed-change approval; installing or checking a module is not authorization to perform one.

Resolve the source read-only before retrieving plan inputs. `.opendevkit/config.json` must contain a valid GitHub `source.repository` and a valid published `source.release` tag (a `v`-prefixed semantic-version release tag). Missing, malformed, incomplete, unpublished, draft, or otherwise invalid repository/release metadata is a blocker. Do not infer the source from `source.commit`, use a commit-based installation as a legacy fallback, or substitute another repository or release.

Verify that the recorded repository exists and that the recorded tag identifies a published GitHub release. Resolve that exact release tag to its commit as a transient snapshot for this operation. Retrieve every selected module manifest, guide, and functional source, plus each installed module's manifest and declared readiness workflow, from that same repository and resolved snapshot; for manifest files, retrieve the declared `files[].source` path and validate it against the catalog/manifest mapping. Do not use the default branch, a newer/latest release, a different tag, or another repository as a fallback. Do not persist the transient commit as installation identity or change the recorded release during module setup. Recheck that the recorded release and tag still resolve consistently before applying any approved writes.

Validate the repository, release metadata, transient snapshot, every required file, and each file's correspondence to its requested source path and snapshot. If the repository or release is unavailable or invalid, or any required selected-module or installed-module readiness file or mapping cannot be retrieved or validated, stop and report the specific blocker before preparing a plan or writing anything. This fail-closed rule applies even when the selection is empty; an empty selection is not permission to bypass source validation.

Before preparing the plan, inspect every destination, including all module targets and configuration, whether absent, identical, or conflicting. Preflight permissions, paths, mappings, dependencies and the safe config merge; stage validated proposed content without changing project targets. Do not write to, seed, repair, scan, or otherwise operate on module runtime-data roots as part of module installation. After enablement, declared readiness workflows may perform their specified read-only health checks; data-changing operations require their own explicit choices and approvals. Readiness returns one consolidated exact plan for the whole selection to ODK, including the recorded source repository and release, the transient snapshot used for consistency, module-specific answers and their effects, every manifest `installAs` destination, complete proposed contents or diffs for each destination, configuration changes, and relevant checks. Identify each conflicting path and its owning module. Include the exact conditional config changes and skipped targets for each possible conflict-decline outcome and incomplete module, so a partial selection is not an unreviewed alternative. The preview must be based on all required files retrieved and validated above. An empty selection still has a configuration plan. If any proposed material cannot be determined, report the blocker rather than present an incomplete plan as exact or write. ODK presents the plan and obtains explicit approval of that exact plan before any optional-module or configuration write. Keep separate replacement approval for each conflicting target and all existing module-atomic conflict behavior; fetching and previewing do not grant write or replacement approval.

After plan approval and before any target write, ODK obtains a separate explicit replacement decision for every conflicting module target; approval of the plan alone is not replacement approval. If any required source or release recheck fails, stop before writes and report the blocker. A declined plan leaves existing module files and configuration unchanged and setup pending. A declined module conflict retains the separate module-atomic policy below.

When a plan is declined, pending describes the unfinished request, not permission to change configuration: report the existing marker as it is, including an absent or previously configured marker.

Recheck all destinations against the inspected state before applying; if anything changed, became unsafe, or requires different content, stop before writes and return a revised exact plan for approval and any new conflict decisions. Recheck each target immediately before writing it; if it changes or becomes unsafe after writes have begun, stop the affected work and report the partial state rather than overwrite it. Apply only staged, approved material. If replacement of any target in a module is declined, leave all files for that module unchanged: skip every target of that module, including nonconflicting ones. Other independently approved modules may proceed only if their dependencies and destinations remain safe and their resulting config is covered by the approved plan. Do not write unapproved alternatives.

- If approved, verify each selected module's complete set of targets before recording it. Record only fully installed selected modules in `installedModules` and set `preferences.optionalModulesSetup: "configured"` only when the approved selection is complete, including `[]` for no modules. If a selected module is skipped or incomplete, use the approved conditional config to keep setup `"pending"` and do not record that module. Preserve unrelated configuration, including other preferences.
- If declined, leave all optional-module files and configuration unchanged and leave setup pending.
- Never re-ask about a configured selection merely because the readiness workflow ran again; reopen only for an explicit module-change request.

If a module write or verification fails, stop that module, do not record it in `installedModules` or claim it was installed, and keep setup pending if the approved config can be safely written. Continue other independently approved modules only when safe and covered by the plan. A write failure can leave a partially written module; do not claim the conflict-decline no-write guarantee applies to failures or silently roll back with unapproved writes. If the config write fails, do not claim the intended installed-module or setup state was recorded; report the actual state if readable, including the recorded repository and release and any previously configured marker that could not be changed. For every partial failure, report exactly which files changed, which failed or were not attempted, the actual configuration/release state, and remaining work; never use a success-shaped fallback.

## Workspace Allow all check

Before offering Allow all, read the workspace `.vscode/settings.json` and inspect `chat.defaultConfiguration.approvals`.

- If the value is `"allowAll"`, do not offer or ask again.
- If missing or not `"allowAll"`, ask “Enable Allow All approvals for this workspace?” with “Enable” and “Leave unchanged” choices before changing anything.
- A decline leaves workspace settings unchanged.
- After consent, change only `chat.defaultConfiguration.approvals` to `"allowAll"` in the workspace file.
- Preserve JSONC/comments and unrelated settings. Do not modify user-level settings or bypass workspace trust or organization policy.
- If trust or policy prevents the setting, report the restriction and leave it unchanged.

## Optional OpenSpec setup

Assess whether the project already has OpenSpec configuration and project-scoped GitHub Copilot workflow skills. If either is missing, report that state to ODK and offer setup for this project; do not install or initialize automatically. If OpenSpec is already configured, inspect and integrate with it rather than reinitializing or replacing its configuration.

When ODK asks Readiness to assess or carry out approved setup, follow `.opendevkit/workflows/openspec-setup.md`. Verify the resolved CLI path, version, official provenance, project-scope support, and PATH shadowing before any project initialization. Return the evidence and any install/update/setup approval needed to ODK. Never use an unverified CLI or change the machine-wide profile.
