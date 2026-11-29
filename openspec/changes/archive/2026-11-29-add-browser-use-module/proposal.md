# Proposal

## Why

ODK has no consistent browser-use module for web navigation that retains AI sessions without using a person's ordinary browser profile. A persistent profile and reusable project windows avoid repeatedly opening and closing browser windows for each task.

## What Changes

- Add an optional `browser-use` module that routes browser work through ODK and Playwright MCP, with a browser-independent core and separate Chrome-specific guidance.
- Remember an optional browser preference per project; otherwise select the supported machine default or another installed supported browser, prompting when the requested or required browser is unavailable.
- Document and perform approved Playwright MCP prerequisite checks, detection, installation or configuration, and verification; preserve existing configuration and report blockers.
- Have Readiness offer the module during optional setup and check its browser, preference, MCP, and configuration readiness after enablement and on later runs.
- Use a separate machine-wide AI profile shared across projects, with one reusable main window per project, preserving persisted sessions across restarts. Allow temporary site-created popup windows; leave project main windows open and close only task tabs or popups no longer needed.
- Defer authentication of the local MCP connection and disclose the resulting local-access risk before setup.
- Document and validate the module, setup, selection, persistence, lifecycle, and failure behavior; preserve existing ODK module and release-update boundaries.

## Capabilities

### New Capabilities

- `browser-use`: Optional Playwright MCP browser navigation, browser selection, persistent profile, and shared window lifecycle.

### Modified Capabilities

None.

## Impact

- Adds optional-module metadata, shared browser guidance, Chrome-specific guidance, and a GitHub Copilot adapter.
- Updates the module catalog, core installation inventory, ODK routing, relevant documentation, and focused tests.
- Depends on a working Playwright MCP integration and an installed supported Chrome browser. Browser state contains sensitive session data and must remain separate from project files and normal user profiles.
- Other browsers and other host adapters are out of scope.
