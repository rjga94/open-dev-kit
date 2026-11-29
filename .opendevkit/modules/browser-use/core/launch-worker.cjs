'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');

async function launchOperation(input) {
  const request = JSON.stringify(input);
  if (!request || Buffer.byteLength(request) > 1024 * 1024) {
    throw new TypeError('Invalid or oversized browser operation request');
  }
  const worker = spawn(process.execPath, [path.join(__dirname, 'operation-worker.cjs')], {
    detached: true,
    stdio: ['pipe', 'pipe', 'ignore']
  });
  return new Promise((resolve, reject) => {
    let output = '';
    worker.on('error', reject);
    worker.stdin.on('error', reject);
    worker.stdout.setEncoding('utf8');
    worker.stdout.on('error', reject);
    worker.stdout.on('data', chunk => {
      output += chunk;
      if (Buffer.byteLength(output) > 16 * 1024 * 1024) {
        worker.stdout.destroy();
        reject(new Error('Browser operation result exceeds the size limit'));
      }
    });
    worker.on('close', (code, signal) => {
      if (signal) {
        reject(new Error('Browser operation worker terminated unexpectedly'));
        return;
      }
      let result;
      try {
        result = JSON.parse(output);
      } catch {
        reject(new Error('Browser operation worker returned an invalid response'));
        return;
      }
      if (!result || typeof result.ok !== 'boolean' || (code !== 0 && result.ok)) {
        reject(new Error('Browser operation worker returned an invalid status'));
        return;
      }
      resolve(result);
    });
    worker.stdin.end(request);
  });
}

module.exports = { launchOperation };
