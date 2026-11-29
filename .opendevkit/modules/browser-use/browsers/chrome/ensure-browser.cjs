'use strict';

const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { setTimeout: sleep } = require('node:timers/promises');
const { initializeMachineStorage, verifyProtectedDirectory } = require('../../core/machine-storage.cjs');
const { withCoordinationLock } = require('../../core/coordination-lock.cjs');
const { readOwnership, writeAtomicJson, writeOwnership } = require('../../core/ownership-state.cjs');
const { browserConnection } = require('./identity.cjs');
const { readChromeProfileLock } = require('./profile-lock.cjs');
const { launchPopupObserver } = require('./launch-popup-observer.cjs');

async function activePort(profile) {
  const contents = await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8');
  const [portText, browserPath] = contents.split('\n');
  const port = Number(portText);
  if (!/^[0-9]+$/.test(portText) || !Number.isSafeInteger(port) || port < 1 || port > 65535 ||
      !/^\/devtools\/browser\/[^/]+$/.test(browserPath)) {
    throw new Error('Chrome debugging endpoint is invalid');
  }
  const endpoint = `http://127.0.0.1:${port}/`;
  const connection = await browserConnection(endpoint);
  if (new URL(connection.websocketUrl).pathname !== browserPath) {
    throw new Error('Chrome debugging endpoint does not match the profile');
  }
  return { port, endpoint, browserId: connection.browserId };
}

function processIsAbsent(pid) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    if (error.code === 'ESRCH') return true;
    if (error.code === 'EPERM') return false;
    throw error;
  }
}

async function verifyStoppedObserver(stateDirectory, browserId) {
  const marker = path.join(stateDirectory, 'observer.lock');
  try {
    await verifyProtectedDirectory(marker);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const file = path.join(marker, 'service.json');
  const handle = await fs.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  let descriptor;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid()) {
      throw new Error('Browser observer descriptor is not protected');
    }
    descriptor = JSON.parse(await handle.readFile('utf8'));
  } finally {
    await handle.close();
  }
  if (!descriptor || descriptor.browserId !== browserId ||
      !Number.isSafeInteger(descriptor.pid) || descriptor.pid < 1 || descriptor.pid > 2147483647) {
    throw new Error('Previous browser observer identity cannot be verified');
  }
  const deadline = performance.now() + 5000;
  while (!processIsAbsent(descriptor.pid)) {
    if (performance.now() >= deadline) {
      throw new Error('Previous browser observer has not stopped');
    }
    await sleep(50);
  }
}

async function readActiveEpoch(stateDirectory) {
  let handle;
  try {
    handle = await fs.open(path.join(stateDirectory, 'active.json'),
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid()) {
      throw new Error('Active browser epoch is not protected');
    }
    const active = JSON.parse(await handle.readFile('utf8'));
    if (!active || active.version !== 1 ||
        typeof active.epoch !== 'string' ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(active.epoch)) {
      throw new Error('Active browser epoch is invalid');
    }
    return active.epoch;
  } finally {
    await handle.close();
  }
}

async function startChrome(chromePath, profile, previousBrowserId, headless) {
  await fs.access(chromePath, fs.constants.X_OK);
  const child = spawn(chromePath, [
    ...(headless ? ['--headless=new'] : []),
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--no-startup-window'
  ], { detached: true, stdio: 'ignore' });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  child.unref();
  const deadline = performance.now() + 15000;
  let lastError;
  while (performance.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error('Chrome exited before profile ownership was established');
    }
    const lock = await readChromeProfileLock(profile);
    if (lock.status === 'process-running' && lock.pid !== child.pid) {
      throw new Error('Another Chrome process owns the profile');
    }
    if (lock.status === 'foreign-host' || lock.status === 'process-inaccessible') {
      throw new Error('Chrome profile ownership cannot be verified');
    }
    if (lock.status === 'process-running' && lock.pid === child.pid) {
      try {
        const connection = await activePort(profile);
        if (connection.browserId !== previousBrowserId) return { ...connection, pid: child.pid };
        lastError = new Error('Chrome debugging endpoint still belongs to the previous browser');
      } catch (error) {
        lastError = error;
      }
    }
    await sleep(100);
  }
  throw new Error('Chrome profile owner or debugging endpoint could not be verified', { cause: lastError });
}

async function ensureChrome(projectDirectory, runtimeDirectory, chromePath, options = {}) {
  if (!path.isAbsolute(runtimeDirectory) || !path.isAbsolute(chromePath) ||
      (options.headless !== undefined && typeof options.headless !== 'boolean')) {
    throw new TypeError('Absolute runtime and Chrome paths are required');
  }
  const storage = await initializeMachineStorage(projectDirectory, options.homeDirectory);
  const connection = await withCoordinationLock(storage.state, async lock => {
    const active = await readActiveEpoch(storage.state);
    const epochs = path.join(storage.state, 'epochs');
    let activeDirectory;
    if (active) {
      await verifyProtectedDirectory(epochs);
      activeDirectory = path.join(epochs, active);
      await verifyProtectedDirectory(activeDirectory);
    }
    if (!active) {
      const profileLock = await readChromeProfileLock(storage.profile);
      if (profileLock.status !== 'missing' || (await fs.readdir(storage.profile)).length ||
          (await fs.readdir(storage.state)).some(name => name !== 'operation.lock')) {
        throw new Error('Existing browser profile or state has no verified owner');
      }
    }
    const startOrReuse = async () => {
      const state = activeDirectory && await readOwnership(activeDirectory);
      if (activeDirectory && !state) throw new Error('Active browser ownership state is unavailable');
      if (state) {
        if (!state.chrome) {
          throw new Error('Chrome profile ownership cannot be verified');
        }
        const profileLock = await readChromeProfileLock(storage.profile);
        const recordedProcessStopped =
          (profileLock.status === 'process-absent' && profileLock.pid === state.chrome.pid) ||
          (profileLock.status === 'missing' && processIsAbsent(state.chrome.pid));
        if (!recordedProcessStopped &&
            (profileLock.status !== 'process-running' || profileLock.pid !== state.chrome.pid)) {
          throw new Error('Chrome profile ownership cannot be verified');
        }
        if (profileLock.status === 'process-running') {
          const current = await activePort(storage.profile);
          if (current.port !== state.chrome.port || current.browserId !== state.browserId) {
            throw new Error('Chrome debugging endpoint does not match the recorded owner');
          }
          return { ...current, stateDirectory: activeDirectory };
        }
        await verifyStoppedObserver(activeDirectory, state.browserId);
      }
      try {
        await fs.access(chromePath, fs.constants.X_OK);
      } catch (error) {
        throw new Error('Chrome executable is unavailable', { cause: error });
      }
      lock.markUncertain();
      if (!active) await fs.mkdir(epochs, { mode: 0o700 });
      await verifyProtectedDirectory(epochs);
      const epoch = randomUUID();
      const stateDirectory = path.join(epochs, epoch);
      await fs.mkdir(stateDirectory, { mode: 0o700 });
      await verifyProtectedDirectory(stateDirectory);
      const started = await startChrome(chromePath, storage.profile, state?.browserId, options.headless);
      await writeOwnership(stateDirectory, {
        version: 1, browserId: started.browserId,
        chrome: { pid: started.pid, port: started.port }, projects: {}
      });
      await writeAtomicJson(storage.state, 'active.json', { version: 1, epoch });
      lock.markSettled();
      return { ...started, stateDirectory };
    };
    return activeDirectory ? withCoordinationLock(activeDirectory, startOrReuse) : startOrReuse();
  });
  await launchPopupObserver(runtimeDirectory, connection.stateDirectory, connection.endpoint);
  return {
    ...storage, stateDirectory: connection.stateDirectory,
    chromeEndpoint: connection.endpoint, browserId: connection.browserId
  };
}

module.exports = { ensureChrome };
