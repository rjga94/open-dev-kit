'use strict';

const path = require('node:path');
const { createRequire } = require('node:module');

async function withPlaywrightClient(runtimeDirectory, endpoint, operation) {
  if (!path.isAbsolute(runtimeDirectory) || typeof operation !== 'function') {
    throw new TypeError('An absolute runtime directory and operation are required');
  }
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash) {
    throw new TypeError('Playwright MCP must use a credential-free loopback HTTP endpoint');
  }

  const runtimeRequire = createRequire(path.join(runtimeDirectory, 'package.json'));
  const { Client } = runtimeRequire('@modelcontextprotocol/sdk/client/index.js');
  const { StreamableHTTPClientTransport } = runtimeRequire(
    '@modelcontextprotocol/sdk/client/streamableHttp.js'
  );
  const client = new Client({ name: 'odk-browser-use-bridge', version: '1.0.0' });
  let failure;
  try {
    await client.connect(new StreamableHTTPClientTransport(url));
    let cursor;
    let found = false;
    const seen = new Set();
    do {
      const tools = await client.listTools(cursor ? { cursor } : {});
      found = tools.tools.some(tool => tool.name === 'browser_run_code_unsafe');
      cursor = tools.nextCursor;
      if (cursor && seen.has(cursor)) {
        throw new Error('Playwright MCP returned a repeated tool-list cursor');
      }
      if (cursor) seen.add(cursor);
    } while (!found && cursor);
    if (!found) {
      throw new Error('Playwright MCP does not expose the required guarded-code tool');
    }
    return await operation(code => client.callTool({
      name: 'browser_run_code_unsafe', arguments: { code }
    }));
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try {
      await client.close();
    } catch (error) {
      if (failure) {
        throw new AggregateError([failure, error], 'Playwright MCP operation and disconnect failed');
      }
      throw error;
    }
  }
}

module.exports = { withPlaywrightClient };
