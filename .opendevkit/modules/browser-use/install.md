# Browser-use module installation

## Prerequisites

- The core ODK kit is installed and the user selected the browser-use module.
- This release supplies a GitHub Copilot adapter only.
- Installation planning and application use the shared Readiness review,
  conflict handling, and explicit approval.

## Questions

An optional browser preference is stored in `.opendevkit/config.json` at
`preferences.browserUse.browser`; `"chrome"` is the supported value. Use an
existing explicit answer; do not infer a preference or ask when none is
required. Follow the selection and approved-write rules in
`.opendevkit/modules/browser-use/core/workflows/browser-use.md`.

## Install and verify

Use this module's `manifest.json` as the sole source for installable files and
destinations. Include the selected module's declared targets in the shared
approved plan. After installation, verify the adapter and declared module
files and confirm that ODK can delegate browser work to the specialist.

Module selection alone does not authorize browser profile data operations or
changes to an existing Playwright MCP configuration. For discovery, approved
setup, and verification follow
`.opendevkit/modules/browser-use/core/workflows/playwright-mcp-setup.md`.

After successful enablement, Readiness runs the read-only module check in
`.opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md`.
Any prerequisite setup or correction requires separate applicable approval.
