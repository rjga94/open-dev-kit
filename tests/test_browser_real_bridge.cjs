'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const { createRequire } = require('node:module');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { browserIdentity } = require('../.opendevkit/modules/browser-use/browsers/chrome/identity.cjs');
const { readChromeProfileLock } = require('../.opendevkit/modules/browser-use/browsers/chrome/profile-lock.cjs');
const { withChromeCdp } = require('../.opendevkit/modules/browser-use/browsers/chrome/cdp.cjs');
const { PopupLineage } = require('../.opendevkit/modules/browser-use/browsers/chrome/popup-lineage.cjs');
const { withPopupObservation } = require('../.opendevkit/modules/browser-use/browsers/chrome/popup-observation.cjs');
const { launchPopupObserver } = require('../.opendevkit/modules/browser-use/browsers/chrome/launch-popup-observer.cjs');
const { launchOperation } = require('../.opendevkit/modules/browser-use/core/launch-worker.cjs');
const { observerRequest } = require('../.opendevkit/modules/browser-use/core/popup-observer-client.cjs');
const {
  projectKey, readOwnership, writeOwnership
} = require('../.opendevkit/modules/browser-use/core/ownership-state.cjs');

const runtimeDirectory = process.env.ODK_BROWSER_USE_TEST_RUNTIME;
const mcpCli = process.env.ODK_BROWSER_USE_PLAYWRIGHT_MCP_CLI;
const chromePath = process.env.ODK_BROWSER_USE_CHROME;
const enabled = Boolean(runtimeDirectory && mcpCli && chromePath);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(operation) {
  for (let i = 0; i < 150; i++) {
    try {
      const value = await operation();
      if (value) return value;
    } catch (error) {
      if (!['ENOENT', 'ECONNREFUSED'].includes(error.code) && error.name !== 'TypeError') throw error;
    }
    await sleep(100);
  }
  throw new Error('Timed out waiting for the test browser or MCP server');
}

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function cdpClient(socket, onEvent = () => {}) {
  let next = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method) {
      onEvent(message);
      return;
    }
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  });
  return (method, params = {}, sessionId) => {
    const id = ++next;
    const promise = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return promise;
  };
}

test('real shared profile retains cookies and project windows across client and browser lifecycles',
  { skip: !enabled, timeout: 120000 }, async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-real-lifecycle-'));
    const profile = path.join(directory, 'profile');
    const output = path.join(directory, 'output');
    const projects = [path.join(directory, 'a'), path.join(directory, 'b')];
    for (const dir of [profile, output, ...projects]) await fs.mkdir(dir, { mode: 0o700 });
    let browser;
    let server;
    let observerPid;
    const site = http.createServer((request, response) => {
      if (request.url === '/set') response.setHeader('Set-Cookie', 'odk-test=retained; Max-Age=3600; Path=/');
      const title = request.headers.cookie?.includes('odk-test=retained') ? 'cookie-present' : 'cookie-absent';
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<title>${title}</title><body>lifecycle test</body>`);
    });
    t.after(async () => {
      if (observerPid) {
        try {
          process.kill(observerPid, 'SIGTERM');
        } catch (error) {
          if (error.code !== 'ESRCH') throw error;
        }
      }
      await stop(server);
      await stop(browser);
      if (site.listening) await new Promise((resolve, reject) => site.close(error => error ? reject(error) : resolve()));
      await fs.rm(directory, { recursive: true });
    });
    await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
    const siteUrl = `http://127.0.0.1:${site.address().port}`;
    const mcpPort = await freePort();
    const mcpEndpoint = `http://127.0.0.1:${mcpPort}/mcp`;
    let chromeEndpoint;
    let stateDirectory;
    async function start(epoch) {
      stateDirectory = path.join(directory, epoch);
      await fs.mkdir(stateDirectory, { mode: 0o700 });
      browser = spawn(chromePath, [
        '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
        '--no-first-run', '--no-default-browser-check', '--no-startup-window'
      ], { stdio: 'ignore' });
      const portText = await waitFor(async () =>
        (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
      assert.deepEqual(await readChromeProfileLock(profile), { status: 'process-running', pid: browser.pid });
      chromeEndpoint = `http://127.0.0.1:${portText}/`;
      await writeOwnership(stateDirectory, {
        version: 1, browserId: await browserIdentity(chromeEndpoint), projects: {}
      });
      const observer = await launchPopupObserver(runtimeDirectory, stateDirectory, chromeEndpoint);
      assert.equal(observer.started, true);
      observerPid = observer.pid;
      server = spawn(process.execPath, [
        mcpCli, '--cdp-endpoint', chromeEndpoint, '--host', '127.0.0.1',
        '--port', String(mcpPort), '--output-dir', output, '--codegen', 'none',
        '--no-webmcp', '--idle-timeout', '0'
      ], { stdio: 'ignore' });
      await waitFor(async () => (await fetch(mcpEndpoint)).status);
    }
    const base = projectDirectory => ({
      runtimeDirectory, stateDirectory, projectDirectory, chromeEndpoint, mcpEndpoint
    });
    const open = project => launchOperation({ ...base(project), operation: 'open_task' });
    const page = (project, task, action, extra = {}) => launchOperation({
      ...base(project), operation: 'page', taskId: task.taskId,
      request: { targetId: task.targetId, action, ...extra }
    });
    await start('first');
    const initial = [];
    for (const project of projects) {
      const result = await open(project);
      assert.equal(result.ok, true, JSON.stringify(result));
      initial.push(result.value);
    }
    assert.equal((await page(projects[0], initial[0], 'navigate', { url: `${siteUrl}/set` })).ok, true);
    assert.equal((await page(projects[0], initial[0], 'navigate', { url: `${siteUrl}/check` })).ok, true);
    assert.equal((await page(projects[0], initial[0], 'inspect')).value.data.title, 'cookie-present');
    const firstState = await readOwnership(stateDirectory);
    const windowIds = [];
    for (let index = 0; index < projects.length; index++) {
      const owner = firstState.projects[await projectKey(projects[index])];
      windowIds.push(owner.windowId);
      const another = await open(projects[index]);
      assert.equal(another.ok, true, JSON.stringify(another));
      await withChromeCdp(runtimeDirectory, chromeEndpoint, async ({ send }) => {
        const info = await send('Browser.getWindowForTarget', { targetId: another.value.targetId });
        assert.equal(info.windowId, owner.windowId);
      });
      assert.equal((await page(projects[index], another.value, 'close')).ok, true);
      assert.equal((await page(projects[index], initial[index], 'close')).ok, true);
    }
    assert.notEqual(windowIds[0], windowIds[1]);
    await stop(server);
    server = undefined;
    await withChromeCdp(runtimeDirectory, chromeEndpoint, async ({ send }) => {
      for (let index = 0; index < projects.length; index++) {
        const owner = firstState.projects[await projectKey(projects[index])];
        assert.equal((await send('Browser.getWindowForTarget', { targetId: owner.anchorTargetId })).windowId,
          owner.windowId);
      }
    });
    process.kill(observerPid, 'SIGTERM');
    observerPid = undefined;
    const exited = new Promise(resolve => browser.once('exit', (code, signal) => resolve({ code, signal })));
    await withChromeCdp(runtimeDirectory, chromeEndpoint, async ({ send }) => send('Browser.close'));
    assert.deepEqual(await exited, { code: 0, signal: null });
    browser = undefined;
    await fs.unlink(path.join(profile, 'DevToolsActivePort'));
    await start('second');
    const reopened = await open(projects[0]);
    assert.equal(reopened.ok, true, JSON.stringify(reopened));
    assert.equal((await page(projects[0], reopened.value, 'navigate', { url: `${siteUrl}/check` })).ok, true);
    const inspected = await page(projects[0], reopened.value, 'inspect');
    assert.equal(inspected.value.data.title, 'cookie-present');
    assert.equal((await page(projects[0], reopened.value, 'close')).ok, true);
  });

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGTERM');
  await exited;
}

test('real MCP bridge keeps two projects isolated across reconnects and target closure',
  { skip: !enabled, timeout: 60000 }, async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-real-bridge-'));
    const profile = path.join(directory, 'profile');
    const output = path.join(directory, 'output');
    const stateDirectory = path.join(directory, 'state');
    const projectA = path.join(directory, 'a');
    const projectB = path.join(directory, 'b');
    const projectC = path.join(directory, 'c');
    for (const dir of [profile, output, stateDirectory, projectA, projectB, projectC]) {
      await fs.mkdir(dir, { mode: 0o700 });
    }
    let browser;
    let server;
    let socket;
    let site;
    let observerPid;
    t.after(async () => {
      if (observerPid) {
        try {
          process.kill(observerPid, 'SIGTERM');
        } catch (error) {
          if (error.code !== 'ESRCH') throw error;
        }
      }
      if (socket) socket.close();
      await stop(server);
      await stop(browser);
      if (site) await new Promise((resolve, reject) => site.close(error => error ? reject(error) : resolve()));
      await fs.rm(directory, { recursive: true });
    });
    browser = spawn(chromePath, [
      '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--disable-popup-blocking', 'about:blank'
    ], { stdio: 'ignore' });
    const portText = await waitFor(async () =>
      (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
    const chromeEndpoint = `http://127.0.0.1:${portText}/`;
    const version = await (await fetch(new URL('/json/version', chromeEndpoint))).json();
    const runtimeRequire = createRequire(path.join(runtimeDirectory, 'package.json'));
    const WebSocket = runtimeRequire('ws');
    socket = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    const events = [];
    const lineage = new PopupLineage();
    const cdp = cdpClient(socket, event => {
      if (event.method === 'Target.targetCreated' && event.params.targetInfo.type === 'page') {
        const info = event.params.targetInfo;
        events.push(info);
        lineage.created(info.targetId, info.openerId);
      } else if (event.method === 'Target.targetDestroyed' && lineage.targets.has(event.params.targetId)) {
        lineage.destroyed(event.params.targetId);
      }
    });
    await cdp('Target.setDiscoverTargets', { discover: true });
    const browserId = await browserIdentity(chromeEndpoint);
    await writeOwnership(stateDirectory, { version: 1, browserId, projects: {} });
    const observerProcess = await launchPopupObserver(runtimeDirectory, stateDirectory, chromeEndpoint);
    assert.equal(observerProcess.started, true);
    observerPid = observerProcess.pid;
    async function createProject(title) {
      const anchor = await cdp('Target.createTarget', {
        url: `data:text/html,<title>${title}-anchor</title>`, newWindow: true
      });
      await waitFor(async () => (await cdp('Target.getTargets')).targetInfos
        .some(item => item.targetId === anchor.targetId && item.title === `${title}-anchor`));
      const { windowId } = await cdp('Browser.getWindowForTarget', { targetId: anchor.targetId });
      const { sessionId } = await cdp('Target.attachToTarget', { targetId: anchor.targetId, flatten: true });
      const opened = await cdp('Runtime.evaluate', {
        expression: "window.open('about:blank', '_blank')", userGesture: true
      }, sessionId);
      assert.equal(opened.exceptionDetails, undefined);
      const target = await waitFor(async () => (await cdp('Target.getTargets')).targetInfos
        .find(item => item.openerId === anchor.targetId));
      const popupWindow = await cdp('Browser.getWindowForTarget', { targetId: target.targetId });
      assert.equal(popupWindow.windowId, windowId);
      const { sessionId: taskSession } = await cdp('Target.attachToTarget', {
        targetId: target.targetId, flatten: true
      });
      await cdp('Runtime.evaluate', {
        expression: `document.title = ${JSON.stringify(title)}; document.body.textContent = ${JSON.stringify(`${title} body`)}`
      }, taskSession);
      return { windowId, anchorTargetId: anchor.targetId, targetId: target.targetId };
    }
    await withPopupObservation(runtimeDirectory, chromeEndpoint, async observer => {
      const a = await createProject('project-a');
      const b = await createProject('project-b');
      lineage.register(a.targetId, 'project-a', 'task-a');
      lineage.register(b.targetId, 'project-b', 'task-b');
      observer.register(a.targetId, 'project-a', 'task-a');
      observer.register(b.targetId, 'project-b', 'task-b');
      assert.notEqual(a.windowId, b.windowId);
      await writeOwnership(stateDirectory, {
        version: 1, browserId,
        projects: {
          [await projectKey(projectA)]: {
            windowId: a.windowId, anchorTargetId: a.anchorTargetId,
            taskTabs: { [a.targetId]: { taskId: 'task-a', windowId: a.windowId } }
          },
          [await projectKey(projectB)]: {
            windowId: b.windowId, anchorTargetId: b.anchorTargetId,
            taskTabs: { [b.targetId]: { taskId: 'task-b', windowId: b.windowId } }
          }
        }
      });
      await observerRequest(stateDirectory, browserId, 'register', {
        targetId: a.targetId, projectId: await projectKey(projectA), taskId: 'task-a'
      });
      await observerRequest(stateDirectory, browserId, 'register', {
        targetId: b.targetId, projectId: await projectKey(projectB), taskId: 'task-b'
      });
      const mcpPort = await freePort();
      const mcpEndpoint = `http://127.0.0.1:${mcpPort}/mcp`;
      async function startServer() {
        server = spawn(process.execPath, [
          mcpCli, '--cdp-endpoint', chromeEndpoint, '--host', '127.0.0.1',
          '--port', String(mcpPort), '--output-dir', output, '--codegen', 'none',
          '--no-webmcp', '--idle-timeout', '0'
        ], { stdio: 'ignore' });
        await waitFor(async () => {
          const response = await fetch(mcpEndpoint);
          return response.status;
        });
      }
      const input = (projectDirectory, taskId, targetId) => ({
        runtimeDirectory, stateDirectory, projectDirectory, chromeEndpoint, mcpEndpoint,
        operation: 'page', taskId, request: { targetId, action: 'inspect' }
      });
      await startServer();
      const [resultA, resultB] = await Promise.all([
        launchOperation(input(projectA, 'task-a', a.targetId)),
        launchOperation(input(projectB, 'task-b', b.targetId))
      ]);
      assert.equal(resultA.ok, true);
      assert.equal(resultA.value.data.title, 'project-a');
      assert.doesNotMatch(JSON.stringify(resultA), /project-b/);
      assert.equal(resultB.ok, true);
      assert.equal(resultB.value.data.title, 'project-b');
      assert.equal((await launchOperation(input(projectA, 'task-a', b.targetId))).code, 'OWNERSHIP_UNAVAILABLE');
      const taskInput = projectDirectory => ({
        runtimeDirectory, stateDirectory, projectDirectory, chromeEndpoint, mcpEndpoint, operation: 'open_task'
      });
      const nextTask = await launchOperation(taskInput(projectA));
      assert.equal(nextTask.ok, true, JSON.stringify(nextTask));
      lineage.register(nextTask.value.targetId, 'project-a', nextTask.value.taskId);
      observer.register(nextTask.value.targetId, 'project-a', nextTask.value.taskId);
      assert.equal((await cdp('Browser.getWindowForTarget', {
        targetId: nextTask.value.targetId
      })).windowId, a.windowId);
      let markBusy;
      const busyStarted = new Promise(resolve => { markBusy = resolve; });
      site = http.createServer((request, response) => {
        response.writeHead(200, { 'content-type': 'text/html' });
        if (request.url === '/started') {
          markBusy();
          response.end('started');
        } else if (request.url === '/popup' || request.url === '/orphan' || request.url === '/link-popup') {
          response.end('<title>task popup</title><body>popup content</body>');
        } else if (request.url === '/intermediate') {
          response.end(`<script>
            window.open('/orphan', '_blank', 'popup,width=400,height=400');
            window.close();
          </script>`);
        } else {
          response.end(`<button onclick="window.open('/popup', '_blank', 'popup,width=400,height=400')">Open</button>
             <button id="delayed" onclick="setTimeout(() => window.open('/popup', '_blank', 'popup,width=400,height=400'), 2500)">Later</button>
             <button id="chain" onclick="setTimeout(() => window.open('/intermediate', '_blank', 'popup,width=400,height=400'), 2500)">Chain</button>
             <button id="no-opener" onclick="window.open('/popup', '_blank', 'noopener,popup,width=400,height=400')">No opener</button>
             <a id="link" target="_blank" rel="noopener" href="/link-popup">Open link</a>
             <button id="busy" onclick="fetch('/started'); const end = Date.now() + 2000; while (Date.now() &lt; end) {}">Busy</button>`);
        }
      });
      await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
      const pageRequest = input(projectA, nextTask.value.taskId, nextTask.value.targetId);
      pageRequest.request = {
        targetId: nextTask.value.targetId, action: 'navigate',
        url: `http://127.0.0.1:${site.address().port}/`
      };
      assert.equal((await launchOperation(pageRequest)).ok, true);
      pageRequest.request = { targetId: nextTask.value.targetId, action: 'click', selector: 'button:first-child' };
      const popupResult = await launchOperation(pageRequest);
      assert.equal(popupResult.ok, true, JSON.stringify(popupResult));
      assert.equal(popupResult.value.discovered.length, 1);
      const popup = popupResult.value.discovered[0];
      assert.notEqual(popup.windowId, a.windowId);
      const popupInput = input(projectA, nextTask.value.taskId, popup.targetId);
      assert.equal((await launchOperation(popupInput)).value.data.title, 'task popup');
      assert.equal((await launchOperation(input(projectB, 'task-b', popup.targetId))).code, 'OWNERSHIP_UNAVAILABLE');
      const retainedResult = await launchOperation(pageRequest);
      assert.equal(retainedResult.ok, true, JSON.stringify(retainedResult));
      assert.equal(retainedResult.value.discovered.length, 1);
      const retainedPopup = retainedResult.value.discovered[0];
      popupInput.request.action = 'close';
      assert.equal((await launchOperation(popupInput)).ok, true);
      const retainedInput = input(projectA, nextTask.value.taskId, retainedPopup.targetId);
      assert.equal((await launchOperation(retainedInput)).value.data.title, 'task popup');
      retainedInput.request.action = 'close';
      assert.equal((await launchOperation(retainedInput)).ok, true);
      pageRequest.request.selector = '#delayed';
      const scheduled = await launchOperation(pageRequest);
      assert.equal(scheduled.ok, true);
      assert.deepEqual(scheduled.value.discovered, []);
      await sleep(3000);
      const delayedEvent = await waitFor(() => events.find(item =>
        item.openerId === nextTask.value.targetId &&
        item.targetId !== nextTask.value.targetId && item.targetId !== popup.targetId &&
        item.targetId !== retainedPopup.targetId));
      assert.deepEqual(lineage.owner(delayedEvent.targetId),
        { projectId: 'project-a', taskId: nextTask.value.taskId });
      assert.ok((await observer.snapshot()).targets.some(target =>
        target.targetId === delayedEvent.targetId && target.projectId === 'project-a' &&
        target.taskId === nextTask.value.taskId));
      const discoveredByService = await launchOperation({
        runtimeDirectory, stateDirectory, projectDirectory: projectA, chromeEndpoint, mcpEndpoint,
        operation: 'list_task', taskId: nextTask.value.taskId
      });
      assert.ok(discoveredByService.value.targets.includes(delayedEvent.targetId));
      pageRequest.request.action = 'inspect';
      const delayed = await launchOperation(pageRequest);
      assert.equal(delayed.ok, true, JSON.stringify(delayed));
      assert.equal(delayed.value.discovered.length, 0);
      const delayedInput = input(projectA, nextTask.value.taskId, delayedEvent.targetId);
      delayedInput.request.action = 'close';
      assert.equal((await launchOperation(delayedInput)).ok, true);
      pageRequest.request = { targetId: nextTask.value.targetId, action: 'click', selector: '#chain' };
      const chained = await launchOperation(pageRequest);
      assert.equal(chained.ok, true);
      assert.deepEqual(chained.value.discovered, []);
      const orphan = await waitFor(async () => (await cdp('Target.getTargets')).targetInfos
        .find(item => item.url.endsWith('/orphan')));
      const orphanEvent = await waitFor(() => events.find(item => item.targetId === orphan.targetId));
      const intermediateEvent = events.find(item => item.targetId === orphanEvent.openerId);
      assert.ok(intermediateEvent, 'observer must receive the intermediate opener before the nested popup');
      assert.equal(intermediateEvent.openerId, nextTask.value.targetId);
      assert.deepEqual(lineage.owner(orphan.targetId),
        { projectId: 'project-a', taskId: nextTask.value.taskId });
      assert.ok((await observer.snapshot()).targets.some(target =>
        target.targetId === orphan.targetId && target.taskId === nextTask.value.taskId));
      pageRequest.request.action = 'inspect';
      const afterChain = await launchOperation(pageRequest);
      assert.equal(afterChain.ok, true);
      assert.equal(afterChain.value.discovered.length, 0);
      const orphanInput = input(projectA, nextTask.value.taskId, orphan.targetId);
      orphanInput.request.action = 'close';
      assert.equal((await launchOperation(orphanInput)).ok, true);
      pageRequest.request = { targetId: nextTask.value.targetId, action: 'click', selector: '#no-opener' };
      const isolatedPopup = await launchOperation(pageRequest);
      assert.equal(isolatedPopup.ok, true, JSON.stringify(isolatedPopup));
      const isolatedTarget = await waitFor(async () => (await cdp('Target.getTargets')).targetInfos
        .find(item => item.url.endsWith('/popup')));
      pageRequest.request.action = 'inspect';
      const isolatedSweep = await launchOperation(pageRequest);
      assert.equal(isolatedSweep.ok, true);
      assert.equal(isolatedSweep.ok, true);
      const isolatedInput = input(projectA, nextTask.value.taskId, isolatedTarget.targetId);
      isolatedInput.request.action = 'close';
      assert.equal((await launchOperation(isolatedInput)).ok, true);
      pageRequest.request = { targetId: nextTask.value.targetId, action: 'click', selector: '#link' };
      const linkResult = await launchOperation(pageRequest);
      assert.equal(linkResult.ok, true, JSON.stringify(linkResult));
      const linkTarget = await waitFor(async () => (await cdp('Target.getTargets')).targetInfos
        .find(item => item.url.endsWith('/link-popup')));
      const linkEvent = await waitFor(() => events.find(item => item.targetId === linkTarget.targetId));
      assert.equal(linkEvent.openerId, nextTask.value.targetId, 'noopener link must preserve a CDP opener');
      pageRequest.request.action = 'inspect';
      const linkSweep = await launchOperation(pageRequest);
      assert.equal(linkSweep.ok, true);
      const linkInput = input(projectA, nextTask.value.taskId, linkTarget.targetId);
      linkInput.request.action = 'close';
      assert.equal((await launchOperation(linkInput)).ok, true);
      const cleanupRequest = input(projectA, nextTask.value.taskId, nextTask.value.targetId);
      cleanupRequest.request.action = 'close';
      const cleaned = await launchOperation(cleanupRequest);
      assert.deepEqual(cleaned, { ok: true, value: { data: { closed: true }, discovered: [] } });
      assert.equal((await cdp('Browser.getWindowForTarget', { targetId: a.anchorTargetId })).windowId, a.windowId);
      assert.equal((await cdp('Browser.getWindowForTarget', { targetId: b.targetId })).windowId, b.windowId);
      const newProject = await launchOperation(taskInput(projectC));
      assert.equal(newProject.ok, true, JSON.stringify(newProject));
      const state = await readOwnership(stateDirectory);
      const c = state.projects[await projectKey(projectC)];
      assert.notEqual(c.windowId, a.windowId);
      assert.notEqual(c.windowId, b.windowId);
      assert.equal((await cdp('Browser.getWindowForTarget', { targetId: newProject.value.targetId })).windowId, c.windowId);
      assert.equal((await launchOperation(input(projectC, newProject.value.taskId, newProject.value.targetId))).ok, true);
      await stop(server);
      await startServer();
      assert.equal((await launchOperation(input(projectB, 'task-b', b.targetId))).value.data.title, 'project-b');
      await cdp('Target.closeTarget', { targetId: a.targetId });
      const closed = await launchOperation(input(projectA, 'task-a', a.targetId));
      assert.deepEqual(closed, { ok: false, code: 'OWNERSHIP_UNAVAILABLE' });
      assert.equal((await launchOperation(input(projectB, 'task-b', b.targetId))).value.data.title, 'project-b');
      assert.equal((await cdp('Browser.getWindowForTarget', { targetId: a.anchorTargetId })).windowId, a.windowId);
      assert.equal((await cdp('Browser.getWindowForTarget', { targetId: b.anchorTargetId })).windowId, b.windowId);
      const busy = input(projectB, 'task-b', b.targetId);
      busy.request = { targetId: b.targetId, action: 'navigate', url: `http://127.0.0.1:${site.address().port}/` };
      assert.equal((await launchOperation(busy)).ok, true);
      busy.request = { targetId: b.targetId, action: 'click', selector: '#busy' };
      const inFlight = launchOperation(busy);
      let timeout;
      try {
        await Promise.race([busyStarted, new Promise((resolve, reject) => {
          timeout = setTimeout(() => reject(new Error('Busy action did not start')), 10000);
        })]);
      } finally {
        clearTimeout(timeout);
      }
      process.kill(observerPid, 'SIGKILL');
      observerPid = undefined;
      await waitFor(async () => {
        try {
          await observerRequest(stateDirectory, browserId, 'snapshot');
          return false;
        } catch (error) {
          if (!error.message.includes('observer is unavailable')) throw error;
          return true;
        }
      });
      assert.equal((await inFlight).code, 'OPERATION_UNCERTAIN');
      assert.ok((await fs.stat(path.join(stateDirectory, 'operation.lock'))).isDirectory());
      assert.equal((await cdp('Browser.getWindowForTarget', { targetId: b.anchorTargetId })).windowId, b.windowId);
    });
  });
