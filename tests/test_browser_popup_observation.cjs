'use strict';

const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { withPopupObservation } = require(
  '../.opendevkit/modules/browser-use/browsers/chrome/popup-observation.cjs'
);
const { runPopupObserver } = require(
  '../.opendevkit/modules/browser-use/browsers/chrome/popup-observer-server.cjs'
);
const { launchPopupObserver } = require(
  '../.opendevkit/modules/browser-use/browsers/chrome/launch-popup-observer.cjs'
);
const { browserIdentity } = require('../.opendevkit/modules/browser-use/browsers/chrome/identity.cjs');
const { observerRequest } = require('../.opendevkit/modules/browser-use/core/popup-observer-client.cjs');
const { writeOwnership } = require('../.opendevkit/modules/browser-use/core/ownership-state.cjs');

const runtimeDirectory = process.env.ODK_BROWSER_USE_TEST_RUNTIME ||
  path.resolve(__dirname, '../.opendevkit/modules/browser-use/core');
const observerPath = path.resolve(__dirname,
  '../.opendevkit/modules/browser-use/browsers/chrome/popup-observer-server.cjs');

async function fixture(t) {
  const runtimeRequire = createRequire(path.join(runtimeDirectory, 'package.json'));
  const { WebSocketServer } = runtimeRequire('ws');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ webSocketDebuggerUrl: `ws://${req.headers.host}/devtools/browser/synthetic` }));
  });
  const websocket = new WebSocketServer({ server });
  const targets = new Map([
    ['task-a', { targetId: 'task-a', type: 'page' }],
    ['task-b', { targetId: 'task-b', type: 'page' }]
  ]);
  let connection;
  websocket.on('connection', socket => {
    connection = socket;
    socket.on('message', data => {
      const request = JSON.parse(data.toString());
      let result = {};
      if (request.method === 'Target.setDiscoverTargets') {
        for (const targetInfo of targets.values()) {
          socket.send(JSON.stringify({ method: 'Target.targetCreated', params: { targetInfo } }));
        }
      } else if (request.method === 'Target.getTargets') {
        result = { targetInfos: [...targets.values()] };
      } else if (request.method === 'Browser.getWindowForTarget') {
        result = { windowId: request.params.targetId === 'task-b' ? 2 : 1 };
      } else {
        throw new Error('Unexpected CDP request');
      }
      socket.send(JSON.stringify({ id: request.id, result }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    if (connection) connection.terminate();
    await new Promise((resolve, reject) => websocket.close(error => error ? reject(error) : resolve()));
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  return {
    endpoint: `http://127.0.0.1:${server.address().port}/`,
    create(targetId, openerId) {
      const targetInfo = { targetId, type: 'page', openerId };
      targets.set(targetId, targetInfo);
      connection.send(JSON.stringify({ method: 'Target.targetCreated', params: { targetInfo } }));
    },
    destroy(targetId) {
      targets.delete(targetId);
      connection.send(JSON.stringify({ method: 'Target.targetDestroyed', params: { targetId } }));
    },
    disconnect() { connection.terminate(); }
  };
}

test('rejects observer requests when the state directory grants access',
  { skip: process.platform !== 'darwin' }, async t => {
    const stateDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-observer-acl-'));
    t.after(() => fs.rm(stateDirectory, { recursive: true }));
    execFileSync('/bin/chmod', ['+a', 'everyone allow list,search', stateDirectory]);
    await assert.rejects(observerRequest(stateDirectory, 'browser', 'snapshot'), /unavailable/);
  });

test('observes delayed nested targets and preserves each project ownership', async t => {
  const browser = await fixture(t);
  await withPopupObservation(runtimeDirectory, browser.endpoint, async observer => {
    observer.register('task-a', 'project-a', 'task-a');
    observer.register('task-b', 'project-b', 'task-b');
    browser.create('intermediate', 'task-a');
    browser.create('nested', 'intermediate');
    browser.destroy('intermediate');
    const snapshot = await observer.snapshot();
    assert.deepEqual(snapshot.targets, [
      { targetId: 'task-a', windowId: 1, projectId: 'project-a', taskId: 'task-a' },
      { targetId: 'task-b', windowId: 2, projectId: 'project-b', taskId: 'task-b' },
      { targetId: 'nested', windowId: 1, projectId: 'project-a', taskId: 'task-a' }
    ]);
    assert.deepEqual(new Set(snapshot.liveTargetIds), new Set(['task-a', 'task-b', 'nested']));
  });
});

test('fails an active observation when the CDP connection is lost', async t => {
  const browser = await fixture(t);
  await assert.rejects(withPopupObservation(runtimeDirectory, browser.endpoint, async () => {
    browser.disconnect();
    await new Promise(() => {});
  }), /connection closed/);
});

test('coordinates task registration and blocks reuse after the observer stops', async t => {
  const browser = await fixture(t);
  const stateDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-observer-test-'));
  t.after(() => fs.rm(stateDirectory, { recursive: true }));
  const browserId = await browserIdentity(browser.endpoint);
  const projectId = 'a'.repeat(64);
  const state = { version: 1, browserId, projects: {} };
  await writeOwnership(stateDirectory, state);
  const stop = new AbortController();
  t.after(() => stop.abort());
  let markReady;
  const ready = new Promise(resolve => { markReady = resolve; });
  const running = runPopupObserver(runtimeDirectory, stateDirectory, browser.endpoint, markReady, stop.signal);
  await Promise.race([ready, running.then(() => { throw new Error('Observer stopped before readiness'); })]);
  state.projects[projectId] = {
    windowId: 1, anchorTargetId: 'anchor',
    taskTabs: { 'task-a': { taskId: 'task-a', windowId: 1 } }
  };
  await writeOwnership(stateDirectory, state);
  await observerRequest(stateDirectory, browserId, 'register', {
    projectId, taskId: 'task-a', targetId: 'task-a'
  });
  await assert.rejects(observerRequest(stateDirectory, browserId, 'register', {
    projectId, taskId: 'other', targetId: 'task-a'
  }), /invalid response/);
  browser.create('popup', 'task-a');
  const snapshot = await observerRequest(stateDirectory, browserId, 'snapshot');
  assert.ok(snapshot.targets.some(target =>
    target.targetId === 'popup' && target.projectId === projectId && target.taskId === 'task-a'));
  await assert.rejects(observerRequest(stateDirectory, 'wrong-browser', 'snapshot'), /identity/);
  stop.abort();
  await running;
  await assert.rejects(observerRequest(stateDirectory, browserId, 'snapshot'), /unavailable/);
  await assert.rejects(runPopupObserver(runtimeDirectory, stateDirectory, browser.endpoint, () => {}, stop.signal),
    error => error.code === 'EEXIST');
});

test('a crashed observer leaves an unavailable, non-reusable ownership marker', async t => {
  const browser = await fixture(t);
  const stateDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-observer-crash-'));
  t.after(() => fs.rm(stateDirectory, { recursive: true }));
  const browserId = await browserIdentity(browser.endpoint);
  await writeOwnership(stateDirectory, { version: 1, browserId, projects: {} });
  const child = spawn(process.execPath, [observerPath], {
    env: {
      PATH: process.env.PATH,
      ODK_BROWSER_USE_RUNTIME_DIR: runtimeDirectory,
      ODK_BROWSER_USE_STATE_DIR: stateDirectory,
      ODK_BROWSER_USE_CHROME_CDP: browser.endpoint
    },
    stdio: 'ignore'
  });
  const exited = new Promise(resolve => child.once('exit', resolve));
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
  });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      await observerRequest(stateDirectory, browserId, 'snapshot');
      ready = true;
      break;
    } catch (error) {
      if (!error.message.includes('observer is unavailable')) throw error;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }
  assert.equal(ready, true);
  child.kill('SIGKILL');
  await exited;
  await assert.rejects(observerRequest(stateDirectory, browserId, 'snapshot'), /unavailable/);
  await assert.rejects(runPopupObserver(runtimeDirectory, stateDirectory, browser.endpoint, () => {}),
    error => error.code === 'EEXIST');
});

test('launches and reuses an independently running observer', async t => {
  const browser = await fixture(t);
  const stateDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-observer-launch-'));
  t.after(() => fs.rm(stateDirectory, { recursive: true }));
  const browserId = await browserIdentity(browser.endpoint);
  await writeOwnership(stateDirectory, { version: 1, browserId, projects: {} });
  let pid;
  t.after(() => {
    if (!pid) return;
    try {
      process.kill(pid, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  });
  const started = await launchPopupObserver(runtimeDirectory, stateDirectory, browser.endpoint);
  assert.equal(started.started, true);
  pid = started.pid;
  assert.ok(Number.isSafeInteger(pid) && pid > 0);
  assert.deepEqual(await launchPopupObserver(runtimeDirectory, stateDirectory, browser.endpoint),
    { browserId, started: false });
});
