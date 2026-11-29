'use strict';

const path = require('node:path');
const { createRequire } = require('node:module');
const { launchOperation } = require('./launch-worker.cjs');
const { failureCode } = require('./operation-worker.cjs');
const { ensureChrome } = require('../browsers/chrome/ensure-browser.cjs');

async function main() {
  const runtimeDirectory = process.env.ODK_BROWSER_USE_RUNTIME_DIR;
  const stateDirectory = process.env.ODK_BROWSER_USE_STATE_DIR;
  const chromeEndpoint = process.env.ODK_BROWSER_USE_CHROME_CDP;
  const mcpEndpoint = process.env.ODK_BROWSER_USE_PLAYWRIGHT_MCP;
  const chromePath = process.env.ODK_BROWSER_USE_CHROME_PATH;
  const playwrightCliPath = process.env.ODK_BROWSER_USE_PLAYWRIGHT_CLI;
  const automatic = Boolean(chromePath || playwrightCliPath);
  if (!runtimeDirectory || !path.isAbsolute(runtimeDirectory) ||
      (automatic && (!chromePath || !path.isAbsolute(chromePath) ||
        !playwrightCliPath || !path.isAbsolute(playwrightCliPath))) ||
      (!automatic && (!stateDirectory || !path.isAbsolute(stateDirectory) || !chromeEndpoint || !mcpEndpoint))) {
    throw new Error('Browser bridge configuration is incomplete');
  }
  const runtimeRequire = createRequire(path.join(runtimeDirectory, 'package.json'));
  const { McpServer } = runtimeRequire('@modelcontextprotocol/sdk/server/mcp.js');
  const { StdioServerTransport } = runtimeRequire('@modelcontextprotocol/sdk/server/stdio.js');
  const { z } = runtimeRequire('zod');
  const server = new McpServer({ name: 'odk-browser-use', version: '1.0.0' });
  async function projectConfig() {
    const projectDirectory = process.cwd();
    if (!automatic) {
      return { runtimeDirectory, stateDirectory, projectDirectory, chromeEndpoint, mcpEndpoint };
    }
    const browser = await ensureChrome(projectDirectory, runtimeDirectory, chromePath);
    return {
      runtimeDirectory, projectDirectory, stateDirectory: browser.stateDirectory,
      chromeEndpoint: browser.chromeEndpoint, diagnosticsDirectory: browser.diagnostics, playwrightCliPath
    };
  }
  server.registerTool('browser_open_task', {
    description: 'Open a new task tab in the current project window.',
    inputSchema: z.object({}).strict()
  }, async () => {
    try {
      const result = await launchOperation({ ...await projectConfig(), operation: 'open_task' });
      if (!result.ok) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Browser task setup failed: ${result.code || 'UNKNOWN_ERROR'}` }]
        };
      }
      return { content: [{ type: 'text', text: JSON.stringify(result.value) }] };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Browser task setup failed: ${failureCode(error)}` }]
      };
    }
  });
  server.registerTool('browser_page', {
    description: 'Perform a guarded action on a tab owned by the current project task.',
    inputSchema: z.object({
      taskId: z.string().min(1),
      targetId: z.string().min(1),
      action: z.enum(['inspect', 'navigate', 'click', 'fill', 'press', 'close']),
      url: z.string().optional(),
      selector: z.string().optional(),
      value: z.string().optional(),
      key: z.string().optional()
    }).strict()
  }, async ({ taskId, ...request }) => {
    try {
      const result = await launchOperation({
        ...await projectConfig(), operation: 'page', taskId, request
      });
      if (!result.ok) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Browser operation failed: ${result.code || 'UNKNOWN_ERROR'}` }]
        };
      }
      return { content: [{ type: 'text', text: JSON.stringify(result.value) }] };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Browser operation failed: ${failureCode(error)}` }]
      };
    }
  });
  server.registerTool('browser_list_task', {
    description: 'List recorded targets belonging to a task in the current project.',
    inputSchema: z.object({ taskId: z.string().min(1) }).strict()
  }, async ({ taskId }) => {
    try {
      const result = await launchOperation({ ...await projectConfig(), operation: 'list_task', taskId });
      if (!result.ok) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Browser task listing failed: ${result.code || 'UNKNOWN_ERROR'}` }]
        };
      }
      return { content: [{ type: 'text', text: JSON.stringify(result.value) }] };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Browser task listing failed: ${failureCode(error)}` }]
      };
    }
  });
  await server.connect(new StdioServerTransport());
}

main().catch(() => {
  process.stderr.write('Browser bridge failed to start; check its configuration and dependencies.\n');
  process.exitCode = 1;
});
