'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

function overlaps(first, second) {
  const relative = path.relative(first, second);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) &&
    relative !== '..' && !path.isAbsolute(relative));
}

async function checkDirectoryAcl(directory) {
  if (directory.includes('\n') || directory.includes('\r')) {
    throw new Error('Browser storage directory ACL cannot be verified');
  }
  const options = { encoding: 'utf8', env: { LC_ALL: 'C' }, timeout: 5000 };
  let output;
  try {
    if (process.platform === 'darwin') {
      ({ stdout: output } = await execFileAsync('/bin/ls', ['-lde', directory], options));
      const lines = output.trimEnd().split('\n');
      if (!lines.shift()?.startsWith('d') ||
          lines.some(line => /\ballow\b/.test(line) || !/^\s*\d+: .+ deny .+$/.test(line))) {
        throw new Error('Directory has an unverified or granting ACL');
      }
    } else if (process.platform === 'linux') {
      let result;
      try {
        result = await execFileAsync('/usr/bin/getfacl', ['-cp', '--', directory], options);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        result = await execFileAsync('/bin/getfacl', ['-cp', '--', directory], options);
      }
      const lines = result.stdout.trim().split('\n');
      const expected = new Set(['user', 'group', 'other']);
      for (const line of lines) {
        const match = /^(user|group|other)::[rwx-]{3}$/.exec(line);
        if (!match || !expected.delete(match[1])) {
          throw new Error('Directory has an unverified or extended ACL');
        }
      }
      if (expected.size) throw new Error('Directory ACL is incomplete');
    } else {
      throw new Error('ACL verification is unavailable on this platform');
    }
  } catch (error) {
    throw new Error(`Browser storage directory ACL cannot be verified: ${directory}`, { cause: error });
  }
}

async function verifyProtectedDirectory(directory) {
  if (typeof process.getuid !== 'function') {
    throw new Error('Browser storage protection is not verified on this platform');
  }
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 ||
      stat.uid !== process.getuid()) {
    throw new Error(`Browser storage directory is not protected: ${directory}`);
  }
  await checkDirectoryAcl(directory);
}

async function protectedDirectory(directory) {
  try {
    await fs.mkdir(directory, { mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  await verifyProtectedDirectory(directory);
}

async function initializeMachineStorage(projectDirectory, homeDirectory = os.homedir()) {
  if (process.platform === 'win32' || typeof process.getuid !== 'function') {
    throw new Error('Browser storage protection is not verified on this platform');
  }
  if (!path.isAbsolute(projectDirectory) || !path.isAbsolute(homeDirectory)) {
    throw new TypeError('Absolute project and home directories are required');
  }
  const home = await fs.realpath(homeDirectory);
  const project = await fs.realpath(projectDirectory);
  const homeStat = await fs.stat(home);
  if (!homeStat.isDirectory() || !(await fs.stat(project)).isDirectory()) {
    throw new TypeError('Project and home paths must be directories');
  }
  if (homeStat.uid !== process.getuid() || (homeStat.mode & 0o022) !== 0) {
    throw new Error('Home directory does not safely contain browser storage');
  }
  await checkDirectoryAcl(home);
  const root = path.join(home, '.opendevkit-browser-use');
  if (overlaps(root, project) || overlaps(project, root)) {
    throw new Error('Browser storage must be outside the project');
  }
  await protectedDirectory(root);
  const profile = path.join(root, 'profile');
  const state = path.join(root, 'state');
  const diagnostics = path.join(root, 'diagnostics');
  for (const directory of [profile, state, diagnostics]) await protectedDirectory(directory);
  return { root, profile, state, diagnostics };
}

module.exports = { initializeMachineStorage, verifyProtectedDirectory };
