'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { setTimeout: sleep } = require('node:timers/promises');
const { verifyProtectedDirectory } = require('./machine-storage.cjs');

async function withCoordinationLock(stateDirectory, operation, options = {}) {
  const timeoutMs = options.timeoutMs ?? 30000;
  const intervalMs = options.intervalMs ?? 100;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 ||
      !Number.isSafeInteger(intervalMs) || intervalMs <= 0) {
    throw new TypeError('Invalid coordination lock timeout or interval');
  }
  if (!path.isAbsolute(stateDirectory) || typeof operation !== 'function') {
    throw new TypeError('A machine-local state directory and operation are required');
  }
  await verifyProtectedDirectory(stateDirectory);

  const lockPath = path.join(stateDirectory, 'operation.lock');
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    try {
      await fs.mkdir(lockPath, { mode: 0o700 });
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (performance.now() >= deadline) {
        throw new Error(`Browser coordination is busy or has an abandoned lock: ${lockPath}`);
      }
      await sleep(Math.min(intervalMs, Math.max(1, deadline - performance.now())));
    }
  }

  let operationError;
  let operationFailed = false;
  let uncertain = false;
  const lock = {
    markUncertain() { uncertain = true; },
    markSettled() { uncertain = false; }
  };
  try {
    const result = await operation(lock);
    if (uncertain) {
      throw new Error('Browser operation returned without confirming settlement');
    }
    return result;
  } catch (error) {
    operationError = error;
    operationFailed = true;
    if (uncertain) {
      throw new AggregateError(
        [error], `Browser operation outcome is uncertain; coordination lock retained: ${lockPath}`
      );
    }
    throw error;
  } finally {
    if (!uncertain) {
      try {
        await fs.rmdir(lockPath);
      } catch (error) {
        if (operationFailed) {
          throw new AggregateError(
            [operationError, error], 'Browser operation and coordination lock release both failed'
          );
        }
        throw error;
      }
    }
  }
}

module.exports = { withCoordinationLock };
