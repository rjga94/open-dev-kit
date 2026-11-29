'use strict';

const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { withCoordinationLock } = require('../../core/coordination-lock.cjs');
const { projectKey, readOwnership, writeOwnership } = require('../../core/ownership-state.cjs');
const { observerRequest } = require('../../core/popup-observer-client.cjs');
const { syncObservedOwnership } = require('../../core/observed-ownership.cjs');
const { withChromeCdp } = require('./cdp.cjs');

async function openProjectTask(runtimeDirectory, stateDirectory, projectDirectory, chromeEndpoint) {
  const project = await projectKey(projectDirectory);
  return withCoordinationLock(stateDirectory, lock =>
    withChromeCdp(runtimeDirectory, chromeEndpoint, async ({ browserId, send }) => {
      let state = await readOwnership(stateDirectory);
      if (!state || state.browserId !== browserId) {
        throw new Error('Browser ownership state is absent or belongs to a different browser');
      }
      state = await syncObservedOwnership(stateDirectory, state);
      let owner = state.projects[project];
      const { targetInfos } = await send('Target.getTargets');
      const pages = targetInfos.filter(target => target.type === 'page');
      if (owner) {
        const anchor = pages.find(target => target.targetId === owner.anchorTargetId);
        if (anchor) {
          const currentWindow = await send('Browser.getWindowForTarget', { targetId: anchor.targetId });
          if (currentWindow.windowId !== owner.windowId) {
            throw new Error('Project main window ownership cannot be verified');
          }
        } else {
          for (const target of pages) {
            const currentWindow = await send('Browser.getWindowForTarget', { targetId: target.targetId });
            if (currentWindow.windowId === owner.windowId) {
              throw new Error('Project main window exists but its neutral tab cannot be verified');
            }
            const recorded = owner.taskTabs[target.targetId];
            if (recorded && recorded.windowId !== currentWindow.windowId) {
              throw new Error('A task tab has moved to an unverified window');
            }
          }
          for (const target of Object.keys(owner.taskTabs)) {
            if (!pages.some(page => page.targetId === target)) delete owner.taskTabs[target];
          }
          owner = null;
        }
      }
      if (!owner) {
        lock.markUncertain();
        const created = await send('Target.createTarget', { url: 'about:blank', newWindow: true });
        const { windowId } = await send('Browser.getWindowForTarget', { targetId: created.targetId });
        const old = state.projects[project];
        owner = {
          windowId, anchorTargetId: created.targetId,
          taskTabs: old ? old.taskTabs : {}
        };
        state.projects[project] = owner;
        await writeOwnership(stateDirectory, state);
        lock.markSettled();
      }

      const taskId = randomUUID();
      const marker = `about:blank#odk-${randomUUID()}`;
      const { sessionId } = await send('Target.attachToTarget', {
        targetId: owner.anchorTargetId, flatten: true
      });
      lock.markUncertain();
      const opened = await send('Runtime.evaluate', {
        expression: `window.open(${JSON.stringify(marker)}, '_blank')`, userGesture: true
      }, sessionId);
      if (opened.exceptionDetails || opened.result?.subtype === 'null') {
        throw new Error('Chrome could not open a task tab');
      }
      let target;
      for (let i = 0; i < 100; i++) {
        const current = await send('Target.getTargets');
        target = current.targetInfos.find(item =>
          item.type === 'page' && item.openerId === owner.anchorTargetId && item.url === marker);
        if (target) break;
        await sleep(50);
      }
      if (!target) throw new Error('Chrome did not identify the new task tab');
      const { windowId } = await send('Browser.getWindowForTarget', { targetId: target.targetId });
      if (windowId !== owner.windowId) throw new Error('Task tab opened outside its project window');
      owner.taskTabs[target.targetId] = { taskId, windowId };
      await writeOwnership(stateDirectory, state);
      await observerRequest(stateDirectory, browserId, 'register', {
        targetId: target.targetId, projectId: project, taskId
      });
      await syncObservedOwnership(stateDirectory, state);
      lock.markSettled();
      return { ok: true, value: { taskId, targetId: target.targetId } };
    })
  );
}

module.exports = { openProjectTask };
