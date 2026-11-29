# Playwright MCP setup

ODK owns user communication and approvals. Perform discovery read-only and
return evidence, blockers, and proposed changes to ODK; do not install
software, alter configuration, or start a browser during discovery.

## Discover prerequisites and existing integrations

Check that Node.js 20 or newer and `npx` are available where the server runs,
and that the selected supported browser is installed. Report missing,
incompatible, and failed checks distinctly. Offer prerequisite setup
separately; do not install Node.js or Chrome implicitly.

For protected machine-local storage, Linux also requires `getfacl` at
`/usr/bin/getfacl` or `/bin/getfacl`. Report it as missing if unavailable and
obtain separate approval for any installation. On macOS, the storage check
uses `/bin/ls` to inspect ACLs. If ACL inspection is unsupported, fails, or
finds unverified access, report a blocker; do not rely on mode bits alone.

Inspect the session's available Playwright MCP tools and applicable Copilot
MCP configuration, including workspace-root `.mcp.json` and relevant
user-level or host-managed entries. Identify each server's actual name,
publisher, source, transport, and settings without exposing credentials.
An installed package, a similarly named tool, or a configuration entry alone
does not prove the integration is usable in the intended Copilot session.

Reuse an existing integration without replacing its configuration only when
its publisher, tools, dedicated profile, guarded project-window targeting,
coordination, and browser lifetime are verified. If any requirement cannot be
established, report it as unverified. If an integration is missing or
incompatible, explain the issue and offer an applicable setup or correction;
do not silently replace an existing entry.

The Copilot specialist is limited to the `odkBrowserUse/*` server namespace.
If a verified compatible integration is registered under another name,
propose a separately approved `odkBrowserUse` alias that reuses that
integration without changing its existing entry. Verify that the alias retains
the required guarded behavior and does not launch a competing profile owner.
If an alias cannot safely reuse the integration, report the blocker instead of
claiming readiness. Do not overwrite an existing conflicting `odkBrowserUse`
entry without separate replacement approval.

## Plan and approve changes

The official npm package is `@playwright/mcp`. Its documented launch example,
`npx -y @playwright/mcp@latest`, is not by itself a complete browser-use
setup. Prefer a workspace-scoped Copilot connection in workspace-root
`.mcp.json`, using the native `mcpServers` format and preserving unrelated
entries. Do not configure separate browser owners against the shared profile.

Before any installation or configuration write, prepare an exact plan
containing the package and version, commands, affected paths, complete config
changes, local browser and connection details, prerequisites, and verification
steps. Use only a guarded ownership mechanism and connection settings already
verified to satisfy the module's lifecycle requirements. If those settings
cannot be established, report the blocker instead of presenting a guessed
configuration as ready.

Return both warnings below to ODK verbatim. ODK must present both verbatim
before requesting approval, not summarize away either risk:

- An unauthenticated loopback MCP endpoint can be used by other local clients
  to access AI browser sessions and invoke any arbitrary-code capability it
  exposes. Loopback is not a local-user security boundary.
- A loopback Chrome CDP endpoint can allow other local clients to control the
  browser and access its sessions. Loopback is not a local-user security
  boundary.

Keep credentials and browser profile data out of configuration,
module-generated diagnostics, and project files. Configure Playwright MCP
output files in protected machine-local storage outside the project, and do
not transmit their contents.

Wait for explicit approval of the exact plan before making changes. Obtain
separate replacement approval for each conflicting existing entry; a declined
replacement must not be changed. If setup is declined, a prerequisite is
unavailable, or a write fails, stop and report the actual state.
After a failed installation or configuration step, do not attempt subsequent
setup steps or verification; report the failure and any partial state.

## Configure the guarded bridge

The module's `core/package.json` and `core/package-lock.json` pin the bridge
dependencies and official `@playwright/mcp` package. The tested Playwright MCP
version is `0.0.86`; do not silently substitute a different version. The
bridge starts a loopback-only Playwright MCP service for each page operation
and attaches it to the independently managed AI Chrome. It does not replace
an existing Playwright server.

For a new installation, propose a protected, machine-local runtime directory
outside every project, separate from the profile and diagnostics. Do not
install `node_modules` into the module or project. Include the exact steps to
create and verify that directory, copy the module's package and lock files
there, and run `npm ci --ignore-scripts --no-audit --no-fund --prefix` with
that absolute directory as its argument. Show the complete command with all
flags and the resolved directory in the plan itself before requesting
approval; describing it only as `npm ci` is insufficient. Do not overwrite or
modify a runtime used by another project or in-flight operation; use a new
directory when changing dependencies. Verify the installed package and CLI
path before configuring the bridge. All of these changes require approval.

For the workspace-root `.mcp.json`, prepare an `odkBrowserUse` entry in the
native `mcpServers` object. Resolve each placeholder below to a verified
absolute path and show the complete resulting entry before approval. The
working directory must be the current project root so project ownership is
derived from the right project. Do not use this template unchanged.

```json
{
  "type": "stdio",
  "command": "<absolute-node-executable>",
  "args": ["<project-root>/.opendevkit/modules/browser-use/core/bridge-server.cjs"],
  "cwd": "<project-root>",
  "env": {
    "ODK_BROWSER_USE_RUNTIME_DIR": "<protected-runtime-directory>",
    "ODK_BROWSER_USE_CHROME_PATH": "<selected-chrome-executable>",
    "ODK_BROWSER_USE_PLAYWRIGHT_CLI": "<protected-runtime-directory>/node_modules/@playwright/mcp/cli.js"
  },
  "tools": ["browser_open_task", "browser_page", "browser_list_task"]
}
```

The runtime directory and Chrome path are machine-specific; do not treat an
entry copied from another machine as verified. Preserve other servers and
configuration. If the intended Copilot host cannot use the entry, its working
directory, or its tool namespace, report the setup as unverified. macOS has
been exercised with temporary Chrome profiles; Linux and Windows lifecycle
and storage protection have not been verified.

## Verify

After approved setup, confirm the required server and tools are available to
the intended Copilot session. Obtain any additional approval needed for a
low-impact tool check and lifecycle verification, without disrupting existing
windows. Report startup errors, missing tools, incompatible behavior, and
unverified requirements rather than claiming success. Never copy profile
contents or credentials into the verification report.
