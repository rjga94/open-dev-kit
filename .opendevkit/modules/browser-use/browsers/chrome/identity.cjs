'use strict';

const { createHash } = require('node:crypto');

async function browserConnection(endpoint) {
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new TypeError('Chrome CDP must use a credential-free loopback HTTP endpoint');
  }
  const response = await fetch(new URL('/json/version', url), {
    redirect: 'error', signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error('Chrome CDP version endpoint is unavailable');
  const version = await response.json();
  if (!version || typeof version.webSocketDebuggerUrl !== 'string') {
    throw new Error('Chrome CDP browser identity is unavailable');
  }
  const websocket = new URL(version.webSocketDebuggerUrl);
  if (websocket.protocol !== 'ws:' || websocket.host !== url.host ||
      websocket.username || websocket.password || websocket.search || websocket.hash ||
      !/^\/devtools\/browser\/[^/]+$/.test(websocket.pathname)) {
    throw new Error('Chrome CDP returned an invalid browser identity');
  }
  return {
    browserId: createHash('sha256').update(websocket.href).digest('hex'),
    websocketUrl: websocket.href
  };
}

async function browserIdentity(endpoint) {
  return (await browserConnection(endpoint)).browserId;
}

module.exports = { browserConnection, browserIdentity };
