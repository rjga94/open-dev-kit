'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { browserIdentity } = require('./identity.cjs');
const { observerRequest } = require('../../core/popup-observer-client.cjs');
const { readOwnership } = require('../../core/ownership-state.cjs');

async function launchPopupObserver(runtimeDirectory, stateDirectory, endpoint) {
  if (!path.isAbsolute(runtimeDirectory) || !path.isAbsolute(stateDirectory)) {
    throw new TypeError('Absolute observer runtime and state directories are required');
  }
  const browserId = await browserIdentity(endpoint);
  const state = await readOwnership(stateDirectory);
  if (!state || state.browserId !== browserId) throw new Error('Browser ownership state is unavailable');
  try {
    await observerRequest(stateDirectory, browserId, 'snapshot');
    return { browserId, started: false };
  } catch (error) {
    if (!error.message.includes('observer is unavailable')) throw error;
  }

  const marker = path.join(stateDirectory, 'observer.lock');
  let markerExists;
  try {
    await fs.lstat(marker);
    markerExists = true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    markerExists = false;
  }
  let child;
  let spawnFailure;
  if (!markerExists) {
    child = spawn(process.execPath, [path.join(__dirname, 'popup-observer-server.cjs')], {
      detached: true,
      stdio: 'ignore',
      env: {
        PATH: process.env.PATH,
        ODK_BROWSER_USE_RUNTIME_DIR: runtimeDirectory,
        ODK_BROWSER_USE_STATE_DIR: stateDirectory,
        ODK_BROWSER_USE_CHROME_CDP: endpoint
      }
    });
    child.unref();
    child.on('error', error => { spawnFailure = error; });
  }
  for (let i = 0; i < 200; i++) {
    if (spawnFailure) throw new Error('Browser popup observer could not start', { cause: spawnFailure });
    try {
      const snapshot = await observerRequest(stateDirectory, browserId, 'snapshot');
      const started = Boolean(child && child.pid === snapshot.pid && child.exitCode === null);
      return { browserId, started, ...(started ? { pid: child.pid } : {}) };
    } catch (error) {
      if (!error.message.includes('observer is unavailable')) throw error;
    }
    await sleep(50);
  }
  throw new Error('Browser popup observer is unavailable or has an abandoned ownership marker');
}

module.exports = { launchPopupObserver };
