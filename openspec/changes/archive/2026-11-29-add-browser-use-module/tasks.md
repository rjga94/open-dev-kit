# Tasks

## 1. Browser lifecycle feasibility

- [x] 1.1 Validate Playwright MCP and Chrome can share one dedicated persistent profile across two project clients while creating and identifying separate project windows; record the tested versions and reproducible result. Stop and report a blocker if the contract cannot be met.
- [x] 1.2 Verify the chosen local coordination and transport survive client/task disconnect, safely reconnect to the correct windows, and prevent competing profile owners; demonstrate failure handling with a temporary test profile.

## 2. Module packaging and setup

- [x] 2.1 Add the browser-use manifest, install guide, shared specialist, Chrome-specific directory, and hidden GitHub Copilot adapter; register module metadata and routing, and verify declared files and specialist discovery.
- [x] 2.2 Specify and implement Playwright MCP setup guidance covering Node.js 20+, `npx`, Chrome, existing integration discovery, the official package, workspace-root Copilot configuration, approved changes, and post-setup verification; test available, missing, incompatible, declined, failed, and unverified paths without silently replacing existing entries.
- [x] 2.3 Add and document project-local browser preferences and selection rules, including invalid preference prompts, machine-default detection, installed Chrome fallback, missing browsers, and discovery errors; verify each path with focused tests.
- [x] 2.4 Add the manifest-declared browser-use Readiness workflow and document its read-only browser, preference, MCP, and configuration checks; test missing, incompatible, and unverified findings without browser launch or profile changes.
- [x] 2.5 Verify Readiness offers browser-use during optional setup, invokes its check after successful enablement and on later enabled runs, and skips declined, skipped, or incompletely installed modules; test that setup and repairs require separate approval.

## 3. Shared profile and project windows

- [x] 3.1 Implement the verified machine-local shared-profile ownership and project-window coordination, including safe concurrent use and explicit blocker reporting; test two projects, conflicting ownership, and reconnects.
- [x] 3.2 Implement and document task-tab and site-popup ownership and cleanup, including a persistent observer for popups between operations and fail-closed handling of lost event history; retain needed tabs and popups and the project main window even after the last task tab closes, and test that another project's tabs and windows remain untouched.
- [x] 3.3 Keep profile, coordination files, and Playwright MCP diagnostic files in protected machine-local storage outside project assets; bind the MCP endpoint to loopback, document its local-client access risk and shared sessions, and test the setup warning and absence of credentials in managed assets and module-generated diagnostic output.
- [x] 3.4 Run a real Chrome and Playwright MCP lifecycle check using a temporary AI profile: persist a test cookie across browser restart, reuse each project window, and verify windows remain open after task/client completion.

## 4. Integration verification

- [x] 4.1 Verify optional setup, disabled-module behavior, release-update preservation, existing module conflict and approval handling, and relevant documentation using focused repository tests.
- [x] 4.2 Run `python3 scripts/validate_module_manifests.py`, `python3 -m unittest discover -s tests -p 'test_module_manifest_validator.py'`, affected guidance tests, and `git diff --check`; report failures and any unverified environment-dependent checks.
