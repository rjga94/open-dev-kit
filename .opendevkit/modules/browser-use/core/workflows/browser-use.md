# Browser-use module

The optional browser-use module uses Playwright MCP for web navigation.
ODK routes browser work to its internal specialist only when `"browser-use"` is
recorded in `.opendevkit/config.json` under `installedModules`.
The browser preference is project-specific; the dedicated AI profile is shared
on the machine and each project uses its own browser window.

## Browser selection

Read `.opendevkit/config.json` and use `preferences.browserUse.browser` for an
explicit project preference. The only supported value is `"chrome"`. An absent
key means automatic selection; an invalid JSON file, malformed `preferences`
or `browserUse` object, or a non-string browser value is a configuration
error, not an absent preference. Report the error and ask ODK to offer a
correction; do not overwrite malformed configuration.

An explicit browser choice in the current request takes precedence over a
saved choice. Check that the chosen browser is supported and installed. If
the choice or saved preference is unsupported or unavailable, explain the
problem and ask ODK to offer an available supported browser or installation
of Chrome; do not silently fall back. If the user declines or does not make
a valid choice, stop and report the blocker. Choosing an uninstalled browser
does not make it available; verify it is installed before proceeding.

When there is no explicit choice or saved preference, discover the machine's
default browser and installed supported browsers from platform metadata. If
the installed default is supported, use it; otherwise use installed Chrome.
If no supported browser is installed, ask ODK to offer Chrome installation
and stop until it is available. If discovery fails or cannot distinguish an
absent browser from an inspection error, report the blocker rather than
assuming a result. A failed default-browser check is a blocker even when
Chrome is the only supported installed browser; do not infer the result from
the current list of supported browsers.

Only an explicit choice creates or changes a preference. Before writing,
return the exact proposed configuration change to ODK and wait for the
applicable explicit approval. Write `"chrome"` to
`preferences.browserUse.browser`, preserving all unrelated configuration.
If approval is declined or the configuration cannot be safely merged, do not
write and report the outcome. Automatic selection never saves a preference.

Use only a supported installed browser. Google Chrome is the supported browser
in this release; follow `.opendevkit/modules/browser-use/browsers/chrome/browser.md`
for its integration. For Playwright MCP discovery, approved setup, and
verification follow
`.opendevkit/modules/browser-use/core/workflows/playwright-mcp-setup.md`.
Do not use the person's ordinary browser profile or
expose profile contents in project files, logs, or responses.

After setup is verified, use only the `odkBrowserUse` guarded tools for
browser interaction. Call `browser_open_task` once for a new task and retain
the returned `taskId` and `targetId`. Use `browser_page` with those identifiers
for supported inspection, navigation, interaction, and closure. If a target is
a task-owned popup, use its ID from `browser_list_task` with the same task ID.
Do not invoke unrestricted Playwright or CDP tools as a workaround for a
failed or unsupported guarded operation; report the blocker instead.

Keep the project's main browser window open after work. A site may open a
temporary popup window for a task; verify its ownership before using or
closing it. The bridge's `browser_list_task` reports recorded target IDs for
the current project's task, not proof that those targets are still open or
that every popup has been observed. Verify a target before acting on it.
After an action that may open a popup, list the task's targets before using
one. During cleanup, list again after closing a target so delayed or nested
task-owned popups can be handled as well. Close only task tabs and popups no
longer needed, preserving other projects' tabs and windows. If observation is
interrupted, report the blocker instead of assuming cleanup is complete.
If the required browser, profile, service, or
project window cannot be verified or safely controlled, report the blocker to
ODK rather than silently using an alternative.
