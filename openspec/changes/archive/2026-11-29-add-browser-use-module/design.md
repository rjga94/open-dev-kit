# Design

## Context

ODK's optional modules are registered in the central catalog and core installation inventory, with install mappings in each module manifest and setup governed by Readiness's exact-plan and approval rules. The existing Wiki module separates shared instructions from the GitHub Copilot adapter. See `proposal.md` for the motivation and `specs/browser-use/spec.md` for the behavior contract.

Playwright MCP supports persistent user-data directories and a shared browser context for HTTP clients. Its documentation warns that a persistent profile cannot be opened by multiple browser instances at once. Therefore, a separate MCP-launched Chrome per project cannot satisfy both the shared-profile and per-project-window requirements.

## Goals / Non-Goals

**Goals:**
- Keep shared browser policy, Chrome-specific behavior, and host-specific packaging separately maintainable.
- Coordinate project windows over one machine-local Chrome profile without interfering with other projects.
- Make the required lifecycle verifiable, not merely an instruction to avoid closing the browser.

**Non-Goals:**
- Support browsers other than Chrome or hosts other than the validated GitHub Copilot adapter.
- Reuse the user's ordinary browser profile or synchronize AI sessions between machines.
- Guarantee that websites retain authentication beyond their own expiration or revocation rules.
- Authenticate or isolate local clients of the shared MCP endpoint in this change.

## Decisions

### Package as a normal ODK optional module

Add a manifest, install guide, shared specialist/workflows under `core/`, Chrome-specific guidance in a separate browser directory, and a hidden Copilot adapter. Register metadata in the catalog and core installation inventory; route enabled browser requests through the specialist. Existing Readiness approval, conflict, exact-release, and update handling remain authoritative. Do not invent a slash command unless necessary for the workflow.

In a trusted temporary VS Code workspace containing the hidden adapter and
specialist guidance, Copilot discovered `ODK Browser Use` and delegated a
read-only test that returned `READY`. This verifies specialist discovery, not
release-based installation or availability of the guarded MCP tools.

After the fixture's workspace MCP configuration was added and its VS Code
window reloaded, a new Copilot session reported all three `odkBrowserUse`
tools in its available tool inventory. With separate user approval, the same
session invoked `browser_open_task` once and reported a new task tab and its
identifiers. This verifies host discovery and one tool call, not the other
setup scenarios or release installation.

Alternative: putting browser rules into the orchestrator would couple general routing to a specific optional capability and bypass module ownership.

### Integrate with Readiness through the module

The catalog exposes browser-use in the existing optional-module interview. Declare a module-owned readiness workflow in the manifest so the existing Readiness dispatcher invokes it only after successful enablement and on later runs while enabled. The workflow checks the project preference, supported browser availability and selection, Playwright MCP availability and compatibility, and required configuration. It returns findings and unresolved choices to ODK rather than communicating directly.

Checks are read-only: do not launch or close browsers, change profile data, install dependencies, or repair configuration. Report checks that cannot be established without side effects as unverified. ODK offers applicable setup or correction and obtains the separate approvals required by the existing workflows before any changes. Declined, skipped, and incompletely installed modules are not checked.

Alternative: hard-code a browser-specific check in core Readiness. This would duplicate the existing module dispatch mechanism and unnecessarily couple core to an optional module.

### Resolve selection before starting browser work

Keep the explicit browser preference in project-local ODK configuration, preserving unrelated keys and using the existing approval boundaries for configuration writes. Resolve an explicit preference first; if unavailable or unsupported, ask for a different preference, not automatic fallback. With no preference, use the installed supported default browser, then another installed supported browser, or prompt for installation. Chrome is the sole supported candidate now. Explicit failure to detect the required machine state blocks use.

Alternative: store a machine-wide selection. That would make one project's explicit choice silently change the behavior of another project.

### Share a Chrome process, not separate profile copies

Use one dedicated persistent AI user-data directory outside project-managed files and the normal user profile. The integration must coordinate a single owner of that profile across project clients. Prefer an independently launched Chrome process that Playwright MCP attaches to through CDP, provided the two-project feasibility gate verifies the complete lifecycle and coordination contract. Project clients need reliable project-to-window ownership, reattachment after client disconnect, and serialized or otherwise safe concurrent operations. Protect the profile directory and coordination files from unintended filesystem access; local MCP client authentication is deferred.

The browser lifetime must not be tied to a single agent task or project client. An MCP session or service need not remain alive between tasks if the independently launched browser and its project main windows remain open and can be safely reattached. Each project's work must target its own main window or a verified task-owned site popup, and cleanup must not touch other projects' tabs or windows. Allow temporary site-created popup windows when needed; associate their targets and windows with the originating task before acting on or cleaning them up. If a browser window or profile cannot be identified and controlled safely, stop and report rather than launch a duplicate or use another profile. Closing the final task tab requires a retained neutral tab so the project main window remains open.

Alternatives: independent MCP-launched browsers with the same profile encounter Chrome's profile lock; per-project profile copies would lose shared login state; merely instructing an agent to reuse a window cannot ensure lifecycle or cross-project coordination. An MCP-launched browser with a long-lived keeper session remains a candidate only if the independent-browser approach cannot meet the contract.

#### Initial two-client feasibility result

On macOS, with Node.js 22.23.3, Google Chrome 158.0.8127.89, and `@playwright/mcp` 0.0.86, a loopback MCP server using `--browser chrome --user-data-dir <temporary-directory> --shared-browser-context --idle-timeout 0` accepted two independent HTTP MCP sessions. From the first session, `browser_navigate` initialized the browser and `browser_run_code_unsafe` created a second window using `page.context().newCDPSession(page)` and `Target.createTarget` with `newWindow: true`. `Browser.getWindowForTarget` returned distinct window IDs. A persistent dummy cookie added through the first session's context was visible in the second session. After the second session called `browser_tabs` with `list`, it selected the other tab and observed the second window ID; the first session continued to target its original window.

To reproduce, start the official server with those options, `--host 127.0.0.1`, a free `--port`, and a fresh temporary user-data directory; initialize two MCP HTTP clients against its `/mcp` endpoint. Use the calls above, add a dummy cookie for a local URL with `page.context().addCookies`, then compare the contexts' cookies and CDP window IDs. Close the test server and delete only its temporary profile afterward. The test server exposes unauthenticated local access and must not use a real profile or credentials. This establishes only the two-client shared-context capability; reconnect, owner coordination, restart persistence, and cleanup remain separate verification tasks.

#### Reconnection and profile-lock result

The same MCP and Chrome versions retain both window and target IDs across explicit disconnection of the two project clients when a third, long-lived keeper MCP session remains connected. A new client can list the tabs, select each one, and recover the same target and window IDs. Without a keeper, disconnecting all clients reduced the reconnecting client's visible window set, so a long-lived server alone is insufficient. A second MCP server using the same profile rejected browser launch with a profile-in-use error while the original server remained usable.

This result applies to the MCP-launched browser, not necessarily independently launched Chrome. Project-to-window mappings must use verified target and window IDs rather than tab indexes alone. Bind each operation to its verified target as described below, and serialize changes that would race with ownership or tab cleanup. If the mapping or single owner cannot be verified, fail closed. To reproduce the probe, use a temporary profile and two project HTTP clients as above, add a third MCP session that lists the shared tabs, disconnect both project sessions via HTTP `DELETE`, reconnect a fresh client, and compare `Target.getTargetInfo` and `Browser.getWindowForTarget` for each selected tab. Then start a second server against the same profile and confirm its navigation fails while the original remains usable. Stop both servers and remove only the temporary test profile.

#### Independent Chrome attachment result

On the same macOS, Chrome, Node.js, and Playwright MCP versions, Chrome was launched independently with a temporary user-data directory and a loopback remote-debugging port. An HTTP MCP server attached using `--cdp-endpoint`; after a client listed tabs and disconnected via HTTP `DELETE`, the original Chrome page remained available through CDP. The same page remained available after stopping the MCP server. The browser was then stopped and the temporary profile removed.

This single-page check shows that a keeper session is not necessary merely to leave independently launched Chrome open.

A subsequent temporary-profile test created two Chrome windows through CDP and attached two HTTP MCP clients. Each client selected a different page and verified its CDP target and window IDs. Both windows and their IDs survived disconnection of the clients and an MCP server restart; fresh clients listed, selected, and verified the original targets. A second independently attached MCP server also selected a target without owning another browser. A competing MCP-launched Chrome using the same profile failed, while both original windows remained accessible. The test stopped all test processes and removed the temporary profile.

These results establish transport and browser behavior, not a complete project ownership mechanism. In particular, title and tab index were used only to locate test pages; they are not safe ownership identifiers. Cross-client locking, durable project-to-window mapping, safe concurrent modifications, failure recovery, and persistent cookies across browser restart remain unverified.

A later temporary-profile lifecycle test on the same versions set a persistent
cookie through the guarded bridge, reused two distinct project windows, and
confirmed that their neutral tabs survived task cleanup and MCP server exit.
After a clean Chrome shutdown and restart with the same profile, the cookie was
still present. An earlier forced SIGTERM shutdown produced an intermittent
missing cookie, so this result does not guarantee persistence after a crash.
The test starts and initializes the browser, observer, and MCP service manually;
it does not establish automatic startup or recovery. The reproducible test is
`tests/test_browser_real_bridge.cjs` with its three test-runtime environment
variables set.

A separate headed Chrome probe with `--no-startup-window` and a temporary
profile started with no page targets and exited cleanly via CDP. This does
not by itself verify owner detection, concurrent startup, or restart recovery.
In a headless temporary-profile probe, a second Chrome process using the
same profile exited with code 21 while the first remained available and had
no page targets. A headed probe with the same temporary-profile arguments
instead exited with code 0; the original process remained available and had
no page targets. A successful child exit therefore does not prove that the
child became the profile owner. Neither probe establishes competing launch
behavior on other platforms.

The automated startup and bridge checks now use a locked installation of
Playwright MCP 0.0.86 and temporary profiles on macOS. They exercise a fresh
bridge-started browser, concurrent startup and reuse, distinct project
windows, rejection of an unmanaged profile, clean restart with a persistent
cookie, and loss of the popup observer. A real per-operation service also
finishes an in-flight navigation after its caller is terminated while a
competing operation remains locked out. The reproducible test is
`tests/test_browser_startup.cjs` with its three test-runtime environment
variables set. These checks do not establish availability in the intended
Copilot session or verify Linux and Windows behavior.

The same test exposed a cross-project targeting hazard: with two project pages
open, closing project A's selected page through CDP caused its MCP session to
select project B's page automatically. A subsequent `browser_evaluate` from
project A read project B's title and target ID without an explicit tab
selection. A separate ownership check before an ordinary MCP call is not
sufficient to exclude this race if the selected page closes between calls.
The integration needs a verified fail-closed way to bind each operation to the
intended target, not merely a shared lock or a prior tab-index check.

#### Guard every project operation

Investigate and verify a guarded Playwright MCP interaction mechanism that
binds each operation, including navigation, page inspection, tab creation, and
cleanup, to the current project's verified target and window. The ownership
check and action must not depend on an MCP session's mutable current-tab
selection remaining unchanged between separate calls. If the target is closed,
changes ownership, or cannot be verified during the operation, fail without
acting on another project's page. Window recreation must follow the existing
single-owner and safe-reattachment rules.

Use temporary profiles to test normal two-project use, a target closing between
selection and action, concurrent operations, and reconnects. Verify that a
failed operation does not inspect page content, navigate, modify, or close the
other project's tabs, and does not expose their metadata to the specialist.
Playwright MCP may internally collect other tabs' titles and URLs while building
responses; the bridge must remove those details, including on error, before
returning a response. Ordinary unguarded current-tab tools must not be used for
project operations unless the integration proves that they preserve these
invariants.
If the mechanism exposes arbitrary-code execution, include that capability in
the existing local-access warning. This guards the module's own operations; it
does not claim to isolate other local clients, whose authentication remains out
of scope. If no compatible mechanism can be verified, stop rather than weaken
the project-window contract.

On the versions above, a temporary-profile probe used `browser_run_code_unsafe`
to check the supplied page's CDP target and window IDs and then perform the
page action within the same call. Two clients could concurrently read their
own pages and reconnect after an MCP restart. After project A's page was
closed and its session automatically selected B, A's guarded navigation failed
on the target mismatch and B remained unchanged. When A's page was closed
after its guard passed but before navigation, the page-bound action failed and
B again remained unchanged. A guarded `window.open` created a task tab in A's
window even while B was selected in its own session; guarded closure of that
task tab left both project windows open. These checks validate the
operation-binding technique only; the guard must be applied to every operation.

The feasibility prototype also used an atomic lock-directory acquisition and a
local project-to-target/window mapping. Separate client processes serialized
guarded MCP calls under the lock and reattached to their mapped windows after
the MCP server restarted. The prototype rejected a project attempting to use
the other project's mapping; a second browser owner was rejected by Chrome's
profile lock, and an existing or stale coordination lock timed out without
being removed. To reproduce, launch independent Chrome and MCP with a temporary
profile as above, create two CDP windows, store their distinct target/window
IDs in a temporary state file, and have two client processes acquire the same
lock directory before checking their mappings and calling the guarded
`browser_run_code_unsafe` operation. Disconnect the clients, restart MCP,
reattach and repeat. Hold the lock to verify a second acquisition fails closed;
also try launching another MCP-owned browser with the same profile.

This prototype does not implement production state durability, stale-lock
recovery, canonical project identity, or a mechanism that forces every
operation through the guard. Those are implementation and lifecycle
verification work, not established by the feasibility probe.

An interruption probe killed the client process while a guarded MCP call held
the lock and was paused between two changes to its own test page. The lock
remained, but the MCP server still completed the second change after the
client died. Therefore a dead client PID is not evidence that an in-flight
operation stopped. Never automatically discard an abandoned lock based only
on the client process exiting; recovery must establish that outstanding
operations are finished or cancelled before granting another owner.

In a follow-up probe, a separate per-operation worker held the lock and awaited
the MCP result while its calling process was terminated. A second project's
guarded request waited until the worker finished and released the lock, then
completed against its own window. The worker existed only for the in-flight
operation; this did not require a keeper MCP session between tasks. If the
worker itself dies or its operation cannot be verified as finished, the stale
lock remains a blocker rather than being cleared automatically.

A further Chrome 158 / Playwright MCP 0.0.86 probe showed that a modal dialog
can make the MCP tool respond before the submitted code finishes, even while
the client is alive. The bridge must therefore treat a response alone as
insufficient proof of completion. The guarded code returns a per-operation
unpredictable completion token only after its action finishes or fails; the
worker may release coordination only after extracting a valid tokened result.
Missing or malformed results and transport errors leave the lock in place.

#### Observe popup ownership between operations

Operation-time snapshots are not sufficient: in a real-browser test, a
site-created popup appeared after the initiating operation had returned and was
not discovered until a later operation. Use a persistent local observer to
track task-owned popup targets and their opener relationships between
operations, including after a task client disconnects. Coordinate its
ownership updates with project operations and persist them before acting on or
cleaning up those targets. Retain the main-window and cross-project isolation
invariants.

The observer must detect interruption or loss of event history and fail closed
until ownership can be established safely; it must not guess ownership from
page titles, URLs, timing, or the currently selected tab. Verify startup,
reconnection, delayed and nested popups, transient openers, simultaneous
project activity, and observer failure with temporary profiles. If attribution
or recovery cannot be established, report the blocker instead of silently
ignoring an untracked popup or acting on another project's window.

In a headless Chrome 158 test with popup blocking disabled, a CDP connection
using `Target.setDiscoverTargets` received `Target.targetCreated` events for a
delayed popup and its nested popup before the intermediate opener closed. The
events retained the opener chain. This is evidence for an observer, not proof
of a complete observer implementation or recovery after a connection gap.

### Treat setup and browser state as distinct resources

The module installation and readiness guidance must specify this setup sequence:

1. Inspect available Playwright MCP tools and relevant Copilot configuration without starting a browser. Identify existing servers, their source and compatibility without exposing credentials. Verify the publisher's prerequisites: Node.js 20 or newer and `npx` available where the server runs; detect an installed supported Chrome.
2. Reuse an existing integration only if its publisher, configuration, and capabilities can be verified against the shared-profile, per-project-window, and lifetime requirements. If the evidence is insufficient, report it as unverified. If absent or incompatible, explain the issue and offer setup; do not silently replace or modify an existing entry.
3. Before any installation or configuration write, present the exact package/version, commands, affected paths, configuration changes, local service and connection details, prerequisites, and verification steps for approval. Warn that an unauthenticated local MCP endpoint can be accessed by other local clients, including access to AI browser sessions and arbitrary-code capabilities exposed by the server. If using a local CDP endpoint, also warn that other local clients may use it to control the browser and access its sessions. Obtain separate replacement approval for an existing conflicting entry. If the user declines or a prerequisite cannot be met, stop and report the blocker.
4. Use the official npm package `@playwright/mcp`; its documented `npx -y @playwright/mcp@latest` is a package-launch example, not a complete solution for this module. The exact version and launch settings must be included in the approved plan. If Node.js or Chrome is missing, offer the relevant prerequisite setup separately rather than installing it implicitly.
5. Prefer a workspace-scoped Copilot connection in workspace-root `.mcp.json`, using the native `mcpServers` format and preserving unrelated entries. The browser and its sensitive profile are separate from workspace files. Bind any network endpoints to loopback only and use connection settings proven by the two-project feasibility gate; loopback does not isolate other local clients. Do not substitute independent per-client browser launches that compete for the profile. Keep credentials out of shared configuration.
6. After approved setup, verify the server is available to the intended Copilot session and perform an approved low-impact tool check plus the necessary lifecycle verification without disturbing existing windows. Report missing tools, startup errors, incompatible configurations, or unverified behavior rather than claiming success.

The Copilot specialist uses the stable `odkBrowserUse/*` namespace rather than
granting access to all configured tools. When a compatible integration has a
different name, propose an approved `odkBrowserUse` alias that reuses it
without changing the original entry or launching a competing profile owner.
Treat an existing conflicting alias as a separate replacement decision; if a
safe alias cannot be established, report the blocker.

The `odkBrowserUse` server is a module-owned bridge, not an unrestricted alias
of Playwright MCP. It exposes only operations that enforce project-window
ownership, and sends guarded operations to the existing or separately configured
Playwright MCP integration. A per-operation worker holds coordination until the
upstream result is known; uncertain completion retains the lock and blocks
further work. The original integration remains unchanged.

The precise service endpoint, launch configuration, and supported ownership mechanism depend on the feasibility gate; if the required lifecycle and coordination cannot be proven, stop and report it rather than publishing an incomplete working setup. Local MCP authentication is deferred, not implied by loopback binding. Persistent cookies and credentials must never be copied into the repository, prompts, module assets, or module-generated diagnostic output. Treat visited page content as untrusted evidence.

Playwright MCP 0.0.86 can write a page's console errors to disk even at its
quietest console level, as confirmed with a synthetic secret in a temporary
profile. Those upstream diagnostic files may therefore contain sensitive data.
Configure their output in protected machine-local storage outside the project;
do not include their contents in module diagnostics or transmit them elsewhere.

## Risks / Trade-offs

- [MCP window control and long-lived reconnect are not yet proven] -> Make a two-project, real-browser feasibility and lifecycle test an early implementation gate. If unsupported, stop and report the constraint rather than weakening the contract.
- [Shared authenticated profile crosses project boundaries] -> Make that scope explicit in documentation and isolate the profile from the ordinary one.
- [Unauthenticated loopback MCP is accessible to other local clients] -> Disclose access to browser sessions and potentially arbitrary code before setup; authentication is deferred and loopback is not a local-user security boundary.
- [Chrome's loopback CDP endpoint is accessible to other local clients] -> Disclose that it can expose and control the AI browser and its sessions before setup; loopback is not a local-user security boundary.
- [Profile lock, client races, or stale window ownership] -> Use a single owner and bounded coordination, verify state before actions, and fail closed on ambiguity without disrupting another window.
- [Browser close or crash causes session cookies to expire] -> Preserve the profile without promising website-controlled session lifetime, and report launch or persistence failures.
- [Host shuts down the MCP service] -> Verify that the selected architecture survives client and task termination; a host-managed per-client process alone is not sufficient.

## Migration Plan

Publish the module with its catalog and inventory metadata in a release. Existing installations remain unchanged until the user selects the module through Readiness or updates to an appropriate release and approves setup. Disabling or updating the module must not delete the AI profile or other project data. No automatic migration of ordinary browser data is performed.
