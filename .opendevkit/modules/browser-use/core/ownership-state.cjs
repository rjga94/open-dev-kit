'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

async function projectKey(projectDirectory) {
  if (!path.isAbsolute(projectDirectory)) throw new TypeError('An absolute project directory is required');
  const resolved = await fs.realpath(projectDirectory);
  if (!(await fs.stat(resolved)).isDirectory()) throw new TypeError('Project path is not a directory');
  return createHash('sha256').update(resolved).digest('hex');
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateOwnership(state) {
  if (!isRecord(state) || state.version !== 1 ||
      typeof state.browserId !== 'string' || !state.browserId ||
      !isRecord(state.projects)) {
    throw new Error('Invalid browser ownership state');
  }
  if (state.chrome !== undefined &&
      (!isRecord(state.chrome) || !Number.isSafeInteger(state.chrome.pid) || state.chrome.pid < 1 ||
       !Number.isSafeInteger(state.chrome.port) || state.chrome.port < 1 || state.chrome.port > 65535)) {
    throw new Error('Invalid Chrome ownership state');
  }
  const windows = new Map();
  const targets = new Set();
  for (const [key, project] of Object.entries(state.projects)) {
    if (!/^[a-f0-9]{64}$/.test(key) || !isRecord(project) ||
        !Number.isSafeInteger(project.windowId) || project.windowId < 1 ||
        typeof project.anchorTargetId !== 'string' || !project.anchorTargetId ||
        !isRecord(project.taskTabs)) {
      throw new Error('Invalid project window ownership state');
    }
    if (windows.has(project.windowId)) throw new Error('Project windows have conflicting ownership');
    windows.set(project.windowId, key);
    if (targets.has(project.anchorTargetId)) throw new Error('Browser targets have conflicting ownership');
    targets.add(project.anchorTargetId);
  }
  for (const [key, project] of Object.entries(state.projects)) {
    for (const [target, tab] of Object.entries(project.taskTabs)) {
      if (!target || targets.has(target)) throw new Error('Browser targets have conflicting ownership');
      if (!isRecord(tab) || typeof tab.taskId !== 'string' || !tab.taskId ||
          !Number.isSafeInteger(tab.windowId) || tab.windowId < 1) {
        throw new Error('Invalid task tab ownership state');
      }
      if (windows.has(tab.windowId) && windows.get(tab.windowId) !== key) {
        throw new Error('Project windows have conflicting ownership');
      }
      windows.set(tab.windowId, key);
      targets.add(target);
    }
  }
  return state;
}

async function readOwnership(stateDirectory) {
  const file = path.join(stateDirectory, 'ownership.json');
  let contents;
  try {
    contents = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  let state;
  try {
    state = JSON.parse(contents);
  } catch (error) {
    throw new Error('Browser ownership state is not valid JSON', { cause: error });
  }
  return validateOwnership(state);
}

async function writeAtomicJson(stateDirectory, filename, value) {
  if (!path.isAbsolute(stateDirectory) || typeof filename !== 'string' || !filename ||
      filename === '.' || filename === '..' || path.basename(filename) !== filename) {
    throw new TypeError('An absolute state directory and filename are required');
  }
  const file = path.join(stateDirectory, filename);
  const temporary = path.join(stateDirectory, `.${filename}-${randomUUID()}.tmp`);
  let created = false;
  try {
    const handle = await fs.open(temporary, 'wx', 0o600);
    created = true;
    try {
      await handle.writeFile(`${JSON.stringify(value)}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temporary, file);
    created = false;
    const directory = await fs.open(stateDirectory, 'r');
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  } catch (error) {
    if (created) {
      try {
        await fs.unlink(temporary);
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Browser state write and cleanup failed');
      }
    }
    throw error;
  }
}

async function writeOwnership(stateDirectory, state) {
  validateOwnership(state);
  await writeAtomicJson(stateDirectory, 'ownership.json', state);
}

module.exports = { projectKey, readOwnership, validateOwnership, writeAtomicJson, writeOwnership };
