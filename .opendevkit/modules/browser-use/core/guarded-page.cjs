'use strict';

async function guardedPageOperation(page, request) {
  const context = page.context();
  async function findPage(expectedTarget, expectedWindow) {
    for (const candidate of context.pages()) {
      const session = await context.newCDPSession(candidate);
      try {
        const { targetInfo: { targetId } } = await session.send('Target.getTargetInfo');
        if (targetId !== expectedTarget) continue;
        const { windowId } = await session.send('Browser.getWindowForTarget', { targetId });
        if (windowId === expectedWindow) return candidate;
        return null;
      } finally {
        await session.detach();
      }
    }
    return null;
  }
  const ownedPage = await findPage(request.targetId, request.windowId);
  if (!ownedPage) {
    throw new Error('Project target is not in the requested browser window');
  }

  async function findDescendants() {
    const pages = [];
    for (const candidate of context.pages()) {
      const session = await context.newCDPSession(candidate);
      try {
        const { targetInfo } = await session.send('Target.getTargetInfo');
        pages.push({ candidate, targetId: targetInfo.targetId, openerId: targetInfo.openerId });
      } finally {
        await session.detach();
      }
    }
    const known = new Set(request.knownTaskTargets || [request.targetId]);
    const discovered = [];
    let changed = true;
    while (changed) {
      changed = false;
      for (const candidate of pages) {
        if (known.has(candidate.targetId) || !known.has(candidate.openerId)) continue;
        const session = await context.newCDPSession(candidate.candidate);
        try {
          const { windowId } = await session.send('Browser.getWindowForTarget', {
            targetId: candidate.targetId
          });
          discovered.push({ targetId: candidate.targetId, windowId });
        } finally {
          await session.detach();
        }
        known.add(candidate.targetId);
        changed = true;
      }
    }
    return discovered;
  }

  const before = await findDescendants();
  let value;
  switch (request.action) {
    case 'inspect':
      value = {
        url: ownedPage.url(),
        title: await ownedPage.title(),
        accessibility: await ownedPage.locator('body').ariaSnapshot()
      };
      break;
    case 'navigate':
      await ownedPage.goto(request.url);
      value = { url: ownedPage.url() };
      break;
    case 'click':
      await ownedPage.locator(request.selector).click();
      value = { url: ownedPage.url() };
      break;
    case 'fill':
      await ownedPage.locator(request.selector).fill(request.value);
      value = { url: ownedPage.url() };
      break;
    case 'press':
      await ownedPage.locator(request.selector).press(request.key);
      value = { url: ownedPage.url() };
      break;
    case 'close': {
      const anchor = await findPage(request.anchorTargetId, request.mainWindowId);
      if (!anchor || anchor === ownedPage) throw new Error('Project main window is not safely retained');
      await ownedPage.close();
      value = { closed: true };
      break;
    }
    default:
      throw new Error('Unsupported guarded browser action');
  }
  const discovered = new Map();
  for (const target of [...before, ...await findDescendants()]) discovered.set(target.targetId, target);
  return { data: value, discovered: [...discovered.values()] };
}

function createGuardedPageCode(request, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    throw new TypeError('A random response token is required');
  }
  if (!request || typeof request !== 'object' ||
      typeof request.targetId !== 'string' || request.targetId.length === 0 ||
      !Number.isSafeInteger(request.windowId) || request.windowId < 1) {
    throw new TypeError('A verified target ID and window ID are required');
  }
  const action = request.action;
  if (!['inspect', 'navigate', 'click', 'fill', 'press', 'close'].includes(action)) {
    throw new TypeError('Unsupported guarded browser action');
  }
  if (action === 'navigate') {
    let url;
    try {
      url = new URL(request.url);
    } catch (error) {
      throw new TypeError('Navigation requires a valid HTTP or HTTPS URL', { cause: error });
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new TypeError('Navigation requires a valid HTTP or HTTPS URL');
    }
  }
  if (['click', 'fill', 'press'].includes(action) &&
      (typeof request.selector !== 'string' || !request.selector)) {
    throw new TypeError('A selector is required');
  }
  if (action === 'fill' && typeof request.value !== 'string') {
    throw new TypeError('A string value is required');
  }
  if (action === 'press' && (typeof request.key !== 'string' || !request.key)) {
    throw new TypeError('A key is required');
  }
  if (action === 'close' &&
      (typeof request.anchorTargetId !== 'string' || !request.anchorTargetId ||
       !Number.isSafeInteger(request.mainWindowId) || request.mainWindowId < 1)) {
    throw new TypeError('A verified main window and neutral target are required');
  }
  if (request.knownTaskTargets !== undefined &&
      (!Array.isArray(request.knownTaskTargets) ||
       !request.knownTaskTargets.every(target => typeof target === 'string' && target))) {
    throw new TypeError('Invalid task target identifiers');
  }
  return `async page => {
    try {
      return { token: ${JSON.stringify(token)}, ok: true, value: await (${guardedPageOperation.toString()})(page, ${JSON.stringify(request)}) };
    } catch (error) {
      const code = error.message === 'Project target is not in the requested browser window'
        ? 'TARGET_MISMATCH' : 'OPERATION_FAILED';
      return { token: ${JSON.stringify(token)}, ok: false, code };
    }
  }`;
}

function extractGuardedPageResult(response, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    throw new TypeError('A random response token is required');
  }
  if (!response || response.isError || !Array.isArray(response.content)) {
    throw new Error('Playwright MCP failed to complete the guarded browser operation');
  }
  const results = [];
  for (const item of response.content) {
    if (item.type !== 'text' || typeof item.text !== 'string') continue;
    for (const match of item.text.matchAll(/^### Result\r?\n([^\r\n]*)$/gm)) {
      if (!match[1].startsWith(`{"token":"${token}","ok":`)) continue;
      let envelope;
      try {
        envelope = JSON.parse(match[1]);
      } catch {
        throw new Error('Playwright MCP returned a malformed guarded operation result');
      }
      if (envelope.ok === true && Object.prototype.hasOwnProperty.call(envelope, 'value')) {
        results.push({ ok: true, value: envelope.value });
      } else if (envelope.ok === false &&
          ['TARGET_MISMATCH', 'OPERATION_FAILED'].includes(envelope.code)) {
        results.push({ ok: false, code: envelope.code });
      } else {
        throw new Error('Playwright MCP returned a malformed guarded operation result');
      }
    }
  }
  if (results.length !== 1) {
    throw new Error('Playwright MCP returned an unverified guarded operation result');
  }
  return results[0];
}

module.exports = { createGuardedPageCode, extractGuardedPageResult, guardedPageOperation };
