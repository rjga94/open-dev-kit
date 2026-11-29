'use strict';

const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { browserIdentity } = require('../.opendevkit/modules/browser-use/browsers/chrome/identity.cjs');
const { withChromeCdp } = require('../.opendevkit/modules/browser-use/browsers/chrome/cdp.cjs');
const runtimeDirectory = process.env.ODK_BROWSER_USE_TEST_RUNTIME ||
  path.resolve(__dirname, '../.opendevkit/modules/browser-use/core');

test('identifies the attached browser instance without storing its endpoint', async t => {
  let browser = 'instance-a';
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ webSocketDebuggerUrl: `ws://${req.headers.host}/devtools/browser/${browser}` }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const endpoint = `http://127.0.0.1:${server.address().port}/`;
  const first = await browserIdentity(endpoint);
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(await browserIdentity(endpoint), first);
  browser = 'instance-b';
  assert.notEqual(await browserIdentity(endpoint), first);
});

test('rejects nonlocal and mismatched Chrome endpoints', async t => {
  await assert.rejects(browserIdentity('http://example.test/'), /loopback/);
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://example.test/devtools/browser/other' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await assert.rejects(browserIdentity(`http://127.0.0.1:${server.address().port}/`),
    /invalid browser identity/);
});

test('uses the verified local browser endpoint for CDP commands and surfaces failures', async t => {
  const runtimeRequire = createRequire(path.join(runtimeDirectory, 'package.json'));
  const { WebSocketServer } = runtimeRequire('ws');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ webSocketDebuggerUrl: `ws://${req.headers.host}/devtools/browser/synthetic` }));
  });
  const websocket = new WebSocketServer({ server });
  websocket.on('connection', socket => socket.on('message', data => {
    const request = JSON.parse(data.toString());
    if (request.method === 'Target.setDiscoverTargets') {
      socket.send(JSON.stringify({
        method: 'Target.targetCreated', params: { targetInfo: { targetId: 'popup', openerId: 'task' } }
      }));
      socket.send(JSON.stringify({ id: request.id, result: {} }));
      return;
    }
    const result = request.method === 'Browser.getVersion'
      ? { result: { product: 'synthetic Chrome' } }
      : { error: { code: -32601, message: 'not available' } };
    socket.send(JSON.stringify({ id: request.id, ...result }));
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve, reject) => websocket.close(error => error ? reject(error) : resolve()));
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  const endpoint = `http://127.0.0.1:${server.address().port}/`;
  await withChromeCdp(runtimeDirectory, endpoint, async ({ browserId, send }) => {
    assert.equal(browserId, await browserIdentity(endpoint));
    assert.equal((await send('Browser.getVersion')).product, 'synthetic Chrome');
    await assert.rejects(send('Unknown.method'), /rejected the requested operation/);
  });
  const events = [];
  await withChromeCdp(runtimeDirectory, endpoint, async ({ send }) => {
    await send('Target.setDiscoverTargets', { discover: true });
    assert.equal(events[0].params.targetInfo.openerId, 'task');
  }, event => events.push(event));
  await assert.rejects(withChromeCdp(runtimeDirectory, endpoint, async ({ send, closed }) => {
    const request = send('Target.setDiscoverTargets', { discover: true });
    await assert.rejects(request, /event handling failed/);
    assert.match((await closed).message, /event handling failed/);
  }, () => { throw new Error('event failure'); }), /event handling failed/);
});
