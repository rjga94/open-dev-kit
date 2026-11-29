'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { withPlaywrightClient } = require('../.opendevkit/modules/browser-use/core/mcp-client.cjs');

const runtime = process.env.ODK_BROWSER_USE_TEST_RUNTIME ||
  path.resolve(__dirname, '../.opendevkit/modules/browser-use/core');

async function serverFixture(t, includeTool) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const message = JSON.parse(body);
    if (message.id === undefined) {
      res.writeHead(202).end();
      return;
    }
    calls.push(message);
    let result;
    if (message.method === 'initialize') {
      result = {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'test-playwright', version: '1' }
      };
    } else if (message.method === 'tools/list') {
      result = !message.params.cursor
        ? { tools: [], nextCursor: 'second' }
        : { tools: includeTool ? [{ name: 'browser_run_code_unsafe', inputSchema: { type: 'object' } }] : [] };
    } else if (message.method === 'tools/call') {
      result = { content: [{ type: 'text', text: 'synthetic result' }] };
    } else {
      res.writeHead(500).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  return { endpoint: `http://127.0.0.1:${server.address().port}/mcp`, calls };
}

test('connects to loopback MCP and invokes the required tool after paginated discovery', async t => {
  const { endpoint, calls } = await serverFixture(t, true);
  const result = await withPlaywrightClient(runtime, endpoint, invoke => invoke('async () => 1'));
  assert.equal(result.content[0].text, 'synthetic result');
  assert.equal(calls.filter(call => call.method === 'tools/list').length, 2);
  const invocation = calls.find(call => call.method === 'tools/call');
  assert.equal(invocation.params.name, 'browser_run_code_unsafe');
  assert.equal(invocation.params.arguments.code, 'async () => 1');
});

test('fails explicitly when the upstream integration lacks the required tool', async t => {
  const { endpoint } = await serverFixture(t, false);
  await assert.rejects(withPlaywrightClient(runtime, endpoint, () => assert.fail('must not run')),
    /does not expose the required guarded-code tool/);
});

test('rejects non-loopback and credential-bearing endpoints', async () => {
  for (const endpoint of ['http://example.test/mcp', 'https://127.0.0.1/mcp',
    'http://user:password@127.0.0.1/mcp']) {
    await assert.rejects(withPlaywrightClient(runtime, endpoint, () => {}), /credential-free loopback/);
  }
});
