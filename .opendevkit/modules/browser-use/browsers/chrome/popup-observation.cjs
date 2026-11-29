'use strict';

const { withChromeCdp } = require('./cdp.cjs');
const { PopupLineage } = require('./popup-lineage.cjs');

async function withPopupObservation(runtimeDirectory, endpoint, operation) {
  if (typeof operation !== 'function') throw new TypeError('An observer operation is required');
  const lineage = new PopupLineage();
  return withChromeCdp(runtimeDirectory, endpoint, async ({ browserId, send, closed }) => {
    await send('Target.setDiscoverTargets', { discover: true });
    const observer = {
      browserId,
      register(targetId, projectId, taskId) {
        lineage.register(targetId, projectId, taskId);
      },
      async snapshot() {
        const { targetInfos } = await send('Target.getTargets');
        if (!Array.isArray(targetInfos)) throw new Error('Chrome returned invalid target information');
        const live = new Set(targetInfos.filter(target => target.type === 'page')
          .map(target => target.targetId));
        const snapshot = [];
        for (const { targetId, owner } of lineage.activeTargets()) {
          if (!live.has(targetId)) continue;
          const { windowId } = await send('Browser.getWindowForTarget', { targetId });
          if (!Number.isSafeInteger(windowId) || windowId < 1) {
            throw new Error('Chrome returned an invalid popup window');
          }
          snapshot.push({ targetId, windowId, ...owner });
        }
        return { targets: snapshot, liveTargetIds: [...live] };
      }
    };
    return Promise.race([
      Promise.resolve().then(() => operation(observer)),
      closed.then(error => { throw error; })
    ]);
  }, event => {
    if (event.method === 'Target.targetCreated' && event.params?.targetInfo?.type === 'page') {
      const { targetId, openerId } = event.params.targetInfo;
      lineage.created(targetId, openerId);
    } else if (event.method === 'Target.targetDestroyed' && lineage.targets.has(event.params?.targetId)) {
      lineage.destroyed(event.params.targetId);
    }
  });
}

module.exports = { withPopupObservation };
