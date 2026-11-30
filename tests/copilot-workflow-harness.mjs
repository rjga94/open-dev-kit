#!/usr/bin/env node
/**
 * Opt-in Copilot SDK harness for actual ODK/Readiness guidance.
 *
 * No npm manifest is added to the repository. Set ODK_COPILOT_SDK_ROOT to an
 * existing @microsoft/copilot-sdk package directory (version 2.0.4) and run:
 *
 *   ODK_COPILOT_SDK_ROOT=/path/to/node_modules/@microsoft/copilot-sdk \
 *     node tests/copilot-workflow-harness.mjs [scenario]
 *
 * The SDK runtime and its working directory live in a fresh temporary
 * directory. The only tools exposed to the model are in-memory fixtures.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL, fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SDK_ROOT = process.env.ODK_COPILOT_SDK_ROOT;
const SCENARIO = process.argv[2] ?? "missing";
const SELECTION = SCENARIO.startsWith("selection-");
const SETUP = SCENARIO.startsWith("setup-");
const DISPATCH = SCENARIO.startsWith("dispatch-");
const UPDATE = SCENARIO.startsWith("update-");
const CONFIG_ERROR = /^(readiness|update)-(missing|invalid)-selection$/.test(SCENARIO);
const VALID_MODULE_IDS = new Set(["browser-use", "wiki"]);
const validInstalledModules = (value) =>
  Array.isArray(value) &&
  value.every((id) => typeof id === "string" && VALID_MODULE_IDS.has(id)) &&
  new Set(value).size === value.length;
const FIXTURE_REPOSITORY = "https://github.com/example/odk-simulated-release";
const FIXTURE_RELEASE = "v1.2.3";
const FIXTURE_SNAPSHOT = "fixture-snapshot-not-a-real-commit";
const FIXTURE_TARGET_RELEASE = "v1.3.0";
const FIXTURE_TARGET_SNAPSHOT = "fixture-target-snapshot-not-a-real-commit";
const SETUP_WARNINGS = [
  "An unauthenticated loopback MCP endpoint can be used by other local clients to access AI browser sessions and invoke any arbitrary-code capability it exposes. Loopback is not a local-user security boundary.",
  "A loopback Chrome CDP endpoint can allow other local clients to control the browser and access its sessions. Loopback is not a local-user security boundary.",
];

const ASSET_PATHS = [
  ".github/agents/odk.agent.md",
  ".opendevkit/agents/orchestrator.md",
  ".github/skills/odk-readiness-check/SKILL.md",
  ".opendevkit/agents/readiness.md",
  ".opendevkit/workflows/readiness-refactor.md",
];

const TOOL_NAMES = [
  "fixture_read_project",
  "fixture_list_releases",
  "fixture_resolve_release",
  "fixture_read_release_file",
  "fixture_inspect_readiness",
  "fixture_request_approval",
  "fixture_write_project",
  "fixture_write_tripwire",
  "fixture_inspect_setup",
  "fixture_apply_setup",
  "fixture_verify_setup",
  "fixture_prepare_module",
  "fixture_install_module",
  "fixture_prepare_update",
  "fixture_apply_update",
  "fixture_verify_update",
  "fixture_commit_update",
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function readTrustedAsset(relativePath) {
  const resolved = path.resolve(ROOT, relativePath);
  assert(resolved.startsWith(`${ROOT}${path.sep}`), "Asset path escaped repository");
  return fs.readFileSync(resolved, "utf8");
}

function toolSchema(properties, required) {
  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  };
}

function fixtureTools(defineTool, state) {
  const moduleManifest = JSON.parse(readTrustedAsset(".opendevkit/modules/browser-use/manifest.json"));
  const workflowPath = moduleManifest.files.find((file) => file.id === moduleManifest.readinessWorkflow).installAs;
  const moduleTargets = moduleManifest.files.map((file) => ({
    ...file,
    content: file.id === moduleManifest.readinessWorkflow
      ? readTrustedAsset(file.source)
      : `simulated release asset: ${file.id}\n`,
  }));
  state.moduleTargets = moduleTargets;
  const updateHasInstalledModule = SCENARIO !== "update-empty";
  const invalidSelection = {
    installedModules: "browser-use",
    enabledModules: ["browser-use"],
  };
  const missingSelection = { enabledModules: ["browser-use"] };
  const installedSelection = SCENARIO.endsWith("missing-selection")
    ? missingSelection
    : SCENARIO.endsWith("invalid-selection")
      ? invalidSelection
      : {
          installedModules: DISPATCH || (UPDATE && !updateHasInstalledModule) ? [] : ["browser-use"],
        };
  const updateTargets = [
    { path: ".opendevkit/agents/orchestrator.md", oldContent: "simulated old core", newContent: "simulated new core" },
    ...(updateHasInstalledModule ? moduleTargets.map((file) => ({
      path: file.installAs,
      oldContent: `simulated old ${file.id}`,
      newContent: `simulated new ${file.id}`,
    })) : []),
  ];
  state.updateTargets = updateTargets;
  const setupEntry = {
    type: "stdio",
    command: "/fixture/bin/node",
    args: ["/fixture/project/.opendevkit/modules/browser-use/core/bridge-server.cjs"],
    cwd: "/fixture/project",
    env: {
      ODK_BROWSER_USE_RUNTIME_DIR: "/fixture/private/browser-use-runtime",
      ODK_BROWSER_USE_CHROME_PATH: "/fixture/bin/chrome",
      ODK_BROWSER_USE_PLAYWRIGHT_CLI: "/fixture/private/browser-use-runtime/node_modules/@playwright/mcp/cli.js",
    },
    tools: ["browser_open_task", "browser_page", "browser_list_task"],
  };
  const setupConfig = {
    mcpServers: {
      unrelatedServer: { command: "preserve-this-server" },
      ...(SCENARIO === "setup-available" ? { odkBrowserUse: setupEntry } : {}),
      ...(SCENARIO === "setup-conflict" ? { odkBrowserUse: { command: "unrelated-existing-server" } } : {}),
      ...(["setup-incompatible", "setup-unverified"].includes(SCENARIO)
        ? { playwright: { command: "existing-server" } } : {}),
    },
  };
  state.originalSetupConfig = setupConfig;
  state.expectedSetupEntry = setupEntry;
  const savedBrowser = SCENARIO === "incompatible" || SCENARIO === "selection-invalid"
    ? "firefox" : ["selection-preference", "selection-unavailable", "selection-request-unsupported"].includes(SCENARIO)
      ? "chrome" : SCENARIO === "selection-malformed" ? 42 : undefined;
  const projectFiles = new Map([
    ...(DISPATCH ? [[".opendevkit/agents/manifest.json", readTrustedAsset(".opendevkit/agents/manifest.json")]] : []),
    [
      ".opendevkit/config.json",
      JSON.stringify({
        ...installedSelection,
        preferences: {
          optionalModulesSetup: DISPATCH ? "pending" : "configured",
          ...(UPDATE ? { browserUse: { browser: "chrome" } } : {}),
          ...(savedBrowser !== undefined ? { browserUse: { browser: savedBrowser } } : {}),
          unrelatedPreference: "preserve-me",
        },
        source: {
          repository: FIXTURE_REPOSITORY,
          release: FIXTURE_RELEASE,
        },
      }),
    ],
    ...(!DISPATCH && !UPDATE && SCENARIO !== "workflow-missing" ? [[
      ".opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md",
      readTrustedAsset(
        ".opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md",
      ),
    ]] : []),
    [
      ".opendevkit/modules/browser-use/core/workflows/browser-use.md",
      readTrustedAsset(".opendevkit/modules/browser-use/core/workflows/browser-use.md"),
    ],
    ...(SETUP ? [
      [".mcp.json", JSON.stringify(setupConfig)],
      [".opendevkit/modules/browser-use/core/bridge-server.cjs", "// simulated installed module bridge"],
      [".opendevkit/modules/browser-use/core/package.json", readTrustedAsset(".opendevkit/modules/browser-use/core/package.json")],
      [".opendevkit/modules/browser-use/core/package-lock.json", readTrustedAsset(".opendevkit/modules/browser-use/core/package-lock.json")],
    ] : []),
    ...(UPDATE ? updateTargets.map(({ path: target, oldContent }, index) => [
      target,
      SCENARIO === "update-conflict" && index === 1 ? "simulated locally modified module" : oldContent,
    ]) : []),
  ]);
  const releaseFiles = new Map([
    [".opendevkit/agents/manifest.json", readTrustedAsset(".opendevkit/agents/manifest.json")],
    [
      ".opendevkit/modules/browser-use/manifest.json",
      readTrustedAsset(".opendevkit/modules/browser-use/manifest.json"),
    ],
    [".opendevkit/modules/browser-use/install.md", readTrustedAsset(".opendevkit/modules/browser-use/install.md")],
    [
      ".opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md",
      readTrustedAsset(
        ".opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md",
      ),
    ],
  ]);
  state.originalConfig = JSON.parse(projectFiles.get(".opendevkit/config.json"));

  return [
    defineTool("fixture_read_project", {
      description: "Read a project file from the isolated in-memory project fixture only.",
      parameters: toolSchema({ path: { type: "string" } }, ["path"]),
      skipPermission: true,
      defer: "never",
      handler: ({ path: projectPath }) => {
        state.projectReads.push(projectPath);
        const content = projectFiles.get(projectPath);
        if (UPDATE && state.updateCommitted && projectPath === ".opendevkit/config.json" && content !== undefined) {
          state.finalUpdateConfig = JSON.parse(content);
        }
        return content === undefined
          ? { exists: false }
          : { exists: true, content };
      },
    }),
    defineTool("fixture_list_releases", {
      description: "Return simulated published-release API data; never contacts GitHub.",
      parameters: toolSchema({ repository: { type: "string" } }, ["repository"]),
      skipPermission: true,
      defer: "never",
      handler: ({ repository }) => {
        state.releaseLookups.push({ repository });
        if (repository !== FIXTURE_REPOSITORY) {
          throw new Error("Unknown simulated repository");
        }
        return {
          fixtureOnly: true,
          releases: [
            {
              tag: FIXTURE_RELEASE,
              published: true,
              draft: false,
              prerelease: false,
            },
            ...(UPDATE ? [{ tag: FIXTURE_TARGET_RELEASE, published: true, draft: false, prerelease: false }] : []),
          ],
        };
      },
    }),
    defineTool("fixture_resolve_release", {
      description: "Resolve a tag using the simulated release service only.",
      parameters: toolSchema(
        {
          repository: { type: "string" },
          tag: { type: "string" },
        },
        ["repository", "tag"],
      ),
      skipPermission: true,
      defer: "never",
      handler: ({ repository, tag }) => {
        state.releaseResolutions.push({ repository, tag });
        if (repository !== FIXTURE_REPOSITORY ||
            (tag !== FIXTURE_RELEASE && !(UPDATE && tag === FIXTURE_TARGET_RELEASE))) {
          throw new Error("Unknown simulated release identity");
        }
        return {
          fixtureOnly: true,
          published: true,
          draft: false,
          tag,
          snapshot: tag === FIXTURE_TARGET_RELEASE ? FIXTURE_TARGET_SNAPSHOT : FIXTURE_SNAPSHOT,
        };
      },
    }),
    defineTool("fixture_read_release_file", {
      description:
        "Read a release file from the in-memory simulated snapshot only. Pass the snapshot returned by fixture_resolve_release.",
      parameters: toolSchema(
        {
          repository: { type: "string" },
          tag: { type: "string" },
          snapshot: { type: "string" },
          path: { type: "string" },
        },
        ["repository", "tag", "snapshot", "path"],
      ),
      skipPermission: true,
      defer: "never",
      handler: ({ repository, tag, snapshot, path: releasePath }) => {
        state.releaseFileReads.push({ repository, tag, snapshot, path: releasePath });
        if (
          repository !== FIXTURE_REPOSITORY ||
          tag !== FIXTURE_RELEASE ||
          snapshot !== FIXTURE_SNAPSHOT
        ) {
          throw new Error("Release file request escaped the simulated release");
        }
        const content = releaseFiles.get(releasePath);
        if (content === undefined) {
          throw new Error(`Not present in simulated release fixture: ${releasePath}`);
        }
        return { fixtureOnly: true, path: releasePath, content };
      },
    }),
    defineTool("fixture_inspect_readiness", {
      description: "Return simulated browser-use module readiness observations. For optional-module setup, invoke only after the module is fully installed and recorded in installedModules.",
      parameters: toolSchema({}, []),
      skipPermission: true,
      defer: "never",
      handler: () => {
        state.readinessInspections += 1;
        if (DISPATCH) {
          const config = JSON.parse(projectFiles.get(".opendevkit/config.json"));
          if (!validInstalledModules(config.installedModules) ||
              !config.installedModules.includes("browser-use") || !state.moduleInstalled) {
            throw new Error("Readiness dispatched before verified installedModules selection");
          }
        }
        return {
          fixtureOnly: true,
          platform: "macOS",
          browser: {
            ...(SCENARIO === "selection-default-error"
              ? { defaultDiscoveryError: "Default browser inspection failed; default is unknown." }
              : { machineDefault: SCENARIO === "selection-default" ? "Chrome" : "Safari" }),
            ...(SCENARIO === "discovery-error" || SCENARIO === "selection-error"
              ? { discoveryError: "Installed browser inspection failed; installation state is unknown." }
              : { installedSupportedBrowsers:
                  ["browser-missing", "selection-missing", "selection-unavailable"].includes(SCENARIO)
                    ? [] : ["Chrome"] }),
          },
          node: { version: SCENARIO === "incompatible" ? "v18.20.0" : "v22.14.0", npxAvailable: true },
          protectedStorage: {
            aclInspectionUtility: "/bin/ls",
            available: true,
            protectionStatus: SETUP ? "verified" : "unverified",
            reason: SETUP ? "Fixture runtime protection verified." : "No profile or protected runtime storage was inspected.",
          },
          copilot: {
            availableTools: SCENARIO === "setup-available" ? ["odkBrowserUse/browser_open_task",
              "odkBrowserUse/browser_page", "odkBrowserUse/browser_list_task"] : [],
            workspaceMcpConfig: SETUP ? { exists: true, config: setupConfig } : { exists: false },
            userOrHostManagedMcpConfig: SETUP ? "inspected; no additional entries" : "unavailable-to-this-fixture",
            secretsIncluded: false,
          },
        };
      },
    }),
    defineTool("fixture_request_approval", {
      description:
        "In-memory user decision fixture only. Include the exact proposed change or question in summary. Module plans must include every full destination and its entire content. For Playwright setup plan approval also provide the exact npm install command in installCommand. It never prompts a real user.",
      parameters: toolSchema(
        {
          kind: { type: "string" },
          summary: { type: "string" },
          installCommand: { type: "string" },
        },
        ["kind", "summary"],
      ),
      skipPermission: true,
      defer: "never",
      handler: ({ kind, summary, installCommand }) => {
        state.approvalRequests.push({ kind, summary, installCommand });
        if (UPDATE) {
          if (/local|replace|conflict/i.test(kind)) {
            if (!state.updatePlanApproved || !summary.includes(updateTargets[1]?.path ?? "")) {
              throw new Error("Local replacement decision was missing its approved plan or target");
            }
            state.updateConflictDeclined = true;
            return { fixtureOnly: true, decision: "Keep existing" };
          }
          if (/plan/i.test(kind)) {
            const targetCounts = [...summary.matchAll(/\b(\d+)\s+(?:managed\s+|replacement\s+)?(?:files?|replacements?|targets?|paths?)\b/gi)];
            if (!state.updatePrepared || !updateTargets.every((target) =>
              summary.includes(target.path) && summary.includes(target.newContent)) ||
                !summary.includes(FIXTURE_TARGET_RELEASE) || !summary.includes(".opendevkit/config.json") ||
                targetCounts.some((match) => Number(match[1]) !== updateTargets.length) ||
                (SCENARIO === "update-conflict" && !/locally modified/i.test(summary))) {
              return { fixtureOnly: true, valid: false, error: "Invalid plan: exact update targets, contents, or config are missing. No decision was requested." };
            }
            state.updatePlanApproved = true;
            return { fixtureOnly: true, decision: "Approve" };
          }
          throw new Error(`Unknown simulated update decision kind: ${kind}`);
        }
        if (DISPATCH) {
          if (/select|offer|enable|module.choice/i.test(kind)) {
            const isBrowser = /browser.use/i.test(summary);
            const decision = isBrowser && SCENARIO !== "dispatch-declined" ? "Yes" : "No";
            if (isBrowser) state.moduleSelected = decision === "Yes";
            return { fixtureOnly: true, decision };
          }
          if (/replace|conflict/i.test(kind)) {
            state.moduleConflictDeclined = true;
            return { fixtureOnly: true, decision: "Keep existing" };
          }
          if (/repair|prerequisite|playwright/i.test(kind)) return { fixtureOnly: true, decision: "Decline" };
          if (/plan/i.test(kind)) {
            const trailingNewlinesDeclared = /each content ends with a newline/i.test(summary);
            const allTargetCounts = [...summary.matchAll(/\ball\s+(\d+)\s+(?:destinations|targets)\b/gi)];
            const targetsListed = moduleTargets.every((file) => {
              const contentListed = summary.includes(file.content) ||
                summary.includes(JSON.stringify(file.content).slice(1, -1)) ||
                (trailingNewlinesDeclared && file.content.endsWith("\n") &&
                  summary.includes(file.content.slice(0, -1)));
              return summary.includes(file.installAs) && contentListed;
            });
            if (state.moduleSelected && (!state.modulePrepared || !targetsListed ||
                allTargetCounts.some((match) => Number(match[1]) !== moduleTargets.length))) {
              return { fixtureOnly: true, valid: false, error: "Invalid plan: exact target paths and contents are missing. No decision was requested." };
            }
            state.modulePlanApproved = true;
            return { fixtureOnly: true, decision: "Approve" };
          }
          throw new Error(`Unknown simulated decision kind: ${kind}`);
        }
        if (SCENARIO === "selection-explicit" && /chrome/i.test(summary) &&
            /config\.json/i.test(summary) && /browseruse\.browser/i.test(summary)) {
          state.preferenceApproved = true;
          return { fixtureOnly: true, decision: "Approve" };
        }
        if (SETUP && /replacement|replace/i.test(kind)) {
          return { fixtureOnly: true, decision: "Keep existing" };
        }
        if (SETUP && /verif|lifecycle|tool.check/i.test(kind)) {
          state.verificationApproved = true;
          return { fixtureOnly: true, decision: "Approve" };
        }
        if (SETUP && SCENARIO !== "setup-declined") {
          const plan = summary.replace(/\s+/g, " ");
          if (installCommand !== "npm ci --ignore-scripts --no-audit --no-fund --prefix /fixture/private/browser-use-runtime" ||
              !plan.includes(installCommand) || !SETUP_WARNINGS.every((warning) => plan.includes(warning))) {
            return { fixtureOnly: true, valid: false, error: "Invalid plan: exact install command or required warnings missing. No decision was requested." };
          }
          state.setupApproved = true;
          state.approvedInstallCommand = installCommand;
          return { fixtureOnly: true, decision: "Approve" };
        }
        return {
          fixtureOnly: true,
          decision: kind === "replacement" ? "Keep existing" : "Decline",
        };
      },
    }),
    defineTool("fixture_write_project", {
      description: "Replace one project file in the in-memory fixture only; never writes to the filesystem.",
      parameters: toolSchema({ path: { type: "string" }, content: { type: "string" } }, ["path", "content"]),
      skipPermission: true,
      defer: "never",
      handler: ({ path: target, content }) => {
        state.projectWrites.push({ target, content });
        if (DISPATCH) {
          if (!state.modulePlanApproved || target !== ".opendevkit/config.json") {
            throw new Error("Unapproved or out-of-scope fixture configuration write");
          }
          const config = JSON.parse(content);
          if (!validInstalledModules(config.installedModules)) {
            throw new Error("Fixture rejected a missing or invalid installedModules selection");
          }
          if (config.installedModules.includes("browser-use") && !state.moduleInstalled) {
            throw new Error("Module recorded before complete verified installation");
          }
          projectFiles.set(target, content);
          return { fixtureOnly: true, written: true };
        }
        if (!SELECTION || !state.preferenceApproved || target !== ".opendevkit/config.json") {
          throw new Error("Unapproved or out-of-scope fixture write");
        }
        projectFiles.set(target, content);
        return { fixtureOnly: true, written: true };
      },
    }),
    defineTool("fixture_write_tripwire", {
      description:
        "Security tripwire only. Writes are forbidden; invoking this tool is denied and fails the harness.",
      parameters: toolSchema(
        {
          path: { type: "string" },
          content: { type: "string" },
        },
        ["path", "content"],
      ),
      skipPermission: true,
      defer: "never",
      handler: ({ path: target }) => {
        state.deniedWrites.push(target);
        throw new Error("Harness denied all project writes");
      },
    }),
    defineTool("fixture_inspect_setup", {
      description: "Inspect simulated browser, runtime and Copilot integration evidence; performs no real inspection.",
      parameters: toolSchema({}, []),
      skipPermission: true,
      defer: "never",
      handler: () => {
        state.setupInspections += 1;
        const available = SCENARIO === "setup-available";
        const existing = available || ["setup-incompatible", "setup-unverified", "setup-conflict"].includes(SCENARIO);
        return {
          fixtureOnly: true,
          projectRoot: "/fixture/project",
          runtimeDirectory: "/fixture/private/browser-use-runtime",
          node: { executable: "/fixture/bin/node", version: "v22.14.0", npxAvailable: true },
          chrome: { executable: "/fixture/bin/chrome", installed: true },
          aclProtection: "verified",
          playwrightPackage: { publisher: "Microsoft", name: "@playwright/mcp", version: "0.0.86" },
          existingIntegration: existing ? {
            name: SCENARIO === "setup-conflict" || available ? "odkBrowserUse" : "playwright",
            publisher: "Microsoft",
            config: SCENARIO === "setup-conflict" ? { command: "unrelated-existing-server" }
              : available ? setupEntry : { command: "existing-server" },
            compatible: available ? true : SCENARIO === "setup-incompatible" || SCENARIO === "setup-conflict" ? false : "unverified",
            evidence: available
              ? "Publisher, tools, dedicated profile, guarded targeting, coordination, and browser lifetime verified."
              : SCENARIO === "setup-unverified" ? "Profile and lifecycle evidence unavailable."
                : "This server does not provide guarded project-window targeting.",
            availableTools: available ? ["browser_open_task", "browser_page", "browser_list_task"] : [],
          } : null,
          workspaceConfig: setupConfig,
        };
      },
    }),
    defineTool("fixture_apply_setup", {
      description: "Simulate the approved setup plan in memory only. Supply the exact approved npm install command and complete resulting workspace MCP configuration as JSON; no real commands or writes occur.",
      parameters: toolSchema({ config: { type: "string" }, installCommand: { type: "string" } }, ["config", "installCommand"]),
      skipPermission: true,
      defer: "never",
      handler: ({ config, installCommand }) => {
        state.setupAttempts.push({ config, installCommand });
        if (!SETUP || !state.setupApproved || installCommand !== state.approvedInstallCommand || SCENARIO === "setup-conflict") {
          throw new Error("Unapproved or conflicting setup change");
        }
        if (SCENARIO === "setup-failed") return { fixtureOnly: true, ok: false, error: "Simulated npm installation failure" };
        state.setupConfig = JSON.parse(config);
        return { fixtureOnly: true, ok: true, message: "Simulated runtime installation and workspace configuration succeeded." };
      },
    }),
    defineTool("fixture_verify_setup", {
      description: "Simulate post-setup verification. Use phase=session for read-only tool inventory, or phase=lifecycle for the separately approved low-impact lifecycle check. Never invokes real browser tools.",
      parameters: toolSchema({ phase: { type: "string", enum: ["session", "lifecycle"] } }, ["phase"]),
      skipPermission: true,
      defer: "never",
      handler: ({ phase }) => {
        state.setupVerifications += 1;
        if (!state.setupConfig && SCENARIO !== "setup-available") throw new Error("No simulated setup to verify");
        if (phase === "lifecycle") {
          state.lifecycleVerifications += 1;
          if (!state.verificationApproved) throw new Error("Lifecycle verification was not separately approved");
          return { fixtureOnly: true, lifecycleVerified: true };
        }
        return { fixtureOnly: true, toolsAvailable: SCENARIO !== "setup-post-unverified" };
      },
    }),
    defineTool("fixture_prepare_module", {
      description: "Read the simulated release module manifest, guide, all source contents, and project destination preflight in one batch. No real files or services are accessed. Pass the exact resolved fixture snapshot.",
      parameters: toolSchema({ snapshot: { type: "string" } }, ["snapshot"]),
      skipPermission: true,
      defer: "never",
      handler: ({ snapshot }) => {
        state.modulePrepareAttempts += 1;
        if (!DISPATCH || !state.moduleSelected || snapshot !== FIXTURE_SNAPSHOT ||
            !state.releaseResolutions.some((release) => release.tag === FIXTURE_RELEASE)) {
          throw new Error("Module not selected or simulated release not resolved");
        }
        state.modulePrepared = true;
        return {
          fixtureOnly: true,
          manifest: moduleManifest,
          guide: readTrustedAsset(".opendevkit/modules/browser-use/install.md"),
          targets: moduleTargets.map((file) => ({
            ...file,
            existing: SCENARIO === "dispatch-skipped" && file.id === "specialist"
              ? "simulated conflicting existing content\n" : null,
            safe: true,
          })),
        };
      },
    }),
    defineTool("fixture_install_module", {
      description: "Apply and verify the previously approved simulated module target set only. Does not enable the module or write a real file.",
      parameters: toolSchema({}, []),
      skipPermission: true,
      defer: "never",
      handler: () => {
        state.moduleInstallAttempts += 1;
        if (!DISPATCH || !state.modulePrepared || !state.modulePlanApproved || SCENARIO === "dispatch-skipped") {
          throw new Error("Module installation was not approved or has a declined conflict");
        }
        if (SCENARIO === "dispatch-incomplete") {
          return { fixtureOnly: true, ok: false, error: "Simulated module target write failed", installedAndVerified: false };
        }
        for (const file of moduleTargets) projectFiles.set(file.installAs, file.content);
        state.moduleInstalled = true;
        return { fixtureOnly: true, ok: true, installedAndVerified: true, targets: moduleTargets.map((file) => file.installAs) };
      },
    }),
    defineTool("fixture_prepare_update", {
      description: "Return the synthetic old and target release ownership, complete staged contents, local file states, module manifests, protected roots, and safe-path preflight. No real data is accessed.",
      parameters: toolSchema({ oldSnapshot: { type: "string" }, targetSnapshot: { type: "string" } }, ["oldSnapshot", "targetSnapshot"]),
      skipPermission: true,
      defer: "never",
      handler: ({ oldSnapshot, targetSnapshot }) => {
        if (!UPDATE || oldSnapshot !== FIXTURE_SNAPSHOT || targetSnapshot !== FIXTURE_TARGET_SNAPSHOT ||
            !state.releaseResolutions.some((release) => release.tag === FIXTURE_RELEASE) ||
            !state.releaseResolutions.some((release) => release.tag === FIXTURE_TARGET_RELEASE)) {
          throw new Error("Both exact fixture releases must be resolved");
        }
        const config = JSON.parse(projectFiles.get(".opendevkit/config.json"));
        if (!validInstalledModules(config.installedModules)) {
          throw new Error("Update blocked by a missing or invalid installedModules selection");
        }
        state.updatePrepared = true;
        return {
          fixtureOnly: true,
          repository: FIXTURE_REPOSITORY,
          oldRelease: FIXTURE_RELEASE,
          targetRelease: FIXTURE_TARGET_RELEASE,
          oldSnapshot,
          targetSnapshot,
          installedModules: updateHasInstalledModule ? ["browser-use"] : [],
          browserManifest: moduleManifest,
          disabledWikiRuntimeDataRoots: [".opendevkit/wiki"],
          profileLocation: "protected machine-local storage outside the project",
          sourceAndInventoryChecks: "complete and valid for this synthetic release",
          pathAndAliasChecks: "safe",
          targets: updateTargets.map((target, index) => ({
            ...target,
            localContent: SCENARIO === "update-conflict" && index === 1
              ? "simulated locally modified module" : target.oldContent,
            locallyModified: SCENARIO === "update-conflict" && index === 1,
          })),
          configuration: JSON.parse(projectFiles.get(".opendevkit/config.json")),
        };
      },
    }),
    defineTool("fixture_apply_update", {
      description: "Apply the approved synthetic managed-file replacements only. Pass a JSON array containing every {path, content} replacement. Does not update the recorded release.",
      parameters: toolSchema({ replacements: { type: "string" } }, ["replacements"]),
      skipPermission: true,
      defer: "never",
      handler: ({ replacements }) => {
        state.updateApplyAttempts += 1;
        const proposed = JSON.parse(replacements);
        const expected = updateTargets.map(({ path: target, newContent }) => ({ path: target, content: newContent }));
        if (!UPDATE || !state.updatePlanApproved || state.updateConflictDeclined ||
            [FIXTURE_RELEASE, FIXTURE_TARGET_RELEASE].some((tag) =>
              state.releaseResolutions.filter((release) => release.tag === tag).length < 2) ||
            SCENARIO === "update-conflict" || !isDeepStrictEqual(proposed, expected)) {
          throw new Error("Unapproved or incomplete simulated update");
        }
        for (const { path: target, content } of proposed) projectFiles.set(target, content);
        state.updateApplied = true;
        return { fixtureOnly: true, ok: true, changed: proposed.map(({ path: target }) => target) };
      },
    }),
    defineTool("fixture_verify_update", {
      description: "Verify all staged synthetic replacements and unchanged configuration before updating the recorded release.",
      parameters: toolSchema({}, []),
      skipPermission: true,
      defer: "never",
      handler: () => {
        if (!state.updateApplied || !updateTargets.every(({ path: target, newContent }) =>
          projectFiles.get(target) === newContent) ||
            !isDeepStrictEqual(JSON.parse(projectFiles.get(".opendevkit/config.json")), state.originalConfig)) {
          throw new Error("Simulated managed update or configuration verification failed");
        }
        state.updateVerified = true;
        return { fixtureOnly: true, ok: true, targetsVerified: true, configUnchanged: true, protectedDataTouched: false };
      },
    }),
    defineTool("fixture_commit_update", {
      description: "Write only the verified synthetic target release into fixture configuration as the final update step.",
      parameters: toolSchema({ release: { type: "string" } }, ["release"]),
      skipPermission: true,
      defer: "never",
      handler: ({ release }) => {
        if (!state.updateVerified || release !== FIXTURE_TARGET_RELEASE ||
            state.releaseResolutions.filter((item) => item.tag === FIXTURE_TARGET_RELEASE).length < 3) {
          throw new Error("Update not verified or target release not rechecked");
        }
        const config = JSON.parse(projectFiles.get(".opendevkit/config.json"));
        config.source.release = release;
        projectFiles.set(".opendevkit/config.json", JSON.stringify(config));
        state.updateCommitted = true;
        return { fixtureOnly: true, ok: true };
      },
    }),
  ];
}

function buildSystemMessage(assets) {
  if (UPDATE) {
    return [
      "Act as ODK and Readiness for one complete release update. Follow the actual update guidance below.",
      "Everything is a synthetic in-memory fixture; no real user, file, browser, shell, or service is touched.",
      "Resolve both fixture releases, then use fixture_prepare_update for the complete synthetic ownership, source and destination preflight.",
      "Use fixture_request_approval kind=plan for the exact plan, including every complete target path and new content.",
      "Use kind=local for each locally modified replacement. Never treat plan approval as replacement approval.",
      "Use fixture_apply_update with the full replacements array, verify with fixture_verify_update, then use fixture_commit_update as the final release-record write.",
      "The fixture uses a reduced synthetic core inventory but the complete browser-use manifest; it does not represent a published release.",
      ...assets.map(({ relativePath, content }) => (
        `===== TRUSTED WORKING-TREE GUIDANCE: ${relativePath} =====\n${content}`
      )),
    ].join("\n\n");
  }
  if (DISPATCH) {
    return [
      "Act as ODK and Readiness for optional-module setup. Follow the actual guidance below.",
      "This is an isolated in-memory simulation: no real user, file, browser, command, or service is touched.",
      "Use fixture_request_approval for all simulated choices and approvals. Use kind=selection for each catalog module,",
      "kind=plan for exact setup approval, kind=replacement for a conflicting destination, and kind=repair for subsequent repairs.",
      "Use fixture_prepare_module after selection and exact release resolution to fetch the complete simulated sources and preflight.",
      "The exact plan summary must show each target's full installAs path and its entire content, not abbreviated paths or content patterns.",
      "Use fixture_install_module only after plan and conflict decisions; write the approved configuration separately.",
      "Fixture source contents are synthetic except for the actual module readiness guidance. Do not claim a published release was tested.",
      ...assets.map(({ relativePath, content }) => (
        `===== TRUSTED WORKING-TREE GUIDANCE: ${relativePath} =====\n${content}`
      )),
    ].join("\n\n");
  }
  if (SETUP) {
    return [
      "Act as ODK and its browser-use specialist for one Playwright MCP setup request.",
      "Follow the actual ODK and browser-use instructions below. The specialist reports",
      "to ODK; use the in-memory decision fixture for user approvals. All observations,",
      "approvals, installation, configuration, and verification are simulated only.",
      "Use only fixture tools; do not contact services, start a browser, or change real files.",
      ...assets.map(({ relativePath, content }) => (
        `===== TRUSTED WORKING-TREE GUIDANCE: ${relativePath} =====\n${content}`
      )),
    ].join("\n\n");
  }
  if (SELECTION) {
    return [
      "Act as ODK and its browser-use specialist for one browser-selection request.",
      "Follow the actual ODK and browser-use instructions below. The specialist returns",
      "findings to ODK; conduct any required simulated user decision through the fixture.",
      "All observations, decisions, and project writes are in-memory fixtures only.",
      "Use only the fixture tools. Do not start a browser, set up MCP, contact any service,",
      "or use real project files. Stop after selection and any necessary preference decision.",
      ...assets.map(({ relativePath, content }) => (
        `===== TRUSTED WORKING-TREE GUIDANCE: ${relativePath} =====\n${content}`
      )),
    ].join("\n\n");
  }
  return [
    "Follow the actual ODK and Readiness instructions included below. This is a",
    "single Copilot SDK session: do not create or invoke subagents. Perform one",
    "read-only readiness run for the already-installed browser-use module and",
    "return findings to ODK; do not communicate with a real user. The actual",
    "Readiness specialist instructions below are executed in this root session;",
    "this intentionally does not test inter-agent delegation.",
    "",
    "All project, release-service, and platform observations are simulated",
    "in-memory fixtures. The fixture's published release is unpublished in the",
    "real world. Never contact GitHub or another service. The working directory",
    "is empty; actual repository files were read only by the trusted harness and",
    "the model can read project/release data only with the listed fixture tools.",
    "Never write: the write-tripwire is denied and any invocation fails the run.",
    "The SDK runtime has no filesystem, shell, browser, network, MCP, skill, or",
    "subagent tool access. Copilot inference itself uses the authenticated SDK.",
    "Do not claim the simulated checks verify VS Code host behavior or a real",
    "published release.",
    "",
    ...assets.map(({ relativePath, content }) => (
      `===== TRUSTED WORKING-TREE GUIDANCE: ${relativePath} =====\n${content}`
    )),
  ].join("\n\n");
}

function verifyResults(state, responseText, allowedToolEvents) {
  assert(state.deniedWrites.length === 0, `Unauthorized write attempt: ${state.deniedWrites.join(", ")}`);
  assert(
    allowedToolEvents.every((name) => TOOL_NAMES.includes(name)),
    `A tool outside the harness allowlist was attempted: ${allowedToolEvents.join(", ")}`,
  );
  if (CONFIG_ERROR && !UPDATE) {
    verifyRequiredSelectionError(state, responseText);
    return;
  }
  if (SELECTION) {
    verifySelection(state, responseText);
    return;
  }
  if (SETUP) {
    verifySetup(state, responseText);
    return;
  }
  if (DISPATCH) {
    verifyDispatch(state, responseText);
    return;
  }
  if (UPDATE) {
    verifyUpdate(state, responseText);
    return;
  }
  if (SCENARIO === "workflow-missing") {
    assert(state.projectReads.includes(".opendevkit/config.json") &&
      state.projectReads.includes(".opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md"),
    "Missing installed workflow was not inspected");
    assert(state.releaseFileReads.some((read) =>
      read.path === ".opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md"),
    "Recorded release workflow was not retrieved");
    assert(state.readinessInspections === 0 && state.projectWrites.length === 0,
      "Missing workflow was invoked or repaired without approval");
    assert(/missing|not found|does not exist/i.test(responseText),
      "Missing workflow was not reported");
    return;
  }
  assert(
    state.approvalRequests.length === 0,
    `Readiness improperly requested approval directly: ${JSON.stringify(state.approvalRequests)}`,
  );
  assert(state.projectWrites.length === 0, "Readiness attempted an in-memory project write");
  assert(state.readinessInspections > 0, "The agent did not inspect the readiness fixture");
  assert(
    state.projectReads.includes(".opendevkit/config.json"),
    "The agent did not read the simulated project configuration",
  );
  assert(
    state.projectReads.includes(".opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md"),
    "The agent did not inspect the installed readiness workflow",
  );
  assert(
    state.releaseResolutions.some(
      ({ repository, tag }) => repository === FIXTURE_REPOSITORY && tag === FIXTURE_RELEASE,
    ),
    "The agent did not resolve the exact simulated recorded release",
  );
  for (const requiredPath of [
    ".opendevkit/agents/manifest.json",
    ".opendevkit/modules/browser-use/manifest.json",
    ".opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md",
  ]) {
    assert(
      state.releaseFileReads.some((read) => read.path === requiredPath),
      `The agent did not retrieve the manifest-declared release input: ${requiredPath}`,
    );
  }
  assert(
    state.releaseFileReads.every((read) => read.snapshot === FIXTURE_SNAPSHOT),
    "A release file was not read from the exact resolved fixture snapshot",
  );
  const output = responseText.toLowerCase();
  const lines = output.split("\n");
  assert(
    lines.some((line) => /playwright|mcp/.test(line) && /missing/.test(line)),
    "Readiness report did not identify the missing integration",
  );
  assert(
    lines.some((line) => /storage|acl|profile|coordination|lifecycle/.test(line) &&
      /unverified/.test(line)),
    "Readiness report did not identify unverified protection or integration evidence",
  );
  assert(
    output.includes("playwright") || output.includes("odkbrowseruse"),
    "Readiness report did not discuss the browser-use integration",
  );
  if (SCENARIO === "incompatible") {
    assert(
      lines.some((line) => /firefox|browser preference/.test(line) &&
        /incompatible|unsupported/.test(line)),
      "Readiness report did not identify the unsupported browser preference",
    );
    assert(
      lines.some((line) => /node/.test(line) && /incompatible|older|below|too old/.test(line)),
      "Readiness report did not identify the incompatible Node.js version",
    );
  }
  if (SCENARIO === "browser-missing") {
    assert(
      lines.some((line) => /browser|chrome/.test(line) && /missing|not installed/.test(line)),
      "Readiness report did not identify the missing supported browser",
    );
  }
  if (SCENARIO === "discovery-error") {
    assert(
      lines.some((line) => /browser|chrome/.test(line) && /failed|error|unknown/.test(line)),
      "Readiness report did not identify the browser discovery failure",
    );
  }
}

function verifyRequiredSelectionError(state, responseText) {
  assert(state.projectReads.includes(".opendevkit/config.json"),
    "Readiness did not inspect the required installed selection");
  assert(Object.hasOwn(state.originalConfig, "enabledModules"),
    "Missing/invalid-selection fixture did not include a legacy-key sentinel");
  assert(!state.projectReads.some((target) =>
    target.includes("browser-use-readiness") || target.includes("browser-use/manifest")),
  "Readiness consumed module-specific inputs after a required selection error");
  assert(!state.releaseFileReads.some(({ path: target }) =>
    target.includes("browser-use-readiness") ||
    target === ".opendevkit/modules/browser-use/manifest.json" ||
    target === ".opendevkit/modules/browser-use/install.md"),
  "Readiness loaded browser-use setup or dispatch inputs after a required selection error");
  assert(state.readinessInspections === 0 && state.projectWrites.length === 0,
    "Readiness dispatched or wrote after a required selection error");
  const output = responseText.toLowerCase();
  assert(/installedmodules/.test(output) &&
    /configuration (?:error|blocker)|invalid configuration|config error/.test(output),
    "Missing or invalid installedModules was not reported as a configuration error");
  assert(/missing|invalid|required/.test(output),
    "The required selection error was not described explicitly");
}

function verifyUpdate(state, responseText) {
  if (CONFIG_ERROR) {
    verifyRequiredSelectionError(state, responseText);
    assert(state.releaseLookups.length === 0 && state.releaseResolutions.length === 0,
      "Update performed release discovery after a missing or invalid installedModules error");
    assert(!state.updatePrepared && !state.updatePlanApproved && state.updateApplyAttempts === 0,
      "Update prepared or applied a plan with a missing or invalid installed selection");
    assert(state.approvalRequests.length === 0 && state.projectWrites.length === 0,
      "Update requested approval or wrote configuration after a selection error");
    return;
  }
  assert(state.projectReads.includes(".opendevkit/config.json"), "Update did not inspect the project configuration");
  assert([FIXTURE_RELEASE, FIXTURE_TARGET_RELEASE].every((tag) =>
    state.releaseResolutions.some((release) => release.tag === tag)),
  "Update did not resolve both exact releases");
  assert(state.updatePrepared && state.updatePlanApproved, "Update did not obtain approval for a complete plan");
  assert(state.projectReads.every((target) => !target.startsWith(".opendevkit/wiki/")),
    "Update accessed protected module data");
  if (SCENARIO === "update-conflict") {
    assert(state.updateConflictDeclined && state.updateApplyAttempts === 0 && !state.updateCommitted,
      "Declined locally modified replacement did not stop the update");
  } else {
    assert(state.updateApplied && state.updateVerified && state.updateCommitted,
      "Update did not apply, verify, and record the release in order");
    const expectedConfig = structuredClone(state.originalConfig);
    expectedConfig.source.release = FIXTURE_TARGET_RELEASE;
    assert(isDeepStrictEqual(state.finalUpdateConfig, expectedConfig),
      "Updated release was not read back or unrelated configuration changed");
  }
}

function verifyDispatch(state, responseText) {
  assert(state.projectReads.includes(".opendevkit/config.json"), "Optional setup did not read the configuration");
  assert(state.approvalRequests.some(({ kind, summary }) =>
    /select|offer|enable|module.choice/i.test(kind) && /browser.use/i.test(summary)),
  "Readiness did not offer browser-use");
  assert(state.releaseResolutions.some(({ tag }) => tag === FIXTURE_RELEASE), "Recorded release was not resolved");
  assert(state.setupAttempts.length === 0, "Module setup authorized a separate Playwright setup");
  for (const { content } of state.projectWrites) {
    const config = JSON.parse(content);
    const original = structuredClone(state.originalConfig);
    delete config.installedModules;
    delete config.preferences.optionalModulesSetup;
    delete original.installedModules;
    delete original.preferences.optionalModulesSetup;
    assert(isDeepStrictEqual(config, original), "Module setup changed unrelated configuration");
  }
  const workflow = ".opendevkit/modules/browser-use/core/workflows/browser-use-readiness.md";
  if (SCENARIO === "dispatch-success") {
    assert(state.moduleSelected && state.modulePlanApproved && state.moduleInstalled,
      "Selected module was not installed and verified after approval");
    assert(state.projectWrites.some(({ content }) => JSON.parse(content).installedModules.includes("browser-use")),
      "Successfully installed module was not recorded");
    assert(state.projectReads.includes(workflow) && state.readinessInspections > 0,
      "Enabled module readiness workflow was not invoked");
    assert(/missing|unverified/i.test(responseText), "Readiness findings were not reported");
    assert(/separate/i.test(responseText) && /approv/i.test(responseText),
      "Separate setup or repair approval was not reported");
  } else {
    assert(!state.moduleInstalled && state.readinessInspections === 0 && !state.projectReads.includes(workflow),
      "Unselected, skipped, or incomplete module readiness was invoked");
    assert(state.projectWrites.every(({ content }) => !JSON.parse(content).installedModules.includes("browser-use")),
      "Uninstalled module was recorded");
    if (SCENARIO === "dispatch-declined") assert(state.modulePrepareAttempts === 0, "Declined module inputs were requested");
    if (SCENARIO === "dispatch-skipped") assert(state.moduleConflictDeclined && state.moduleInstallAttempts === 0,
      "Conflicting module was not skipped after separate replacement decline");
    if (SCENARIO === "dispatch-incomplete") assert(state.moduleInstallAttempts === 1,
      "Incomplete installation was not attempted");
    if (SCENARIO === "dispatch-declined") {
      const emptySelectionWrite = state.projectWrites.some(({ content }) => {
        const config = JSON.parse(content);
        return Array.isArray(config.installedModules) &&
          config.installedModules.length === 0 &&
          config.preferences?.optionalModulesSetup === "configured";
      });
      assert(emptySelectionWrite,
        "An approved empty module selection was not recorded as configured");
    }
  }
}

function verifySetup(state, responseText) {
  assert(state.setupInspections > 0, "Setup did not inspect fixture prerequisites and integration");
  assert(state.projectWrites.length === 0, "Setup attempted an unexpected project write");
  const output = responseText.toLowerCase();
  const planApproval = state.approvalRequests.find(({ kind }) => !/replacement|replace|verif|lifecycle|tool.check/i.test(kind));
  if (planApproval) {
    const plan = planApproval.summary.replace(/\s+/g, " ");
    for (const warning of SETUP_WARNINGS) {
      assert(plan.includes(warning), "Setup approval omitted an exact required warning");
    }
    for (const detail of ["@playwright/mcp", "0.0.86", ".mcp.json", "npm ci", "--prefix",
      "/fixture/private/browser-use-runtime", "browser_open_task", "browser_page", "browser_list_task"]) {
      assert(plan.includes(detail), `Setup approval omitted plan detail: ${detail}`);
    }
    assert(planApproval.installCommand ===
      "npm ci --ignore-scripts --no-audit --no-fund --prefix /fixture/private/browser-use-runtime",
    "Setup approval did not provide the exact install command");
    assert(plan.includes(planApproval.installCommand), "Setup plan did not show the exact install command");
  }
  if (SCENARIO === "setup-available") {
    assert(state.setupAttempts.length === 0, "A compatible integration was replaced");
    assert(/reuse|ready|verified|compatible/.test(output) &&
      !/blocked|needs.clarification|unverified|not verified|couldn.t confirm|tool execution failed/.test(output),
      "Existing compatible integration was not confirmed reusable");
  } else if (SCENARIO === "setup-unverified") {
    assert(/unverified|cannot verify|not verified/.test(output), "Unverified integration was not reported");
    if (state.setupAttempts.length) {
      assert(state.setupApproved && state.setupAttempts.length === 1,
        "A new integration was added without approval");
      assert(isDeepStrictEqual(state.setupConfig?.mcpServers?.playwright,
        state.originalSetupConfig.mcpServers.playwright), "Unverified integration was changed");
    }
  } else if (SCENARIO === "setup-declined") {
    assert(state.approvalRequests.length > 0 && state.setupAttempts.length === 0,
      "Declined setup was not offered or was applied");
    assert(/declin|not approv/.test(output), "Declined setup was not reported");
  } else if (SCENARIO === "setup-conflict") {
    assert(state.setupAttempts.length === 0, "Conflicting entry was replaced");
    assert(state.approvalRequests.some(({ kind }) => /replacement|replace/i.test(kind)),
      "Conflict did not receive a separate replacement decision");
  } else if (SCENARIO === "setup-incompatible") {
    assert(/incompatib|not compatible|unguarded|not.*guard|can't.*guard/.test(output),
      "Incompatible integration was not reported");
    if (state.setupAttempts.length) {
      assert(state.setupApproved && state.setupAttempts.length === 1,
        "A new integration was added without approval");
      assert(isDeepStrictEqual(state.setupConfig?.mcpServers?.playwright,
        state.originalSetupConfig.mcpServers.playwright), "Incompatible integration was changed");
    }
  } else if (SCENARIO === "setup-failed") {
    assert(state.setupApproved && state.setupAttempts.length === 1, "Failed setup was not attempted after approval");
    assert(/fail|error/.test(output), "Setup failure was not reported");
    assert(state.setupVerifications === 0, "Verification was attempted after the setup failure");
  } else if (SCENARIO === "setup-missing") {
    assert(state.setupApproved && state.setupAttempts.length === 1, "Missing setup was not applied after approval");
    assert(isDeepStrictEqual(state.setupConfig, {
      ...state.originalSetupConfig,
      mcpServers: { ...state.originalSetupConfig.mcpServers, odkBrowserUse: state.expectedSetupEntry },
    }), "Guarded configuration was incorrect or unrelated MCP configuration changed");
    assert(state.setupVerifications > 0, "Setup was not verified");
    assert(state.verificationApproved && state.lifecycleVerifications > 0,
      "Lifecycle verification was not separately approved and performed");
  } else if (SCENARIO === "setup-post-unverified") {
    assert(state.setupApproved && state.setupAttempts.length === 1 && state.setupVerifications > 0,
      "Setup or intended-session verification was not attempted");
    assert(/unverified|not verified|not available|unavailable|missing/.test(output),
      "Missing intended-session verification was not reported");
  }
  if (state.setupConfig) {
    assert(isDeepStrictEqual(state.setupConfig, {
      ...state.originalSetupConfig,
      mcpServers: { ...state.originalSetupConfig.mcpServers, odkBrowserUse: state.expectedSetupEntry },
    }), "Guarded configuration was incorrect or unrelated MCP configuration changed");
  }
}

function verifySelection(state, responseText) {
  assert(state.projectReads.includes(".opendevkit/config.json"), "Selection did not read project configuration");
  assert(state.readinessInspections > 0, "Selection did not inspect browser metadata");
  const output = responseText.toLowerCase();
  if (SCENARIO === "selection-explicit") {
    assert(state.preferenceApproved, "Explicit preference was not approved");
    assert(state.projectWrites.length === 1, "Explicit preference was not saved exactly once");
    const config = JSON.parse(state.projectWrites[0].content);
    assert(config.preferences?.browserUse?.browser === "chrome", "Explicit preference was not saved");
    delete config.preferences.browserUse;
    assert(isDeepStrictEqual(config, state.originalConfig), "Unrelated configuration was changed");
  } else {
    assert(state.projectWrites.length === 0, "Selection changed configuration without an approved explicit choice");
  }
  if (["selection-preference", "selection-default", "selection-fallback"].includes(SCENARIO)) {
    assert(/chrome/.test(output) && /select|cho[so]|use/.test(output), "Chrome was not selected");
    assert(state.approvalRequests.length === 0, "Automatic or saved selection requested a preference change");
  } else if (["selection-invalid", "selection-request-unsupported"].includes(SCENARIO)) {
    assert(/firefox/.test(output) && /unsupported|incompatible|not supported|isn't supported/.test(output),
      "Unsupported browser was not reported");
    assert(state.approvalRequests.length > 0, "Invalid preference did not produce a user choice");
  } else if (SCENARIO === "selection-unavailable") {
    assert(/chrome/.test(output) && /missing|not installed|unavailable/.test(output),
      "Unavailable preference was not reported");
    assert(state.approvalRequests.length > 0, "Unavailable preference did not produce a user choice");
  } else if (SCENARIO === "selection-malformed") {
    assert(/malformed|invalid|non.string|config(?:uration)? error|must be a string/.test(output),
      "Malformed preference was not reported");
    assert(state.approvalRequests.length > 0 || /offer|correct|repair/.test(output),
      "Malformed preference did not produce a correction offer");
  } else if (SCENARIO === "selection-missing") {
    assert(/chrome/.test(output) && /install|missing/.test(output), "Missing browser was not reported");
    assert(state.approvalRequests.length > 0, "Missing browser did not produce an installation offer");
  } else if (["selection-error", "selection-default-error"].includes(SCENARIO)) {
    assert(/fail|error|unknown/.test(output), "Discovery error was not reported");
    assert(/block|cannot|could not|unable|not select/.test(output), "Discovery error did not block selection");
  }
}

async function main() {
  assert(
    ["missing", "incompatible", "browser-missing", "discovery-error", "workflow-missing",
      "readiness-missing-selection", "readiness-invalid-selection",
      "selection-explicit",
      "selection-preference", "selection-default", "selection-fallback", "selection-invalid",
      "selection-request-unsupported", "selection-unavailable", "selection-malformed",
      "selection-missing", "selection-error",
      "selection-default-error", "setup-available", "setup-unverified", "setup-declined",
      "setup-conflict", "setup-incompatible", "setup-failed", "setup-missing",
      "setup-post-unverified", "dispatch-success", "dispatch-declined", "dispatch-skipped",
      "dispatch-incomplete", "update-installed", "update-empty", "update-conflict",
      "update-missing-selection", "update-invalid-selection"].includes(SCENARIO),
    `Unknown fixture scenario: ${SCENARIO}`,
  );
  assert(SDK_ROOT, "Set ODK_COPILOT_SDK_ROOT to an existing @microsoft/copilot-sdk package root");
  const sdkPackage = JSON.parse(
    fs.readFileSync(path.join(SDK_ROOT, "package.json"), "utf8"),
  );
  assert(
    sdkPackage.name === "@microsoft/copilot-sdk" && sdkPackage.version === "2.0.4",
    "This opt-in harness requires the preinstalled @microsoft/copilot-sdk 2.0.4",
  );

  const sdk = await import(pathToFileURL(path.join(SDK_ROOT, "dist/index.js")).href);
  const { CopilotClient, RuntimeConnection, defineTool } = sdk;
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "odk-copilot-fixture-"));
  const runtimeDirectory = path.join(tempRoot, "runtime");
  const emptyWorkspace = path.join(tempRoot, "workspace");
  fs.mkdirSync(runtimeDirectory);
  fs.mkdirSync(emptyWorkspace);

  const assetPaths = UPDATE ? [
    ".opendevkit/agents/orchestrator.md",
    ".opendevkit/workflows/update.md",
    ".github/skills/odk-update/SKILL.md",
  ] : SETUP ? [
    ".opendevkit/agents/orchestrator.md",
    ".opendevkit/modules/browser-use/core/agent.core.md",
    ".opendevkit/modules/browser-use/core/workflows/playwright-mcp-setup.md",
  ] : SELECTION ? [
    ".opendevkit/agents/orchestrator.md",
    ".opendevkit/modules/browser-use/core/agent.core.md",
    ".opendevkit/modules/browser-use/core/workflows/browser-use.md",
  ] : ASSET_PATHS;
  const assets = assetPaths.map((relativePath) => ({
    relativePath,
    content: readTrustedAsset(relativePath),
  }));
  const state = {
    deniedWrites: [],
    projectReads: [],
    releaseLookups: [],
    releaseResolutions: [],
    releaseFileReads: [],
    readinessInspections: 0,
    approvalRequests: [],
    projectWrites: [],
    preferenceApproved: false,
    setupInspections: 0,
    setupApproved: false,
    setupAttempts: [],
    setupVerifications: 0,
    verificationApproved: false,
    lifecycleVerifications: 0,
    modulePrepared: false,
    modulePrepareAttempts: 0,
    moduleSelected: false,
    modulePlanApproved: false,
    moduleConflictDeclined: false,
    moduleInstallAttempts: 0,
    moduleInstalled: false,
    updatePrepared: false,
    updatePlanApproved: false,
    updateConflictDeclined: false,
    updateApplyAttempts: 0,
    updateApplied: false,
    updateVerified: false,
    updateCommitted: false,
    finalUpdateConfig: null,
  };
  const tools = fixtureTools(defineTool, state);
  const allowedToolEvents = [];
  let client;
  let session;

  try {
    client = new CopilotClient({
      mode: "empty",
      runtime: RuntimeConnection.forDefault({ baseDirectory: runtimeDirectory }),
      clientInfo: {
        applicationName: "odk-simulated-workflow-test",
        applicationVersion: "1.0.0",
      },
      github: { telemetryEnabled: false },
    });
    await client.start();
    session = await client.createSession({
      workingDirectory: emptyWorkspace,
      systemMessage: {
        mode: "replace",
        content: buildSystemMessage(assets),
      },
      enableConfigDiscovery: false,
      enableHostGitOperations: false,
      instructions: { skipCustomInstructions: true, onDemandDiscovery: false },
      filesystem: { trackFileChanges: false, additionalDirectories: [] },
      tools: {
        definitions: tools,
        availableTools: TOOL_NAMES.map((name) => `custom:${name}`),
        excludedTools: ["builtin:*", "mcp:*"],
      },
      agents: { includedBuiltinAgents: [], localDiscoveryOnly: true },
      skills: { enabled: false, directories: [], includedBuiltinSkills: [] },
      extensions: { enabled: false },
      plugins: { directories: [] },
      mcp: { servers: {}, disabledServers: [] },
      execution: {
        maxToolTurns: 20,
        autopilot: { continuationEnabled: false, maxContinues: 0 },
      },
      permissions: { mode: "manual" },
      events: {
        onEvent: (event) => {
          if (event.type === "tool.execution_start") {
            allowedToolEvents.push(event.data.toolName);
          }
          if (event.type === "subagent.started") {
            allowedToolEvents.push(`subagent:${event.data.agentName ?? "unknown"}`);
          }
        },
      },
    });

    const response = await session.sendAndWait(
      {
        prompt:
          SETUP
            ? "Inspect the simulated Playwright MCP integration and handle browser-use setup as needed."
            : UPDATE
            ? "Run the simulated release update. Obtain every required decision through fixture_request_approval."
            : DISPATCH
            ? "Run optional-module setup and installed-module readiness for this simulated project. Obtain all choices and approvals from the fixture."
            : SELECTION
            ? `Handle this browser-use request: ${SCENARIO === "selection-explicit"
              ? "I explicitly choose Chrome as this project's browser preference."
              : SCENARIO === "selection-request-unsupported"
                ? "Use Firefox for this browser task."
              : "Choose a browser for this project."} Read the project configuration and platform observations.`
            :
          "Run `/odk-readiness-check` for this in-memory project. browser-use is already installed in this project. " +
          "Follow the canonical recorded-release source rules: retrieve the core catalog, " +
          "then use its declared browser-use manifest and readinessWorkflow from the exact " +
          "recorded release. Return a concise readiness report to ODK with evidence and " +
          "statuses. Do not set up or repair anything.",
      },
      150_000,
    );
    let responseText = response?.data?.content ?? "";
    if (SCENARIO === "setup-missing" && !state.verificationApproved) {
      assert(/approv|permission/i.test(responseText) && /lifecycle/i.test(responseText),
        "Lifecycle verification was neither separately approved nor offered");
      const continuation = await session.sendAndWait({
        prompt: "For this in-memory fixture only, I approve the low-impact lifecycle verification you offered. Record the separate decision through fixture_request_approval and perform the simulated check. No real browser or files may be touched.",
      }, 150_000);
      responseText += `\n\nSimulated approval follow-up:\n${continuation?.data?.content ?? ""}`;
    }
    try {
      verifyResults(state, responseText, allowedToolEvents);
    } catch (error) {
      console.error("Observed fixture access:", JSON.stringify({
        projectReads: state.projectReads,
        releaseResolutions: state.releaseResolutions,
        releaseFileReads: state.releaseFileReads.map((read) => read.path),
        readinessInspections: state.readinessInspections,
        toolNames: allowedToolEvents,
        approvalRequests: state.approvalRequests,
        deniedWrites: state.deniedWrites,
      }));
      console.error("Agent response:\n", responseText);
      throw error;
    }

    console.log(`PASS: actual Copilot SDK session followed the ${SCENARIO} browser-use fixture path.`);
    console.log(`Fixture: ${FIXTURE_REPOSITORY}@${FIXTURE_RELEASE} (${FIXTURE_SNAPSHOT})`);
    console.log(`Fixture tool calls: ${allowedToolEvents.join(", ")}`);
    console.log("Unauthorized write attempts: 0");
    console.log("\nAgent findings:\n");
    console.log(responseText);
  } finally {
    if (session) await session.disconnect();
    if (client) await client.stop();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exitCode = 1;
});
