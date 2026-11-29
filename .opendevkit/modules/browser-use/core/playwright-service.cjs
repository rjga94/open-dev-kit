'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { verifyProtectedDirectory } = require('./machine-storage.cjs');

async function withPlaywrightService(cliPath, chromeEndpoint, diagnosticsDirectory, operation) {
  if (!path.isAbsolute(cliPath) || !path.isAbsolute(diagnosticsDirectory) ||
      typeof operation !== 'function') {
    throw new TypeError('Absolute Playwright CLI and diagnostics paths are required');
  }
  const chrome = new URL(chromeEndpoint);
  if (chrome.protocol !== 'http:' || chrome.hostname !== '127.0.0.1' ||
      chrome.username || chrome.password || chrome.pathname !== '/' || chrome.search || chrome.hash) {
    throw new TypeError('Chrome CDP must use a credential-free loopback endpoint');
  }
  await verifyProtectedDirectory(diagnosticsDirectory);
  const output = await fs.mkdtemp(path.join(diagnosticsDirectory, 'playwright-'));
  await verifyProtectedDirectory(output);
  const child = spawn(process.execPath, [
    cliPath, '--cdp-endpoint', chrome.href, '--host', '127.0.0.1', '--port', '0',
    '--output-dir', output, '--codegen', 'none', '--no-webmcp', '--idle-timeout', '0'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let spawnError;
  child.on('error', error => { spawnError = error; });
  const exited = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
  let startupTimer;
  let startupDone = false;
  let startupOutput = '';
  const started = new Promise((resolve, reject) => {
    const fail = error => {
      if (startupDone) return;
      startupDone = true;
      clearTimeout(startupTimer);
      reject(error);
    };
    startupTimer = setTimeout(() => fail(new Error('Playwright MCP startup timed out')), 15000);
    child.once('error', error => fail(new Error('Playwright MCP could not start', { cause: error })));
    child.once('exit', () => fail(new Error('Playwright MCP exited before startup')));
    child.stderr.on('data', chunk => {
      if (startupDone) return;
      startupOutput += chunk.toString();
      if (Buffer.byteLength(startupOutput) > 8192) {
        fail(new Error('Playwright MCP startup response is too large'));
        return;
      }
      const newline = startupOutput.indexOf('\n');
      if (newline < 0) return;
      const match = /^Listening on http:\/\/127\.0\.0\.1:([0-9]+)\r?$/.exec(startupOutput.slice(0, newline));
      const port = Number(match?.[1]);
      if (!match || !Number.isSafeInteger(port) || port < 1 || port > 65535) {
        fail(new Error('Playwright MCP returned an unverified startup endpoint'));
        return;
      }
      startupDone = true;
      startupOutput = '';
      clearTimeout(startupTimer);
      resolve(`http://127.0.0.1:${port}/mcp`);
    });
  });
  let operationError;
  try {
    const endpoint = await started;
    return await operation(endpoint);
  } catch (error) {
    operationError = error;
    throw error;
  } finally {
    clearTimeout(startupTimer);
    try {
      if (child.exitCode === null && child.signalCode === null && !spawnError) {
        child.kill('SIGTERM');
      }
      let timeout;
      let result = await Promise.race([
        exited,
        new Promise(resolve => { timeout = setTimeout(() => resolve(null), 5000); })
      ]);
      clearTimeout(timeout);
      if (!result && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
        result = await Promise.race([
          exited,
          new Promise(resolve => { timeout = setTimeout(() => resolve(null), 5000); })
        ]);
        clearTimeout(timeout);
      }
      if (!result) {
        child.unref();
        child.stderr.destroy();
        throw new Error('Playwright MCP service did not stop');
      }
    } catch (error) {
      if (operationError) {
        throw new AggregateError([operationError, error], 'Playwright MCP operation and service shutdown failed');
      }
      throw error;
    }
  }
}

module.exports = { withPlaywrightService };
