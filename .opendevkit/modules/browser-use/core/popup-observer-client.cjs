'use strict';

const fs = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');
const { verifyProtectedDirectory } = require('./machine-storage.cjs');

async function observerRequest(stateDirectory, browserId, action, details = {}) {
  if (!path.isAbsolute(stateDirectory)) throw new TypeError('An absolute observer state directory is required');
  const marker = path.join(stateDirectory, 'observer.lock');
  const descriptorPath = path.join(marker, 'service.json');
  let contents;
  try {
    await verifyProtectedDirectory(stateDirectory);
    await verifyProtectedDirectory(marker);
    const handle = await fs.open(descriptorPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const file = await handle.stat();
      if (!file.isFile() || (file.mode & 0o077) !== 0 ||
          (typeof process.getuid === 'function' && file.uid !== process.getuid())) {
        throw new Error('Browser popup observer descriptor is not protected');
      }
      contents = await handle.readFile('utf8');
    } finally {
      await handle.close();
    }
  } catch (error) {
    throw new Error('Browser popup observer is unavailable', { cause: error });
  }
  let descriptor;
  try {
    descriptor = JSON.parse(contents);
  } catch (error) {
    throw new Error('Browser popup observer descriptor is invalid', { cause: error });
  }
  if (!descriptor || descriptor.browserId !== browserId ||
      !Number.isSafeInteger(descriptor.port) || descriptor.port < 1 || descriptor.port > 65535 ||
      typeof descriptor.token !== 'string' || !/^[a-f0-9]{64}$/.test(descriptor.token)) {
    throw new Error('Browser popup observer identity cannot be verified');
  }
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: descriptor.port });
    let response = '';
    socket.setEncoding('utf8');
    socket.setTimeout(30000, () => socket.destroy(new Error('Browser popup observer timed out')));
    socket.on('error', error => reject(new Error('Browser popup observer is unavailable', { cause: error })));
    socket.on('connect', () => socket.write(`${JSON.stringify({
      ...details, token: descriptor.token, action
    })}\n`));
    socket.on('data', chunk => {
      response += chunk;
      if (Buffer.byteLength(response) > 16 * 1024 * 1024) {
        socket.destroy(new Error('Browser popup observer response is too large'));
      }
    });
    socket.on('end', () => {
      try {
        if (!response.endsWith('\n')) throw new Error('Incomplete observer response');
        const parsed = JSON.parse(response);
        if (!parsed || parsed.ok !== true || !Object.hasOwn(parsed, 'value')) {
          throw new Error('Browser popup observer rejected the request');
        }
        resolve(parsed.value);
      } catch (error) {
        reject(new Error('Browser popup observer returned an invalid response', { cause: error }));
      }
    });
    socket.on('close', () => {
      if (!response.endsWith('\n')) reject(new Error('Browser popup observer disconnected unexpectedly'));
    });
  });
}

module.exports = { observerRequest };
