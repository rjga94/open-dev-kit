'use strict';

const { randomBytes } = require('node:crypto');
const { withCoordinationLock } = require('./coordination-lock.cjs');
const { createGuardedPageCode, extractGuardedPageResult } = require('./guarded-page.cjs');

async function dispatchGuardedOperation(stateDirectory, prepare, invoke, options, finalize) {
  if (typeof prepare !== 'function' || typeof invoke !== 'function' ||
      (finalize !== undefined && typeof finalize !== 'function')) {
    throw new TypeError('A locked ownership lookup and an upstream MCP invocation are required');
  }
  return withCoordinationLock(stateDirectory, async lock => {
    const request = await prepare();
    const token = randomBytes(32).toString('hex');
    const code = createGuardedPageCode(request, token);
    lock.markUncertain();
    const response = await invoke(code);
    const result = extractGuardedPageResult(response, token);
    if (!result.ok && result.code !== 'TARGET_MISMATCH') {
      throw new Error('Guarded browser action failed after its outcome could have changed browser state');
    }
    if (result.ok && finalize) await finalize(result);
    lock.markSettled();
    return result;
  }, options);
}

module.exports = { dispatchGuardedOperation };
