# Browser-use readiness

Run only when `"browser-use"` is recorded in `installedModules` and core Readiness dispatches this
manifest-declared workflow. Return findings and unresolved choices to ODK;
do not communicate with the user directly.

## Read-only checks

Do not launch or close a browser, start an MCP server, connect to a debugging
endpoint, invoke browser tools, access browser profile contents, or change
files. Inspect only relevant configuration, tool inventory, and installed
software metadata. Do not copy credentials or configuration secrets into
findings.

- Check `.opendevkit/config.json` at `preferences.browserUse.browser`. An absent
  preference is valid and means automatic selection. Report malformed,
  unsupported, or unavailable explicit preferences; do not silently substitute
  another browser.
- Check the machine default browser and installed supported browsers using
  read-only platform metadata. Chrome is the only supported browser. If no
  preference is set, report the supported installed default, or installed
  Chrome when the default is unsupported or unavailable. Report discovery
  errors rather than assuming a browser is absent. If no supported browser is
  installed, report it as missing.
- Check the available Node.js version and `npx` without installing anything.
  Report Node.js older than 20 as incompatible and missing prerequisites as
  missing.
- On Linux, check whether `getfacl` is available at `/usr/bin/getfacl` or
  `/bin/getfacl`; report it as missing if unavailable. On macOS, check
  `/bin/ls` is available for ACL inspection. Report unsupported platforms and
  ACL protection that cannot be established read-only as unverified. Do not
  create or inspect profile data to perform this check.
- Inspect available Playwright MCP tools and applicable Copilot MCP
  configuration without starting a server. Report missing integrations and
  incompatible or conflicting configuration. Preserve unrelated entries.
  An available tool name alone does not establish its publisher, profile,
  project-window coordination, or lifecycle compatibility. Report any
  requirement that cannot be established read-only as unverified, not ready.

Return each finding with its evidence, status (ready, missing, incompatible,
or unverified), and applicable next step. ODK may offer setup or correction,
but this check authorizes neither installation nor repair. Any proposed
installation, configuration change, or conflicting replacement requires its
own applicable approval under the shared Readiness workflow.
