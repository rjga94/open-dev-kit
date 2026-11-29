'use strict';

const { validateOwnership, writeOwnership } = require('./ownership-state.cjs');
const { observerRequest } = require('./popup-observer-client.cjs');

async function syncObservedOwnership(stateDirectory, state, request = observerRequest) {
  const result = await request(stateDirectory, state.browserId, 'snapshot');
  if (!result || !Array.isArray(result.targets) || !Array.isArray(result.liveTargetIds) ||
      !result.liveTargetIds.every(targetId => typeof targetId === 'string' && targetId)) {
    throw new Error('Invalid popup observer snapshot');
  }
  const next = structuredClone(state);
  const live = new Set(result.liveTargetIds);
  const observed = new Set();
  let changed = false;
  for (const target of result.targets) {
    if (!target || typeof target.targetId !== 'string' || !target.targetId ||
        typeof target.projectId !== 'string' || typeof target.taskId !== 'string' || !target.taskId ||
        !Number.isSafeInteger(target.windowId) || target.windowId < 1 || !live.has(target.targetId) ||
        !Object.hasOwn(next.projects, target.projectId)) {
      throw new Error('Invalid popup observer ownership');
    }
    if (observed.has(target.targetId)) throw new Error('Duplicate popup observer ownership');
    observed.add(target.targetId);
    const tabs = next.projects[target.projectId].taskTabs;
    if (Object.hasOwn(tabs, target.targetId)) {
      const current = tabs[target.targetId];
      if (current.taskId !== target.taskId || current.windowId !== target.windowId) {
        throw new Error('Observed popup has conflicting ownership');
      }
    } else {
      Object.defineProperty(tabs, target.targetId, {
        value: { taskId: target.taskId, windowId: target.windowId },
        enumerable: true, writable: true, configurable: true
      });
      changed = true;
    }
  }
  for (const project of Object.values(next.projects)) {
    for (const targetId of Object.keys(project.taskTabs)) {
      if (!live.has(targetId)) {
        delete project.taskTabs[targetId];
        changed = true;
      } else if (!observed.has(targetId)) {
        throw new Error('Live task target is missing from popup observer ownership');
      }
    }
  }
  validateOwnership(next);
  if (changed) await writeOwnership(stateDirectory, next);
  return next;
}

module.exports = { syncObservedOwnership };
