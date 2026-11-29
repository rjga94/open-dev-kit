'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const vm = require('node:vm');
const { initializeMachineStorage } = require('../.opendevkit/modules/browser-use/core/machine-storage.cjs');

test('projects use the same mode-restricted machine storage outside their workspaces',
  { skip: process.platform === 'win32' }, async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-browser-storage-'));
    t.after(() => fs.rm(directory, { recursive: true }));
    const home = path.join(directory, 'home');
    const first = path.join(directory, 'first');
    const second = path.join(directory, 'second');
    for (const item of [home, first, second]) await fs.mkdir(item);
    const storage = await initializeMachineStorage(first, home);
    assert.deepEqual(await initializeMachineStorage(second, home), storage);
    for (const item of Object.values(storage)) {
      const stat = await fs.lstat(item);
      assert.equal(stat.isDirectory(), true);
      assert.equal(stat.mode & 0o077, 0);
      assert.equal(stat.uid, process.getuid());
    }
  });

test('Linux ACL checks reject extended ACLs and missing inspection tools', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-browser-linux-acl-'));
  t.after(() => fs.rm(directory, { recursive: true }));
  const home = path.join(directory, 'home');
  const project = path.join(directory, 'project');
  await fs.mkdir(home, { mode: 0o700 });
  await fs.mkdir(project);
  let acl = 'user::rwx\ngroup::---\nother::---\n';
  let unavailable = false;
  const execFile = () => {};
  execFile[promisify.custom] = async () => {
    if (unavailable) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    return { stdout: acl };
  };
  const source = await fs.readFile(
    path.join(__dirname, '../.opendevkit/modules/browser-use/core/machine-storage.cjs'), 'utf8'
  );
  const loaded = { exports: {} };
  const load = vm.runInThisContext(`(function(require, module, exports, process) { ${source}\n})`);
  load(name => name === 'node:child_process' ? { execFile } : require(name), loaded, loaded.exports, {
    platform: 'linux', getuid: () => process.getuid()
  });
  await loaded.exports.initializeMachineStorage(project, home);
  acl = 'user::rwx\nuser:other:rwx\ngroup::---\nmask::rwx\nother::---\n';
  await assert.rejects(loaded.exports.initializeMachineStorage(project, home), /ACL cannot be verified/);
  unavailable = true;
  await assert.rejects(loaded.exports.initializeMachineStorage(project, home), /ACL cannot be verified/);
});

test('rejects granting ACLs even when directory modes are restrictive',
  { skip: process.platform !== 'darwin' }, async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-browser-acl-'));
    t.after(() => fs.rm(directory, { recursive: true }));
    const home = path.join(directory, 'home');
    const project = path.join(directory, 'project');
    await fs.mkdir(home, { mode: 0o700 });
    await fs.mkdir(project);
    execFileSync('/bin/chmod', ['+a', 'everyone deny delete', home]);
    const storage = await initializeMachineStorage(project, home);
    execFileSync('/bin/chmod', ['-a#', '0', home]);
    execFileSync('/bin/chmod', ['+a', 'everyone allow list,search', storage.profile]);
    assert.equal((await fs.stat(storage.profile)).mode & 0o077, 0);
    await assert.rejects(initializeMachineStorage(project, home), /ACL cannot be verified/);
    execFileSync('/bin/chmod', ['-a#', '0', storage.profile]);
    execFileSync('/bin/chmod', ['+a', 'everyone allow add_file,add_subdirectory', home]);
    await assert.rejects(initializeMachineStorage(project, home), /ACL cannot be verified/);
  });

test('rejects project overlap, permissive directories, and symlinked storage',
  { skip: process.platform === 'win32' }, async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'odk-browser-storage-'));
    t.after(() => fs.rm(directory, { recursive: true }));
    const home = path.join(directory, 'home');
    const project = path.join(directory, 'project');
    await fs.mkdir(home);
    await fs.mkdir(project);
    await assert.rejects(initializeMachineStorage(home, home), /outside the project/);
    const root = path.join(home, '.opendevkit-browser-use');
    await fs.mkdir(root, { mode: 0o755 });
    await fs.chmod(root, 0o755);
    await assert.rejects(initializeMachineStorage(project, home), /not protected/);
    await fs.rmdir(root);
    await fs.symlink(project, root);
    await assert.rejects(initializeMachineStorage(project, home), /not protected/);
    await fs.chmod(home, 0o777);
    await assert.rejects(initializeMachineStorage(project, home), /Home directory/);
  });
