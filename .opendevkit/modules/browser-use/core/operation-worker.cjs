'use strict';

const { browserIdentity } = require('../browsers/chrome/identity.cjs');
const { openProjectTask } = require('../browsers/chrome/open-task.cjs');
const { withPlaywrightClient } = require('./mcp-client.cjs');
const { withPlaywrightService } = require('./playwright-service.cjs');
const { dispatchProjectOperation, listProjectTaskTargets } = require('./project-operation.cjs');

async function runOperation(input) {
  if (!input || typeof input !== 'object') throw new TypeError('Invalid worker request');
  if (input.operation === 'open_task') {
    return openProjectTask(
      input.runtimeDirectory, input.stateDirectory, input.projectDirectory, input.chromeEndpoint
    );
  }
  if (input.operation === 'list_task') {
    return listProjectTaskTargets(
      input.stateDirectory, input.projectDirectory, () => browserIdentity(input.chromeEndpoint), input.taskId
    );
  }
  if (input.operation !== 'page') throw new TypeError('Unsupported worker operation');
  const runPage = endpoint => withPlaywrightClient(input.runtimeDirectory, endpoint, invoke =>
    dispatchProjectOperation(
      input.stateDirectory,
      input.projectDirectory,
      () => browserIdentity(input.chromeEndpoint),
      input.taskId,
      input.request,
      invoke
    )
  );
  if (input.mcpEndpoint) return runPage(input.mcpEndpoint);
  return withPlaywrightService(
    input.playwrightCliPath, input.chromeEndpoint, input.diagnosticsDirectory, runPage
  );
}

function failureCode(error) {
  if (error?.message?.includes('outcome is uncertain; coordination lock retained')) return 'OPERATION_UNCERTAIN';
  if (error?.message?.includes('busy or has an abandoned lock')) return 'COORDINATION_BUSY';
  if (error?.message?.includes('popup observer')) return 'OBSERVER_UNAVAILABLE';
  if (error?.message?.includes('storage directory') || error?.message?.includes('Home directory')) {
    return 'STORAGE_UNVERIFIED';
  }
  if (error?.message?.includes('profile ownership') || error?.message?.includes('no verified owner') ||
      error?.message?.includes('owns the profile') ||
      error?.message?.includes('debugging endpoint')) return 'OWNERSHIP_UNAVAILABLE';
  if (error?.message?.includes('ownership state') || error?.message?.includes('ownership is not established') ||
      error?.message?.includes('not owned by this project task')) return 'OWNERSHIP_UNAVAILABLE';
  if (error?.message?.includes('does not expose the required guarded-code tool')) return 'INCOMPATIBLE_MCP';
  if (error?.message?.includes('Chrome executable is unavailable')) return 'BROWSER_UNAVAILABLE';
  if (error?.message?.includes('Playwright MCP')) return 'PLAYWRIGHT_SERVICE_UNAVAILABLE';
  if (error?.code === 'MODULE_NOT_FOUND') return 'DEPENDENCY_UNAVAILABLE';
  if (error instanceof TypeError || error instanceof SyntaxError) return 'INVALID_REQUEST_OR_ENDPOINT';
  return 'LOCAL_OR_UPSTREAM_FAILURE';
}

async function main() {
  let input = '';
  for await (const chunk of process.stdin) {
    input += chunk;
    if (Buffer.byteLength(input) > 1024 * 1024) throw new TypeError('Worker request is too large');
  }
  const result = await runOperation(JSON.parse(input));
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (require.main === module) {
  process.stdout.on('error', error => {
    if (error.code === 'EPIPE') process.exitCode = 1;
    else throw error;
  });
  main().catch(error => {
    process.stdout.write(`${JSON.stringify({ ok: false, code: failureCode(error) })}\n`);
    process.exitCode = 1;
  });
}

module.exports = { failureCode, runOperation };
