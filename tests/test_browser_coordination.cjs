'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const test = require('node:test');
const { withCoordinationLock } = require('../.opendevkit/modules/browser-use/core/coordination-lock.cjs');
const { dispatchGuardedOperation } = require('../.opendevkit/modules/browser-use/core/guarded-dispatch.cjs');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fixture() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'odk-coordination-test-'));
}

async function cleanup(directory) {
  try {
    await fs.rmdir(path.join(directory, 'operation.lock'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await fs.rmdir(directory);
}

test('rejects a coordination directory with a granting ACL before running an operation',
  { skip: process.platform !== 'darwin' }, async t => {
    const directory = await fixture();
    t.after(() => cleanup(directory));
    execFileSync('/bin/chmod', ['+a', 'everyone allow list,search', directory]);
    await assert.rejects(withCoordinationLock(directory, () => assert.fail('must not run')),
      /ACL cannot be verified/);
    await assert.rejects(fs.lstat(path.join(directory, 'operation.lock')), { code: 'ENOENT' });
  });

test('serializes competing operations across processes', async t => {
  const directory = await fixture();
  const script = `
    const { withCoordinationLock } = require(process.argv[1]);
    withCoordinationLock(process.argv[2], async () => {
      process.stdout.write('locked\\n');
      await new Promise(resolve => setTimeout(resolve, 500));
    }).catch(error => { console.error(error); process.exitCode = 1; });
  `;
  const modulePath = path.resolve(__dirname, '../.opendevkit/modules/browser-use/core/coordination-lock.cjs');
  const child = spawn(process.execPath, ['-e', script, modulePath, directory], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const exited = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`Lock holder exited: ${code ?? signal}`)));
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      try { await exited; } catch (error) {
        if (child.signalCode !== 'SIGTERM') throw error;
      }
    } else {
      await exited;
    }
    await cleanup(directory);
  });
  await new Promise((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('error', reject);
    child.once('exit', code => reject(new Error(`Lock holder exited before acquiring: ${code}`)));
  });
  let entered = false;
  const next = withCoordinationLock(directory, async () => { entered = true; }, {
    timeoutMs: 2000, intervalMs: 10
  });
  await sleep(100);
  assert.equal(entered, false);
  await next;
  await exited;
  assert.equal(entered, true);
});

test('a stale lock fails closed and is never removed automatically', async t => {
  const directory = await fixture();
  t.after(() => cleanup(directory));
  const lock = path.join(directory, 'operation.lock');
  await fs.mkdir(lock);
  await assert.rejects(
    withCoordinationLock(directory, () => assert.fail('must not run'), {
      timeoutMs: 30, intervalMs: 10
    }),
    /busy or has an abandoned lock/
  );
  assert.equal((await fs.stat(lock)).isDirectory(), true);
});

test('a crashed lock holder cannot cause another operation to enter', async t => {
  const directory = await fixture();
  t.after(() => cleanup(directory));
  const script = `
    const { withCoordinationLock } = require(process.argv[1]);
    withCoordinationLock(process.argv[2], async () => {
      process.stdout.write('locked\\n');
      await new Promise(resolve => setTimeout(resolve, 60000));
    }).catch(error => { console.error(error); process.exitCode = 1; });
  `;
  const modulePath = path.resolve(__dirname, '../.opendevkit/modules/browser-use/core/coordination-lock.cjs');
  const child = spawn(process.execPath, ['-e', script, modulePath, directory], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const exited = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.once('data', resolve);
      child.once('error', reject);
      child.once('exit', () => reject(new Error('Lock holder exited before acquiring')));
    });
    child.kill('SIGKILL');
    assert.equal((await exited).signal, 'SIGKILL');
    await assert.rejects(withCoordinationLock(directory, () => assert.fail('must not run'), {
      timeoutMs: 30, intervalMs: 10
    }), /busy or has an abandoned lock/);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await exited;
    }
  }
});

test('releases the lock when an operation fails', async t => {
  const directory = await fixture();
  t.after(() => cleanup(directory));
  await assert.rejects(withCoordinationLock(directory, async () => {
    throw new Error('operation failed');
  }), /operation failed/);
  await withCoordinationLock(directory, async () => {});
});

test('retains the lock when an upstream operation has an uncertain outcome', async t => {
  const directory = await fixture();
  t.after(() => cleanup(directory));
  await assert.rejects(withCoordinationLock(directory, async lock => {
    lock.markUncertain();
    throw new Error('connection lost');
  }), error => {
    assert.match(error.message, /outcome is uncertain; coordination lock retained/);
    assert.match(error.errors[0].message, /connection lost/);
    return true;
  });
  await assert.rejects(withCoordinationLock(directory, () => assert.fail('must not run'), {
    timeoutMs: 30, intervalMs: 10
  }), /busy or has an abandoned lock/);
  assert.equal((await fs.stat(path.join(directory, 'operation.lock'))).isDirectory(), true);
});

test('requires a dispatched operation to be settled before releasing the lock', async t => {
  const directory = await fixture();
  t.after(() => cleanup(directory));
  await assert.rejects(withCoordinationLock(directory, async lock => {
    lock.markUncertain();
  }), /outcome is uncertain; coordination lock retained/);

  await fs.rmdir(path.join(directory, 'operation.lock'));
  await withCoordinationLock(directory, async lock => {
    lock.markUncertain();
    lock.markSettled();
  });
  await withCoordinationLock(directory, async () => {});
});

test('guarded dispatch releases coordination only after an authenticated result', async t => {
  const directory = await fixture();
  t.after(() => cleanup(directory));
  const request = { targetId: 'A', windowId: 1, action: 'inspect' };
  const result = await dispatchGuardedOperation(directory, async () => request, async code => {
    const token = code.match(/token: "([a-f0-9]{64})"/)[1];
    return {
      content: [{ type: 'text', text: `### Result\n${JSON.stringify({
        token, ok: true, value: 'project A'
      })}\n### Open tabs\nOther project private title` }]
    };
  });
  assert.deepEqual(result, { ok: true, value: 'project A' });
  await withCoordinationLock(directory, async () => {});
});

test('guarded dispatch retains coordination if the response does not prove completion', async t => {
  const directory = await fixture();
  t.after(() => cleanup(directory));
  const request = { targetId: 'A', windowId: 1, action: 'inspect' };
  await assert.rejects(dispatchGuardedOperation(directory, async () => request, async () => ({
    content: [{ type: 'text', text: '### Modal state\nA dialog was opened' }]
  })), /outcome is uncertain; coordination lock retained/);
  await assert.rejects(withCoordinationLock(directory, () => assert.fail('must not run'), {
    timeoutMs: 30, intervalMs: 10
  }), /busy or has an abandoned lock/);
});

test('a failed action retains coordination if it may have changed browser state', async t => {
  const directory = await fixture();
  t.after(() => cleanup(directory));
  const request = { targetId: 'A', windowId: 1, action: 'click', selector: 'button' };
  await assert.rejects(dispatchGuardedOperation(directory, async () => request, async code => {
    const token = code.match(/token: "([a-f0-9]{64})"/)[1];
    return { content: [{ type: 'text', text: `### Result\n${JSON.stringify({
      token, ok: false, code: 'OPERATION_FAILED'
    })}` }] };
  }), /outcome is uncertain; coordination lock retained/);
});
