'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { launchOperation } = require('../.opendevkit/modules/browser-use/core/launch-worker.cjs');
const { withPlaywrightService } = require('../.opendevkit/modules/browser-use/core/playwright-service.cjs');
const {
  projectKey, readOwnership, writeOwnership
} = require('../.opendevkit/modules/browser-use/core/ownership-state.cjs');
const { withCoordinationLock } = require('../.opendevkit/modules/browser-use/core/coordination-lock.cjs');

const runtimeDirectory = process.env.ODK_BROWSER_USE_TEST_RUNTIME ||
  path.resolve(__dirname, '../.opendevkit/modules/browser-use/core');
const launchPath = path.resolve(__dirname, '../.opendevkit/modules/browser-use/core/launch-worker.cjs');
const bridgePath = path.resolve(__dirname, '../.opendevkit/modules/browser-use/core/bridge-server.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fixture(t, deferCall = false, failCall = false) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-worker-test-'));
  const stateDirectory = path.join(directory, 'state');
  const projectDirectory = path.join(directory, 'project');
  await fs.mkdir(stateDirectory, { mode: 0o700 });
  await fs.mkdir(projectDirectory);
  let releaseCall;
  const released = new Promise(resolve => { releaseCall = resolve; });
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const server = http.createServer(async (req, res) => {
    if (req.url === '/json/version') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ webSocketDebuggerUrl: `ws://${req.headers.host}/devtools/browser/synthetic` }));
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const message = JSON.parse(body);
    if (message.id === undefined) {
      res.writeHead(202).end();
      return;
    }
    let result;
    if (message.method === 'initialize') {
      result = {
        protocolVersion: '2025-03-26', capabilities: { tools: {} },
        serverInfo: { name: 'test-playwright', version: '1' }
      };
    } else if (message.method === 'tools/list') {
      result = { tools: [{ name: 'browser_run_code_unsafe', inputSchema: { type: 'object' } }] };
    } else if (message.method === 'tools/call') {
      const code = message.params.arguments.code;
      const token = code.match(/token: "([a-f0-9]{64})"/)[1];
      markStarted();
      if (deferCall) await released;
      result = failCall
        ? { isError: true, content: [{ type: 'text', text: 'synthetic secret diagnostic' }] }
        : { content: [{ type: 'text', text: `### Result\n${JSON.stringify({
          token, ok: true, value: { data: 'own page', discovered: [] }
        })}\n### Open tabs\nOther project private title` }] };
    } else {
      res.writeHead(500).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  const browserId = createHash('sha256')
    .update(`ws://127.0.0.1:${server.address().port}/devtools/browser/synthetic`).digest('hex');
  const observer = net.createServer(socket => {
    let input = '';
    socket.setEncoding('utf8');
    socket.on('data', async chunk => {
      input += chunk;
      if (!input.includes('\n')) return;
      const request = JSON.parse(input);
      assert.equal(request.token, 'a'.repeat(64));
      const state = await readOwnership(stateDirectory);
      const targets = Object.entries(state.projects).flatMap(([projectId, project]) =>
        Object.entries(project.taskTabs).map(([targetId, tab]) => ({ targetId, projectId, ...tab })));
      socket.end(`${JSON.stringify({
        ok: true, value: { targets, liveTargetIds: targets.map(target => target.targetId) }
      })}\n`);
    });
  });
  await new Promise(resolve => observer.listen(0, '127.0.0.1', resolve));
  const marker = path.join(stateDirectory, 'observer.lock');
  await fs.mkdir(marker, { mode: 0o700 });
  await fs.writeFile(path.join(marker, 'service.json'), JSON.stringify({
    browserId, port: observer.address().port, token: 'a'.repeat(64)
  }), { mode: 0o600 });
  await writeOwnership(stateDirectory, {
    version: 1, browserId,
    projects: { [await projectKey(projectDirectory)]: {
      windowId: 1, anchorTargetId: 'anchor',
      taskTabs: { target: { taskId: 'task', windowId: 1 } }
    } }
  });
  t.after(async () => {
    releaseCall();
    if (observer.listening) {
      await new Promise((resolve, reject) => observer.close(error => error ? reject(error) : resolve()));
    }
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true });
  });
  return {
    started, releaseCall, stateDirectory,
    stopObserver: () => new Promise((resolve, reject) =>
      observer.close(error => error ? reject(error) : resolve())),
    input: {
      runtimeDirectory, stateDirectory, projectDirectory,
      chromeEndpoint: `${endpoint}/`, mcpEndpoint: `${endpoint}/mcp`,
      operation: 'page', taskId: 'task', request: { targetId: 'target', action: 'inspect' }
    }
  };
}

test('worker returns only a verified project result', async t => {
  const { input } = await fixture(t);
  assert.deepEqual(await launchOperation(input), {
    ok: true, value: { data: 'own page', discovered: [] }
  });
  input.taskId = 'another-task';
  assert.deepEqual(await launchOperation(input), { ok: false, code: 'OWNERSHIP_UNAVAILABLE' });
});

test('a standalone caller waits for its detached worker result', async t => {
  const { input } = await fixture(t);
  const script = `
    const { launchOperation } = require(process.argv[1]);
    let input = '';
    process.stdin.on('data', chunk => { input += chunk; });
    process.stdin.on('end', () => launchOperation(JSON.parse(input)).then(
      result => process.stdout.write(JSON.stringify(result)),
      error => { console.error(error); process.exitCode = 1; }
    ));
  `;
  const caller = spawn(process.execPath, ['-e', script, launchPath], { stdio: ['pipe', 'pipe', 'pipe'] });
  let output = '';
  let errors = '';
  caller.stdout.setEncoding('utf8');
  caller.stderr.setEncoding('utf8');
  caller.stdout.on('data', chunk => { output += chunk; });
  caller.stderr.on('data', chunk => { errors += chunk; });
  const exit = new Promise((resolve, reject) => {
    caller.once('error', reject);
    caller.once('close', (code, signal) => resolve({ code, signal }));
  });
  caller.stdin.end(JSON.stringify(input));
  assert.deepEqual(await exit, { code: 0, signal: null }, errors);
  assert.deepEqual(JSON.parse(output), { ok: true, value: { data: 'own page', discovered: [] } });
});

test('worker blocks browser actions when the popup observer is unavailable', async t => {
  const { input, stopObserver } = await fixture(t);
  await stopObserver();
  assert.deepEqual(await launchOperation(input), { ok: false, code: 'OBSERVER_UNAVAILABLE' });
});

test('worker does not expose upstream error diagnostics', async t => {
  const { input } = await fixture(t, false, true);
  const result = await launchOperation(input);
  assert.deepEqual(result, { ok: false, code: 'OPERATION_UNCERTAIN' });
  assert.doesNotMatch(JSON.stringify(result), /synthetic secret diagnostic/);
});

test('bridge exposes only guarded project tools and filters upstream metadata', async t => {
  const { input } = await fixture(t);
  const runtimeRequire = createRequire(path.join(runtimeDirectory, 'package.json'));
  const { Client } = runtimeRequire('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = runtimeRequire('@modelcontextprotocol/sdk/client/stdio.js');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [bridgePath],
    cwd: input.projectDirectory,
    env: {
      PATH: process.env.PATH,
      ODK_BROWSER_USE_RUNTIME_DIR: runtimeDirectory,
      ODK_BROWSER_USE_STATE_DIR: input.stateDirectory,
      ODK_BROWSER_USE_CHROME_CDP: input.chromeEndpoint,
      ODK_BROWSER_USE_PLAYWRIGHT_MCP: input.mcpEndpoint
    }
  });
  const client = new Client({ name: 'bridge-test', version: '1' });
  await client.connect(transport);
  t.after(() => client.close());
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map(tool => tool.name), ['browser_open_task', 'browser_page', 'browser_list_task']);
  const listed = await client.callTool({
    name: 'browser_list_task', arguments: { taskId: 'task' }
  });
  assert.equal(listed.content[0].text, '{"targets":["target"]}');
  const unrelated = await client.callTool({
    name: 'browser_list_task', arguments: { taskId: 'other' }
  });
  assert.equal(unrelated.content[0].text, '{"targets":[]}');
  const result = await client.callTool({
    name: 'browser_page', arguments: { taskId: 'task', targetId: 'target', action: 'inspect' }
  });
  assert.equal(result.isError, undefined);
  assert.equal(result.content[0].text, '{"data":"own page","discovered":[]}');
  assert.doesNotMatch(JSON.stringify(result), /Other project private title/);
  const denied = await client.callTool({
    name: 'browser_page', arguments: { taskId: 'other', targetId: 'target', action: 'inspect' }
  });
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /OWNERSHIP_UNAVAILABLE/);
});

test('worker retains the lock until the upstream result after its caller dies', async t => {
  const { input, stateDirectory, started, releaseCall } = await fixture(t, true);
  const script = `
    const { launchOperation } = require(process.argv[1]);
    let input = '';
    process.stdin.on('data', chunk => { input += chunk; });
    process.stdin.on('end', () => launchOperation(JSON.parse(input)).catch(() => { process.exitCode = 1; }));
  `;
  const caller = spawn(process.execPath, ['-e', script, launchPath], { stdio: ['pipe', 'ignore', 'ignore'] });
  const exited = new Promise(resolve => caller.once('exit', resolve));
  caller.stdin.end(JSON.stringify(input));
  try {
    await started;
    caller.kill('SIGKILL');
    await exited;
    await assert.rejects(withCoordinationLock(stateDirectory, () => assert.fail('must not run'), {
      timeoutMs: 30, intervalMs: 10
    }), /busy or has an abandoned lock/);
    releaseCall();
    let released = false;
    for (let i = 0; i < 100; i++) {
      try {
        await fs.lstat(path.join(stateDirectory, 'operation.lock'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        released = true;
        break;
      }
      await sleep(20);
    }
    assert.equal(released, true, 'Worker did not release its lock after completion');
  } finally {
    releaseCall();
    if (caller.exitCode === null && caller.signalCode === null) {
      caller.kill('SIGKILL');
      await exited;
    }
  }
});

test('per-operation service stops after an operation fails', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-mcp-service-'));
  t.after(() => fs.rm(directory, { recursive: true }));
  const cli = path.join(directory, 'cli.cjs');
  const pidFile = path.join(directory, 'pid');
  await fs.writeFile(cli, `
    require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
    process.stderr.write('Listening on http://127.0.0.1:12345\\n');
    setInterval(() => {}, 1000);
  `);
  await assert.rejects(withPlaywrightService(cli, 'http://127.0.0.1:1234/', directory, endpoint => {
    assert.equal(endpoint, 'http://127.0.0.1:12345/mcp');
    throw new Error('test operation failed');
  }), /test operation failed/);
  const pid = Number(await fs.readFile(pidFile, 'utf8'));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
});

test('per-operation service rejects an unverified endpoint without exposing startup output', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-mcp-service-'));
  t.after(() => fs.rm(directory, { recursive: true }));
  const cli = path.join(directory, 'cli.cjs');
  await fs.writeFile(cli, `
    process.stderr.write('private startup diagnostic\\n');
    setInterval(() => {}, 1000);
  `);
  await assert.rejects(
    withPlaywrightService(cli, 'http://127.0.0.1:1234/', directory, () => assert.fail('must not run')),
    error => {
      assert.match(error.message, /unverified startup endpoint/);
      assert.doesNotMatch(error.message, /private startup diagnostic/);
      return true;
    }
  );
});
