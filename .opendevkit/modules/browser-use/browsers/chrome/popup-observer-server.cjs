'use strict';

const { randomBytes, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');
const { withCoordinationLock } = require('../../core/coordination-lock.cjs');
const { verifyProtectedDirectory } = require('../../core/machine-storage.cjs');
const { readOwnership } = require('../../core/ownership-state.cjs');
const { withPopupObservation } = require('./popup-observation.cjs');

async function runPopupObserver(runtimeDirectory, stateDirectory, endpoint, onReady, signal) {
  if (!path.isAbsolute(stateDirectory) || typeof onReady !== 'function') {
    throw new TypeError('An absolute observer state directory and readiness callback are required');
  }
  await verifyProtectedDirectory(stateDirectory);
  const marker = path.join(stateDirectory, 'observer.lock');
  await fs.mkdir(marker, { mode: 0o700 });
  const parent = await fs.open(stateDirectory, 'r');
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }
  const token = randomBytes(32).toString('hex');
  let server;
  let serverFailed;
  const serverFailure = new Promise(resolve => { serverFailed = resolve; });
  const connections = new Set();
  try {
    return await withPopupObservation(runtimeDirectory, endpoint, async observer => {
      await withCoordinationLock(stateDirectory, async () => {
        const state = await readOwnership(stateDirectory);
        if (!state || state.browserId !== observer.browserId ||
            Object.values(state.projects).some(project => Object.keys(project.taskTabs).length)) {
          throw new Error('Observer requires a verified browser without existing task targets');
        }
        server = net.createServer(socket => {
          connections.add(socket);
          socket.on('close', () => connections.delete(socket));
          socket.setTimeout(30000, () => socket.destroy());
          let input = '';
          socket.setEncoding('utf8');
          socket.on('error', () => socket.destroy());
          socket.on('data', chunk => {
            input += chunk;
            if (Buffer.byteLength(input) > 1024 * 1024) return socket.destroy();
            if (!input.includes('\n')) return;
            socket.pause();
            handleRequest(input.slice(0, input.indexOf('\n'))).then(
              result => socket.end(`${JSON.stringify({ ok: true, value: result })}\n`),
              () => socket.end(`${JSON.stringify({ ok: false, code: 'OBSERVER_REQUEST_FAILED' })}\n`)
            );
          });
        });
        async function handleRequest(input) {
          const request = JSON.parse(input);
          const provided = typeof request.token === 'string' ? Buffer.from(request.token) : Buffer.alloc(0);
          const expected = Buffer.from(token);
          if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
            throw new Error('Observer authentication failed');
          }
          const current = await readOwnership(stateDirectory);
          if (!current || current.browserId !== observer.browserId) throw new Error('Browser ownership changed');
          if (request.action === 'register') {
            const tab = current.projects[request.projectId]?.taskTabs[request.targetId];
            if (!tab || tab.taskId !== request.taskId) throw new Error('Task target is not registered');
            observer.register(request.targetId, request.projectId, request.taskId);
            return { registered: true };
          }
          if (request.action === 'snapshot') {
            return { ...await observer.snapshot(), pid: process.pid };
          }
          throw new Error('Unsupported observer request');
        }
        await new Promise((resolve, reject) => {
          const startupError = error => reject(error);
          server.once('error', startupError);
          server.listen(0, '127.0.0.1', () => {
            server.removeListener('error', startupError);
            server.on('error', serverFailed);
            resolve();
          });
        });
        const descriptor = { browserId: observer.browserId, port: server.address().port, token, pid: process.pid };
        const file = await fs.open(path.join(marker, 'service.json'), 'wx', 0o600);
        try {
          await file.writeFile(`${JSON.stringify(descriptor)}\n`);
          await file.sync();
        } finally {
          await file.close();
        }
        const markerDirectory = await fs.open(marker, 'r');
        try {
          await markerDirectory.sync();
        } finally {
          await markerDirectory.close();
        }
      });
      await onReady();
      const stopped = new Promise(resolve => {
        if (signal?.aborted) resolve();
        else signal?.addEventListener('abort', resolve, { once: true });
      });
      const failure = await Promise.race([stopped.then(() => null), serverFailure]);
      if (failure) throw failure;
    });
  } finally {
    for (const socket of connections) socket.destroy();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
  }
}

if (require.main === module) {
  runPopupObserver(
    process.env.ODK_BROWSER_USE_RUNTIME_DIR,
    process.env.ODK_BROWSER_USE_STATE_DIR,
    process.env.ODK_BROWSER_USE_CHROME_CDP,
    () => {}
  ).catch(() => {
    process.stderr.write('Browser popup observer failed; browser ownership is unverified.\n');
    process.exitCode = 1;
  });
}

module.exports = { runPopupObserver };
