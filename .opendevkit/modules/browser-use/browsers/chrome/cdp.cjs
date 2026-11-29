'use strict';

const path = require('node:path');
const { createRequire } = require('node:module');
const { browserConnection } = require('./identity.cjs');

async function withChromeCdp(runtimeDirectory, endpoint, operation, onEvent) {
  if (!path.isAbsolute(runtimeDirectory) || typeof operation !== 'function' ||
      (onEvent !== undefined && typeof onEvent !== 'function')) {
    throw new TypeError('An absolute runtime directory and CDP operation are required');
  }
  const { browserId, websocketUrl } = await browserConnection(endpoint);
  const runtimeRequire = createRequire(path.join(runtimeDirectory, 'package.json'));
  const WebSocket = runtimeRequire('ws');
  const socket = new WebSocket(websocketUrl, { handshakeTimeout: 5000, maxPayload: 16 * 1024 * 1024 });
  const pending = new Map();
  let nextId = 0;
  let connectionError;
  let signalClosed;
  const closed = new Promise(resolve => { signalClosed = resolve; });
  const rejectPending = error => {
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    pending.clear();
  };
  socket.on('message', data => {
    let response;
    try {
      response = JSON.parse(data.toString());
    } catch {
      connectionError = new Error('Chrome CDP sent invalid JSON');
      rejectPending(connectionError);
      socket.terminate();
      return;
    }
    if (!response || typeof response !== 'object') {
      connectionError = new Error('Chrome CDP sent an invalid response');
      rejectPending(connectionError);
      socket.terminate();
      return;
    }
    if (response.method && onEvent) {
      try {
        onEvent(response);
      } catch (error) {
        connectionError = new Error('Chrome CDP event handling failed', { cause: error });
        rejectPending(connectionError);
        socket.terminate();
      }
      return;
    }
    const waiter = pending.get(response.id);
    if (!waiter) return;
    pending.delete(response.id);
    clearTimeout(waiter.timer);
    if (response.error) waiter.reject(new Error('Chrome CDP rejected the requested operation'));
    else waiter.resolve(response.result);
  });
  socket.on('error', error => {
    connectionError = new Error('Chrome CDP connection failed', { cause: error });
    rejectPending(connectionError);
  });
  socket.on('close', () => {
    connectionError ||= new Error('Chrome CDP connection closed unexpectedly');
    rejectPending(connectionError);
    signalClosed(connectionError);
  });
  try {
    await new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) {
        reject(new Error('Chrome CDP is not connected'));
        return;
      }
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Chrome CDP operation timed out'));
      }, 30000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }), error => {
        if (!error) return;
        const waiter = pending.get(id);
        if (!waiter) return;
        pending.delete(id);
        clearTimeout(timer);
        reject(new Error('Chrome CDP could not send the requested operation', { cause: error }));
      });
    });
    const result = await operation({ browserId, send, closed });
    if (connectionError) throw connectionError;
    return result;
  } finally {
    socket.terminate();
  }
}

module.exports = { withChromeCdp };
