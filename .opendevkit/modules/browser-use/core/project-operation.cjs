'use strict';

const { dispatchGuardedOperation } = require('./guarded-dispatch.cjs');
const { withCoordinationLock } = require('./coordination-lock.cjs');
const { projectKey, readOwnership, writeOwnership } = require('./ownership-state.cjs');
const { observerRequest } = require('./popup-observer-client.cjs');
const { syncObservedOwnership } = require('./observed-ownership.cjs');

async function listProjectTaskTargets(stateDirectory, projectDirectory, identifyBrowser, taskId,
  requestObserver = observerRequest) {
  if (typeof identifyBrowser !== 'function' || typeof taskId !== 'string' || !taskId) {
    throw new TypeError('A verified browser and task are required');
  }
  const project = await projectKey(projectDirectory);
  return withCoordinationLock(stateDirectory, async () => {
    const browserId = await identifyBrowser();
    let state = await readOwnership(stateDirectory);
    if (!state || state.browserId !== browserId) {
      throw new Error('Browser ownership state is absent or belongs to a different browser');
    }
    state = await syncObservedOwnership(stateDirectory, state, requestObserver);
    const owner = state.projects[project];
    if (!owner) throw new Error('Project browser window ownership is not established');
    return {
      ok: true,
      value: {
        targets: Object.entries(owner.taskTabs)
          .filter(([, tab]) => tab.taskId === taskId)
          .map(([targetId]) => targetId)
      }
    };
  });
}

async function dispatchProjectOperation(stateDirectory, projectDirectory, identifyBrowser, taskId, request, invoke,
  options, requestObserver = observerRequest) {
  if (typeof identifyBrowser !== 'function' || typeof taskId !== 'string' || !taskId ||
      !request || typeof request.targetId !== 'string' || !request.targetId) {
    throw new TypeError('A verified browser, task, and target are required');
  }
  const project = await projectKey(projectDirectory);
  let state;
  let owner;
  return dispatchGuardedOperation(stateDirectory, async () => {
    const browserId = await identifyBrowser();
    state = await readOwnership(stateDirectory);
    if (!state || state.browserId !== browserId) {
      throw new Error('Browser ownership state is absent or belongs to a different browser');
    }
    state = await syncObservedOwnership(stateDirectory, state, requestObserver);
    owner = state.projects[project];
    if (!owner) throw new Error('Project browser window ownership is not established');
    const tab = Object.hasOwn(owner.taskTabs, request.targetId) && owner.taskTabs[request.targetId];
    if (!tab || tab.taskId !== taskId) {
      throw new Error('Browser target is not owned by this project task');
    }
    return {
      ...request, windowId: tab.windowId,
      anchorTargetId: owner.anchorTargetId, mainWindowId: owner.windowId,
      knownTaskTargets: Object.entries(owner.taskTabs)
        .filter(([, owned]) => owned.taskId === taskId)
        .map(([target]) => target)
    };
  }, invoke, options, async result => {
    const payload = result.value;
    if (!payload || typeof payload !== 'object' ||
        !Object.hasOwn(payload, 'data') || !Array.isArray(payload.discovered)) {
      throw new Error('Guarded browser operation returned invalid task ownership data');
    }
    let changed = false;
    for (const target of payload.discovered) {
      if (!target || typeof target.targetId !== 'string' || !target.targetId ||
          !Number.isSafeInteger(target.windowId) || target.windowId < 1) {
        throw new Error('Guarded browser operation returned invalid task ownership data');
      }
      if (Object.hasOwn(owner.taskTabs, target.targetId)) {
        const existing = owner.taskTabs[target.targetId];
        if (existing.taskId !== taskId || existing.windowId !== target.windowId) {
          throw new Error('A discovered browser target has conflicting ownership');
        }
        continue;
      }
      Object.defineProperty(owner.taskTabs, target.targetId, {
        value: { taskId, windowId: target.windowId }, enumerable: true, writable: true, configurable: true
      });
      changed = true;
    }
    if (request.action === 'close') {
      delete owner.taskTabs[request.targetId];
      changed = true;
    }
    if (changed) await writeOwnership(stateDirectory, state);
    await syncObservedOwnership(stateDirectory, state, requestObserver);
  });
}

module.exports = { dispatchProjectOperation, listProjectTaskTargets };
