'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const { createGuardedPageCode, extractGuardedPageResult } = require(
  '../.opendevkit/modules/browser-use/core/guarded-page.cjs'
);
const token = 'a'.repeat(64);

function fakePage(targetId, windowId) {
  const calls = [];
  let closed = false;
  const page = {
    calls,
    close() { closed = true; calls.push(['close']); },
    context() {
      return {
        pages() { return [page]; },
        async newCDPSession(candidate) { return candidate.createSession(); }
      };
    },
    createSession() {
      return {
        async send(method) {
          if (method === 'Target.getTargetInfo') return { targetInfo: { targetId } };
          if (method === 'Browser.getWindowForTarget') return { windowId };
          throw new Error('Unexpected CDP method');
        },
        async detach() {}
      };
    },
    async goto(url) {
      if (closed) throw new Error('Page closed');
      calls.push(['navigate', url]);
    },
    url() { return 'https://example.test/'; },
    async title() { return 'Test'; },
    locator(selector) {
      return {
        async ariaSnapshot() { return '- heading: Test'; },
        async click() { calls.push(['click', selector]); },
        async fill(value) { calls.push(['fill', selector, value]); },
        async press(key) { calls.push(['press', selector, key]); }
      };
    }
  };
  return page;
}

function compile(request) {
  return vm.runInNewContext(`(${createGuardedPageCode(request, token)})`);
}

test('a generated operation navigates only its verified target', async () => {
  const projectA = fakePage('A', 1);
  const projectB = fakePage('B', 2);
  const navigate = compile({
    targetId: 'A', windowId: 1, action: 'navigate', url: 'https://example.test/path'
  });
  assert.equal((await navigate(projectB)).code, 'TARGET_MISMATCH');
  assert.deepEqual(projectB.calls, []);
  await navigate(projectA);
  assert.deepEqual(projectA.calls, [['navigate', 'https://example.test/path']]);
});

test('reattaches to its owned page even when another project is selected', async () => {
  const projectA = fakePage('A', 1);
  const projectB = fakePage('B', 2);
  const context = projectA.context();
  context.pages = () => [projectB, projectA];
  projectB.context = () => context;
  const navigate = compile({
    targetId: 'A', windowId: 1, action: 'navigate', url: 'https://example.test/path'
  });
  assert.equal((await navigate(projectB)).ok, true);
  assert.deepEqual(projectA.calls, [['navigate', 'https://example.test/path']]);
  assert.deepEqual(projectB.calls, []);
});

test('rejects a matching target in a different window before inspection or actions', async () => {
  const page = fakePage('A', 2);
  for (const action of ['inspect', 'click', 'fill', 'press']) {
    const operation = compile({
      targetId: 'A', windowId: 1, action, selector: 'button', value: 'x', key: 'Enter'
    });
    assert.equal((await operation(page)).code, 'TARGET_MISMATCH');
  }
  assert.deepEqual(page.calls, []);
});

test('a page closed after verification cannot act on a different page', async () => {
  const projectA = fakePage('A', 1);
  const projectB = fakePage('B', 2);
  const originalContext = projectA.context;
  projectA.context = () => {
    const context = originalContext();
    const originalSession = context.newCDPSession;
    context.newCDPSession = async candidate => {
      const session = await originalSession(candidate);
      session.detach = async () => projectA.close();
      return session;
    };
    return context;
  };
  const navigate = compile({
    targetId: 'A', windowId: 1, action: 'navigate', url: 'https://example.test/'
  });
  assert.equal((await navigate(projectA)).code, 'OPERATION_FAILED');
  assert.deepEqual(projectB.calls, []);
});

test('closes only an owned task tab when the project main window has its neutral tab', async () => {
  const task = fakePage('task-a', 1);
  const anchor = fakePage('anchor-a', 1);
  const other = fakePage('task-b', 2);
  const context = task.context();
  context.pages = () => [other, task, anchor];
  task.context = () => context;
  const close = compile({
    targetId: 'task-a', windowId: 1, action: 'close', anchorTargetId: 'anchor-a', mainWindowId: 1
  });
  assert.equal((await close(task)).ok, true);
  assert.deepEqual(task.calls, [['close']]);
  assert.deepEqual(anchor.calls, []);
  assert.deepEqual(other.calls, []);

  const second = fakePage('task-a', 1);
  const noAnchor = second.context();
  noAnchor.pages = () => [second, other];
  second.context = () => noAnchor;
  assert.equal((await close(second)).code, 'OPERATION_FAILED');
  assert.deepEqual(second.calls, []);
});

test('rejects unsafe navigation and unsupported or malformed actions', () => {
  const base = { targetId: 'A', windowId: 1 };
  for (const url of ['file:///tmp/private', 'javascript:alert(1)', 'not a URL']) {
    assert.throws(() => createGuardedPageCode({ ...base, action: 'navigate', url }, token),
      /valid HTTP or HTTPS URL/);
  }
  assert.throws(() => createGuardedPageCode({ ...base, action: 'run_code' }, token), /Unsupported/);
  assert.throws(() => createGuardedPageCode({ ...base, action: 'fill', selector: 'input' }, token),
    /string value/);
});

test('extracts only the authenticated result, excluding other tab metadata', () => {
  const response = {
    content: [{
      type: 'text',
      text: `### Result\n${JSON.stringify({ token, ok: true, value: 'own page' })}\n` +
        '### Open tabs\n- Other project: private title (https://private.test/)\n'
    }]
  };
  assert.deepEqual(extractGuardedPageResult(response, token), { ok: true, value: 'own page' });
  assert.deepEqual(extractGuardedPageResult({
    content: [{ type: 'text', text: `### Result\n${JSON.stringify({ token, ok: false, code: 'TARGET_MISMATCH' })}` }]
  }, token), { ok: false, code: 'TARGET_MISMATCH' });
  assert.throws(() => extractGuardedPageResult({
    isError: true, content: response.content
  }, token), /failed to complete/);
  assert.throws(() => extractGuardedPageResult({
    content: [{ type: 'text', text: '### Open tabs\n- Other project: private title' }]
  }, token), /unverified/);
  assert.throws(() => extractGuardedPageResult({
    content: [{ type: 'text', text: `### Result\n{"token":"${token}","ok":` }]
  }, token), /malformed/);
});
