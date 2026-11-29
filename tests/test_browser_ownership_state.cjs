'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  projectKey, readOwnership, writeOwnership
} = require('../.opendevkit/modules/browser-use/core/ownership-state.cjs');
const {
  dispatchProjectOperation, listProjectTaskTargets
} = require('../.opendevkit/modules/browser-use/core/project-operation.cjs');
const { syncObservedOwnership } = require('../.opendevkit/modules/browser-use/core/observed-ownership.cjs');
const emptyObserver = async directory => {
  const state = await readOwnership(directory);
  const targets = Object.entries(state.projects).flatMap(([projectId, project]) =>
    Object.entries(project.taskTabs).map(([targetId, tab]) => ({ targetId, projectId, ...tab })));
  return { targets, liveTargetIds: targets.map(target => target.targetId) };
};

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-ownership-test-'));
  t.after(() => fs.rm(directory, { recursive: true }));
  return directory;
}

test('canonical project identities distinguish projects but reuse symlinked paths', async t => {
  const directory = await fixture(t);
  const a = path.join(directory, 'a');
  const b = path.join(directory, 'b');
  const alias = path.join(directory, 'alias');
  await fs.mkdir(a);
  await fs.mkdir(b);
  await fs.symlink(a, alias, 'dir');
  assert.equal(await projectKey(a), await projectKey(alias));
  assert.notEqual(await projectKey(a), await projectKey(b));
});

test('persists and restores distinct project windows and task tabs', async t => {
  const directory = await fixture(t);
  const state = {
    version: 1,
    browserId: 'browser-instance',
    projects: {
      ['a'.repeat(64)]: {
        windowId: 1, anchorTargetId: 'anchor-a',
        taskTabs: { 'tab-a': { taskId: 'task-a', windowId: 1 }, 'popup-a': { taskId: 'task-a', windowId: 3 } }
      },
      ['b'.repeat(64)]: {
        windowId: 2, anchorTargetId: 'anchor-b', taskTabs: { 'tab-b': { taskId: 'task-b', windowId: 2 } }
      }
    }
  };
  assert.equal(await readOwnership(directory), null);
  await writeOwnership(directory, state);
  assert.deepEqual(await readOwnership(directory), state);
  assert.equal((await fs.stat(path.join(directory, 'ownership.json'))).mode & 0o077, 0);
});

test('rejects conflicting windows and targets without replacing existing state', async t => {
  const directory = await fixture(t);
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);
  const state = {
    version: 1, browserId: 'browser-instance',
    projects: {
      [a]: { windowId: 1, anchorTargetId: 'a', taskTabs: {} },
      [b]: { windowId: 2, anchorTargetId: 'b', taskTabs: {} }
    }
  };
  await writeOwnership(directory, state);
  const conflict = structuredClone(state);
  conflict.projects[b].windowId = 1;
  await assert.rejects(writeOwnership(directory, conflict), /conflicting ownership/);
  conflict.projects[b].windowId = 2;
  conflict.projects[b].taskTabs.a = { taskId: 'task', windowId: 2 };
  await assert.rejects(writeOwnership(directory, conflict), /conflicting ownership/);
  delete conflict.projects[b].taskTabs.a;
  conflict.projects[b].taskTabs.other = { taskId: 'task', windowId: 1 };
  await assert.rejects(writeOwnership(directory, conflict), /conflicting ownership/);
  assert.deepEqual(await readOwnership(directory), state);
});

test('fails closed on malformed or invalid stored ownership', async t => {
  const directory = await fixture(t);
  const file = path.join(directory, 'ownership.json');
  await fs.writeFile(file, '{invalid');
  await assert.rejects(readOwnership(directory), /not valid JSON/);
  await fs.writeFile(file, JSON.stringify({ version: 1, browserId: '', projects: {} }));
  await assert.rejects(readOwnership(directory), /Invalid browser ownership state/);
});

test('dispatches only task-owned targets and uses their recorded window', async t => {
  const directory = await fixture(t);
  const a = path.join(directory, 'project-a');
  const b = path.join(directory, 'project-b');
  const stateDirectory = path.join(directory, 'state');
  await fs.mkdir(a);
  await fs.mkdir(b);
  await fs.mkdir(stateDirectory, { mode: 0o700 });
  const keyA = await projectKey(a);
  const keyB = await projectKey(b);
  await writeOwnership(stateDirectory, {
    version: 1, browserId: 'browser-instance',
    projects: {
      [keyA]: { windowId: 1, anchorTargetId: 'anchor-a',
        taskTabs: { 'tab-a': { taskId: 'task-a', windowId: 1 } } },
      [keyB]: { windowId: 2, anchorTargetId: 'anchor-b',
        taskTabs: { 'tab-b': { taskId: 'task-b', windowId: 2 } } }
    }
  });
  const request = { targetId: 'tab-a', windowId: 2, action: 'inspect' };
  const result = await dispatchProjectOperation(stateDirectory, a, async () => 'browser-instance', 'task-a',
    request, async code => {
      assert.match(code, /"targetId":"tab-a","windowId":1/);
      const token = code.match(/token: "([a-f0-9]{64})"/)[1];
      return { content: [{ type: 'text', text: `### Result\n${JSON.stringify({
        token, ok: true, value: { data: 'project A', discovered: [] }
      })}` }] };
    }, undefined, emptyObserver);
  assert.deepEqual(result, { ok: true, value: { data: 'project A', discovered: [] } });
  const never = () => assert.fail('must not dispatch');
  await assert.rejects(dispatchProjectOperation(stateDirectory, a, async () => 'browser-instance', 'task-a',
    { targetId: 'tab-b', action: 'inspect' }, never, undefined, emptyObserver), /not owned/);
  await assert.rejects(dispatchProjectOperation(stateDirectory, a, async () => 'browser-instance', 'task-b',
    request, never, undefined, emptyObserver), /not owned/);
  await assert.rejects(dispatchProjectOperation(stateDirectory, a, async () => 'other-browser', 'task-a',
    request, never, undefined, emptyObserver), /different browser/);
  const closed = await dispatchProjectOperation(stateDirectory, a, async () => 'browser-instance', 'task-a',
    { targetId: 'tab-a', action: 'close' }, async code => {
      const token = code.match(/token: "([a-f0-9]{64})"/)[1];
      return { content: [{ type: 'text', text: `### Result\n${JSON.stringify({
        token, ok: true, value: { data: { closed: true }, discovered: [] }
      })}` }] };
    }, undefined, emptyObserver);
  assert.equal(closed.ok, true);
  const state = await readOwnership(stateDirectory);
  assert.deepEqual(state.projects[keyA].taskTabs, {});
  assert.ok(state.projects[keyB].taskTabs['tab-b']);
});

test('records discovered popups for their task and rejects conflicting project ownership', async t => {
  const directory = await fixture(t);
  const a = path.join(directory, 'project-a');
  const b = path.join(directory, 'project-b');
  const stateDirectory = path.join(directory, 'state');
  await fs.mkdir(a);
  await fs.mkdir(b);
  await fs.mkdir(stateDirectory, { mode: 0o700 });
  const keyA = await projectKey(a);
  const keyB = await projectKey(b);
  await writeOwnership(stateDirectory, {
    version: 1, browserId: 'browser-instance',
    projects: {
      [keyA]: { windowId: 1, anchorTargetId: 'anchor-a',
        taskTabs: { 'tab-a': { taskId: 'task-a', windowId: 1 } } },
      [keyB]: { windowId: 2, anchorTargetId: 'anchor-b',
        taskTabs: { 'tab-b': { taskId: 'task-b', windowId: 2 } } }
    }
  });
  const response = discovered => async code => {
    const token = code.match(/token: "([a-f0-9]{64})"/)[1];
    return { content: [{ type: 'text', text: `### Result\n${JSON.stringify({
      token, ok: true, value: { data: {}, discovered }
    })}` }] };
  };
  const dispatch = discovered => dispatchProjectOperation(
    stateDirectory, a, async () => 'browser-instance', 'task-a',
    { targetId: 'tab-a', action: 'inspect' }, response(discovered), undefined, emptyObserver
  );
  assert.equal((await dispatch([{ targetId: 'popup-a', windowId: 3 }])).ok, true);
  const state = await readOwnership(stateDirectory);
  assert.deepEqual(state.projects[keyA].taskTabs['popup-a'], { taskId: 'task-a', windowId: 3 });
  assert.deepEqual(await listProjectTaskTargets(stateDirectory, a, async () => 'browser-instance', 'task-a', emptyObserver),
    { ok: true, value: { targets: ['tab-a', 'popup-a'] } });
  assert.deepEqual(await listProjectTaskTargets(stateDirectory, b, async () => 'browser-instance', 'task-a', emptyObserver),
    { ok: true, value: { targets: [] } });
  await assert.rejects(listProjectTaskTargets(stateDirectory, a, async () => 'other-browser', 'task-a'),
    /different browser/);
  await assert.rejects(dispatch([{ targetId: 'tab-b', windowId: 2 }]), /coordination lock retained/);
  assert.deepEqual(await readOwnership(stateDirectory), state);
  assert.ok((await fs.stat(path.join(stateDirectory, 'operation.lock'))).isDirectory());
});

test('persists observed popup ownership and rejects conflicts without changing state', async t => {
  const directory = await fixture(t);
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);
  const state = {
    version: 1, browserId: 'browser-instance',
    projects: {
      [a]: { windowId: 1, anchorTargetId: 'anchor-a',
        taskTabs: { 'tab-a': { taskId: 'task-a', windowId: 1 } } },
      [b]: { windowId: 2, anchorTargetId: 'anchor-b',
        taskTabs: { 'tab-b': { taskId: 'task-b', windowId: 2 } } }
    }
  };
  await writeOwnership(directory, state);
  const roots = [
    { targetId: 'tab-a', windowId: 1, projectId: a, taskId: 'task-a' },
    { targetId: 'tab-b', windowId: 2, projectId: b, taskId: 'task-b' }
  ];
  const snapshot = targets => async () => ({
    targets: [...roots, ...targets],
    liveTargetIds: [...roots, ...targets].map(target => target.targetId)
  });
  const updated = await syncObservedOwnership(directory, state, snapshot([
    { targetId: 'popup-a', windowId: 3, projectId: a, taskId: 'task-a' }
  ]));
  assert.deepEqual((await readOwnership(directory)).projects[a].taskTabs['popup-a'],
    { taskId: 'task-a', windowId: 3 });
  await assert.rejects(syncObservedOwnership(directory, updated, snapshot([
    { targetId: 'foreign', windowId: 2, projectId: a, taskId: 'task-a' }
  ])), /conflicting ownership/);
  assert.deepEqual(await readOwnership(directory), updated);
  await assert.rejects(syncObservedOwnership(directory, updated, async () => {
    throw new Error('observer disconnected');
  }), /observer disconnected/);
  const popup = { targetId: 'popup-a', windowId: 3, projectId: a, taskId: 'task-a' };
  await assert.rejects(syncObservedOwnership(directory, updated, async () => ({
    targets: [roots[1], popup], liveTargetIds: ['tab-a', 'tab-b', 'popup-a']
  })), /missing from popup observer ownership/);
  const afterClose = await syncObservedOwnership(directory, updated, async () => ({
    targets: [roots[1], popup], liveTargetIds: ['tab-b', 'popup-a']
  }));
  assert.equal(Object.hasOwn(afterClose.projects[a].taskTabs, 'tab-a'), false);
  assert.ok(afterClose.projects[a].taskTabs['popup-a']);
});

test('blocks before dispatch or retains the lock if the observer fails during an action', async t => {
  const directory = await fixture(t);
  const project = path.join(directory, 'project');
  const stateDirectory = path.join(directory, 'state');
  await fs.mkdir(project);
  await fs.mkdir(stateDirectory, { mode: 0o700 });
  await writeOwnership(stateDirectory, {
    version: 1, browserId: 'browser-instance',
    projects: { [await projectKey(project)]: {
      windowId: 1, anchorTargetId: 'anchor',
      taskTabs: { tab: { taskId: 'task', windowId: 1 } }
    } }
  });
  const failure = async () => { throw new Error('observer disconnected'); };
  const request = { targetId: 'tab', action: 'inspect' };
  await assert.rejects(dispatchProjectOperation(stateDirectory, project, async () => 'browser-instance', 'task',
    request, () => assert.fail('must not dispatch'), undefined, failure), /observer disconnected/);
  let calls = 0;
  const interrupted = async () => {
    if (++calls === 1) return emptyObserver(stateDirectory);
    return failure();
  };
  await assert.rejects(dispatchProjectOperation(stateDirectory, project, async () => 'browser-instance', 'task',
    request, async code => {
      const token = code.match(/token: "([a-f0-9]{64})"/)[1];
      return { content: [{ type: 'text', text: `### Result\n${JSON.stringify({
        token, ok: true, value: { data: {}, discovered: [] }
      })}` }] };
    }, undefined, interrupted), /coordination lock retained/);
  assert.ok((await fs.stat(path.join(stateDirectory, 'operation.lock'))).isDirectory());
});
