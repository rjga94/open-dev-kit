'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function readChromeProfileLock(profileDirectory) {
  if (!path.isAbsolute(profileDirectory)) throw new TypeError('An absolute Chrome profile directory is required');
  if (!['darwin', 'linux'].includes(process.platform)) {
    throw new Error('Chrome profile lock inspection is unverified on this platform');
  }
  const lock = path.join(profileDirectory, 'SingletonLock');
  let link;
  try {
    const stat = await fs.lstat(lock);
    if (!stat.isSymbolicLink()) throw new Error('Chrome profile lock is not a symlink');
    link = await fs.readlink(lock);
  } catch (error) {
    if (error.code === 'ENOENT') return { status: 'missing' };
    throw error;
  }
  const match = /^(.*)-([1-9][0-9]*)$/.exec(link);
  const pid = Number(match?.[2]);
  if (!match || !match[1] || !Number.isSafeInteger(pid) || pid > 2147483647) {
    throw new Error('Chrome profile lock has an invalid owner');
  }
  if (match[1] !== os.hostname()) return { status: 'foreign-host' };
  try {
    process.kill(pid, 0);
    return { status: 'process-running', pid };
  } catch (error) {
    if (error.code === 'ESRCH') return { status: 'process-absent', pid };
    if (error.code === 'EPERM') return { status: 'process-inaccessible', pid };
    throw error;
  }
}

module.exports = { readChromeProfileLock };
