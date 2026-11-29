'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { ensureChrome } = require('../.opendevkit/modules/browser-use/browsers/chrome/ensure-browser.cjs');
const { readChromeProfileLock } = require('../.opendevkit/modules/browser-use/browsers/chrome/profile-lock.cjs');
const { withChromeCdp } = require('../.opendevkit/modules/browser-use/browsers/chrome/cdp.cjs');
const { initializeMachineStorage } = require('../.opendevkit/modules/browser-use/core/machine-storage.cjs');
const { launchOperation } = require('../.opendevkit/modules/browser-use/core/launch-worker.cjs');
const { observerRequest } = require('../.opendevkit/modules/browser-use/core/popup-observer-client.cjs');
const { withCoordinationLock } = require('../.opendevkit/modules/browser-use/core/coordination-lock.cjs');
const { projectKey, readOwnership } = require('../.opendevkit/modules/browser-use/core/ownership-state.cjs');

const runtime = process.env.ODK_BROWSER_USE_TEST_RUNTIME;
const chrome = process.env.ODK_BROWSER_USE_CHROME;
const mcpCli = process.env.ODK_BROWSER_USE_PLAYWRIGHT_MCP_CLI;
const bridgePath = path.resolve(__dirname, '../.opendevkit/modules/browser-use/core/bridge-server.cjs');
const launchPath = path.resolve(__dirname, '../.opendevkit/modules/browser-use/core/launch-worker.cjs');
const enabled = Boolean(runtime && chrome && process.platform === 'darwin');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-browser-startup-'));
  const home = path.join(directory, 'home');
  const projects = [path.join(directory, 'a'), path.join(directory, 'b')];
  for (const dir of [home, ...projects]) await fs.mkdir(dir, { mode: 0o700 });
  let storage;
  t.after(async () => {
    if (storage) {
      let observerPid;
      let stateDirectory;
      try {
        const active = JSON.parse(await fs.readFile(path.join(storage.state, 'active.json'), 'utf8'));
        stateDirectory = path.join(storage.state, 'epochs', active.epoch);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const state = stateDirectory && await readOwnership(stateDirectory);
      if (state) {
        try {
          observerPid = (await observerRequest(stateDirectory, state.browserId, 'snapshot')).pid;
        } catch (error) {
          if (!error.message.includes('observer is unavailable')) throw error;
        }
      }
      if (observerPid) {
        process.kill(observerPid, 'SIGTERM');
        let stopped = false;
        for (let i = 0; i < 100; i++) {
          try {
            process.kill(observerPid, 0);
          } catch (error) {
            if (error.code !== 'ESRCH') throw error;
            stopped = true;
            break;
          }
          await sleep(50);
        }
        assert.equal(stopped, true, 'test observer did not stop');
      }
      const lock = await readChromeProfileLock(storage.profile);
      if (lock.status === 'process-running' && lock.pid !== process.pid) {
        process.kill(lock.pid, 'SIGTERM');
        for (let i = 0; i < 100; i++) {
          if ((await readChromeProfileLock(storage.profile)).status !== 'process-running') break;
          await sleep(50);
        }
        assert.notEqual((await readChromeProfileLock(storage.profile)).status, 'process-running');
      }
    }
    await fs.rm(directory, { recursive: true });
  });
  return {
    home, projects,
    setStorage(value) { storage = value; }
  };
}

test('rejects an unmanaged Chrome profile without launching a competing browser',
  { skip: !enabled }, async t => {
    const data = await fixture(t);
    const storage = await initializeMachineStorage(data.projects[0], data.home);
    await fs.symlink(`${os.hostname()}-${process.pid}`, path.join(storage.profile, 'SingletonLock'));
    await assert.rejects(ensureChrome(data.projects[0], runtime, chrome, {
      homeDirectory: data.home, headless: true
    }), /no verified owner/);
    assert.deepEqual(await readChromeProfileLock(storage.profile), { status: 'process-running', pid: process.pid });
  });

test('a missing Chrome executable does not leave an abandoned startup lock',
  { skip: !enabled }, async t => {
    const data = await fixture(t);
    const storage = await initializeMachineStorage(data.projects[0], data.home);
    await assert.rejects(ensureChrome(data.projects[0], runtime, path.join(data.home, 'missing-chrome'), {
      homeDirectory: data.home, headless: true
    }), /Chrome executable is unavailable/);
    assert.deepEqual(await fs.readdir(storage.state), []);
    assert.deepEqual(await fs.readdir(storage.profile), []);
  });

test('automatic bridge starts Chrome for a new project', { skip: !enabled || !mcpCli, timeout: 45000 }, async t => {
  const data = await fixture(t);
  const storage = await initializeMachineStorage(data.projects[0], data.home);
  data.setStorage(storage);
  const wrapper = path.join(data.home, 'headless-chrome');
  const quotedChrome = `'${chrome.replace(/'/g, "'\\''")}'`;
  await fs.writeFile(wrapper, `#!/bin/sh\nexec ${quotedChrome} --headless=new "$@"\n`, { mode: 0o700 });
  const requireRuntime = createRequire(path.join(runtime, 'package.json'));
  const { Client } = requireRuntime('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = requireRuntime('@modelcontextprotocol/sdk/client/stdio.js');
  const client = new Client({ name: 'automatic-start-test', version: '1' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [bridgePath], cwd: data.projects[0],
    env: {
      PATH: process.env.PATH, HOME: data.home,
      ODK_BROWSER_USE_RUNTIME_DIR: runtime,
      ODK_BROWSER_USE_CHROME_PATH: wrapper,
      ODK_BROWSER_USE_PLAYWRIGHT_CLI: mcpCli
    }
  }));
  t.after(() => client.close());
  const opened = await client.callTool({ name: 'browser_open_task', arguments: {} });
  assert.equal(opened.isError, undefined, JSON.stringify(opened));
  const task = JSON.parse(opened.content[0].text);
  const inspected = await client.callTool({
    name: 'browser_page', arguments: { ...task, action: 'inspect' }
  });
  assert.equal(inspected.isError, undefined, JSON.stringify(inspected));
  assert.equal(JSON.parse(inspected.content[0].text).data.title, '');
});

test('starts one Chrome owner, reuses it across projects, and restarts after clean closure',
  { skip: !enabled, timeout: 90000 }, async t => {
    const data = await fixture(t);
    const storage = await initializeMachineStorage(data.projects[0], data.home);
    data.setStorage(storage);
    const options = { homeDirectory: data.home, headless: true };
    const [first, second] = await Promise.all(data.projects.map(project =>
      ensureChrome(project, runtime, chrome, options)));
    assert.equal(first.browserId, second.browserId);
    assert.equal(first.chromeEndpoint, second.chromeEndpoint);
    assert.equal(first.stateDirectory, second.stateDirectory);
    const initialState = await readOwnership(first.stateDirectory);
    const initialLock = await readChromeProfileLock(storage.profile);
    assert.deepEqual(initialLock, { status: 'process-running', pid: initialState.chrome.pid });
    const tasks = [];
    for (const project of data.projects) {
      const opened = await launchOperation({
        operation: 'open_task', runtimeDirectory: runtime, stateDirectory: first.stateDirectory,
        projectDirectory: project, chromeEndpoint: first.chromeEndpoint
      });
      assert.equal(opened.ok, true, JSON.stringify(opened));
      tasks.push(opened.value);
    }
    await t.test('per-operation Playwright service preserves the shared browser',
      { skip: !mcpCli }, async () => {
        const result = await launchOperation({
          operation: 'page', runtimeDirectory: runtime, stateDirectory: first.stateDirectory,
          projectDirectory: data.projects[0], chromeEndpoint: first.chromeEndpoint,
          playwrightCliPath: mcpCli, diagnosticsDirectory: first.diagnostics,
          taskId: tasks[0].taskId, request: { targetId: tasks[0].targetId, action: 'inspect' }
        });
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.equal(result.value.data.title, '');
        await withChromeCdp(runtime, first.chromeEndpoint, async ({ send }) => {
          assert.ok((await send('Target.getTargets')).targetInfos
            .some(target => target.targetId === tasks[1].targetId));
        });
      });
    await t.test('automatic bridge attaches each project to its existing window',
        { skip: !mcpCli }, async t => {
          const requireRuntime = createRequire(path.join(runtime, 'package.json'));
          const { Client } = requireRuntime('@modelcontextprotocol/sdk/client/index.js');
          const { StdioClientTransport } = requireRuntime('@modelcontextprotocol/sdk/client/stdio.js');
          const clients = [];
          for (const project of data.projects) {
            const client = new Client({ name: 'automatic-bridge-test', version: '1' });
            await client.connect(new StdioClientTransport({
              command: process.execPath, args: [bridgePath], cwd: project,
              env: {
                PATH: process.env.PATH, HOME: data.home,
                ODK_BROWSER_USE_RUNTIME_DIR: runtime,
                ODK_BROWSER_USE_CHROME_PATH: chrome,
                ODK_BROWSER_USE_PLAYWRIGHT_CLI: mcpCli
              }
            }));
            clients.push(client);
          }
          t.after(async () => { for (const client of clients) await client.close(); });
          for (let i = 0; i < clients.length; i++) {
            const response = await clients[i].callTool({
              name: 'browser_page', arguments: {
                taskId: tasks[i].taskId, targetId: tasks[i].targetId, action: 'inspect'
              }
            });
            assert.equal(response.isError, undefined, JSON.stringify(response));
            assert.equal(JSON.parse(response.content[0].text).data.title, '');
          }
          const denied = await clients[0].callTool({
            name: 'browser_page', arguments: {
              taskId: tasks[1].taskId, targetId: tasks[1].targetId, action: 'inspect'
            }
          });
          assert.equal(denied.isError, true);
          assert.match(denied.content[0].text, /OWNERSHIP_UNAVAILABLE/);
          assert.equal((await readOwnership(first.stateDirectory)).browserId, first.browserId);
        });
    await t.test('per-operation service finishes safely after its caller disconnects',
      { skip: !mcpCli }, async t => {
        let started;
        const requestStarted = new Promise(resolve => { started = resolve; });
        let release;
        const released = new Promise(resolve => { release = resolve; });
        const server = http.createServer(async (_request, response) => {
          started();
          await released;
          response.end('<title>finished</title>');
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        t.after(async () => {
          release();
          await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
            server.closeAllConnections();
          });
        });
        const input = {
          operation: 'page', runtimeDirectory: runtime, stateDirectory: first.stateDirectory,
          projectDirectory: data.projects[0], chromeEndpoint: first.chromeEndpoint,
          playwrightCliPath: mcpCli, diagnosticsDirectory: first.diagnostics,
          taskId: tasks[0].taskId, request: {
            targetId: tasks[0].targetId, action: 'navigate',
            url: `http://127.0.0.1:${server.address().port}/slow`
          }
        };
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
          await requestStarted;
          caller.kill('SIGKILL');
          await exited;
          await assert.rejects(withCoordinationLock(first.stateDirectory, () => assert.fail('must not run'), {
            timeoutMs: 30, intervalMs: 10
          }), /busy or has an abandoned lock/);
          release();
          const result = await launchOperation({
            ...input, request: { targetId: tasks[0].targetId, action: 'inspect' }
          });
          assert.equal(result.ok, true, JSON.stringify(result));
          assert.equal(result.value.data.title, 'finished');
        } finally {
          release();
          if (caller.exitCode === null && caller.signalCode === null) {
            caller.kill('SIGKILL');
            await exited;
          }
        }
      });
    const windows = await readOwnership(first.stateDirectory);
    assert.notEqual(windows.projects[await projectKey(data.projects[0])].windowId,
      windows.projects[await projectKey(data.projects[1])].windowId);
    const reused = await ensureChrome(data.projects[0], runtime, chrome, options);
    assert.equal(reused.browserId, first.browserId);
    assert.equal((await readOwnership(first.stateDirectory)).projects[await projectKey(data.projects[0])].windowId,
      windows.projects[await projectKey(data.projects[0])].windowId);
    await withChromeCdp(runtime, first.chromeEndpoint, async ({ send }) => {
      await send('Storage.setCookies', { cookies: [{
        name: 'odk-test', value: 'retained', url: 'http://127.0.0.1/',
        expires: Math.floor(Date.now() / 1000) + 3600
      }] });
      await send('Browser.close');
    });
    let exited = false;
    for (let i = 0; i < 100; i++) {
      try {
        process.kill(initialState.chrome.pid, 0);
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
        exited = true;
        break;
      }
      await sleep(50);
    }
    assert.equal(exited, true, 'test browser did not exit');
    let release;
    let locked;
    const acquired = new Promise(resolve => { locked = resolve; });
    const held = withCoordinationLock(first.stateDirectory, async () => {
      locked();
      await new Promise(resolve => { release = resolve; });
    });
    await acquired;
    let completed = false;
    const restarting = ensureChrome(data.projects[0], runtime, chrome, options)
      .then(
        result => { completed = true; return { result }; },
        error => { completed = true; return { error }; }
      );
    try {
      await sleep(200);
      assert.equal(completed, false, 'restart must wait for the previous epoch lock');
    } finally {
      release();
      await held;
    }
    const outcome = await restarting;
    if (outcome.error) throw outcome.error;
    const reopened = outcome.result;
    assert.notEqual(reopened.browserId, first.browserId);
    assert.equal(reopened.profile, first.profile);
    assert.notEqual(reopened.stateDirectory, first.stateDirectory);
    assert.equal((await fs.lstat(path.join(first.stateDirectory, 'observer.lock', 'service.json'))).isFile(), true);
    const reopenedState = await readOwnership(reopened.stateDirectory);
    assert.deepEqual(reopenedState.projects, {});
    assert.deepEqual(await readChromeProfileLock(storage.profile), {
      status: 'process-running', pid: reopenedState.chrome.pid
    });
    await withChromeCdp(runtime, reopened.chromeEndpoint, async ({ send }) => {
      const { cookies } = await send('Storage.getCookies');
      assert.ok(cookies.some(cookie => cookie.name === 'odk-test' && cookie.value === 'retained'));
    });
    for (const project of data.projects) {
      assert.deepEqual(await fs.readdir(project), [], 'browser state must not be written to project assets');
    }
    const task = await launchOperation({
      operation: 'open_task', runtimeDirectory: runtime, stateDirectory: reopened.stateDirectory,
      projectDirectory: data.projects[0], chromeEndpoint: reopened.chromeEndpoint
    });
    assert.equal(task.ok, true, JSON.stringify(task));
    const observer = await observerRequest(reopened.stateDirectory, reopened.browserId, 'snapshot');
    process.kill(observer.pid, 'SIGKILL');
    for (let i = 0; i < 100; i++) {
      try {
        await observerRequest(reopened.stateDirectory, reopened.browserId, 'snapshot');
      } catch (error) {
        if (!error.message.includes('observer is unavailable')) throw error;
        break;
      }
      await sleep(50);
    }
    await assert.rejects(ensureChrome(data.projects[0], runtime, chrome, options),
      /observer is unavailable or has an abandoned ownership marker/);
    assert.equal((await readOwnership(reopened.stateDirectory)).browserId, reopened.browserId);
    assert.equal((await readChromeProfileLock(storage.profile)).status, 'process-running');
  });
