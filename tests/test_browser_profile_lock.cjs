'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { readChromeProfileLock } = require('../.opendevkit/modules/browser-use/browsers/chrome/profile-lock.cjs');

test('inspects local and foreign Chrome lock owners without removing the lock',
  { skip: !['darwin', 'linux'].includes(process.platform) }, async t => {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-profile-lock-'));
    t.after(() => fs.rm(profile, { recursive: true }));
    const lock = path.join(profile, 'SingletonLock');
    assert.deepEqual(await readChromeProfileLock(profile), { status: 'missing' });
    await fs.symlink(`${os.hostname()}-${process.pid}`, lock);
    assert.deepEqual(await readChromeProfileLock(profile), { status: 'process-running', pid: process.pid });
    await fs.unlink(lock);
    await fs.symlink(`${os.hostname()}-2147483647`, lock);
    assert.deepEqual(await readChromeProfileLock(profile), { status: 'process-absent', pid: 2147483647 });
    await fs.unlink(lock);
    await fs.symlink('a-different-host-1', lock);
    assert.deepEqual(await readChromeProfileLock(profile), { status: 'foreign-host' });
    assert.equal((await fs.lstat(lock)).isSymbolicLink(), true);
  });

test('rejects malformed or non-symlink profile locks',
  { skip: !['darwin', 'linux'].includes(process.platform) }, async t => {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-profile-lock-'));
    t.after(() => fs.rm(profile, { recursive: true }));
    const lock = path.join(profile, 'SingletonLock');
    await fs.symlink('malformed', lock);
    await assert.rejects(readChromeProfileLock(profile), /invalid owner/);
    await fs.unlink(lock);
    await fs.writeFile(lock, '');
    await assert.rejects(readChromeProfileLock(profile), /not a symlink/);
  });
