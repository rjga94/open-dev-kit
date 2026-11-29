'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { PopupLineage } = require(
  '../.opendevkit/modules/browser-use/browsers/chrome/popup-lineage.cjs'
);

test('preserves ownership through a closed intermediate popup and late registration', () => {
  const lineage = new PopupLineage();
  lineage.created('intermediate', 'task-a');
  lineage.created('nested', 'intermediate');
  lineage.destroyed('intermediate');
  lineage.register('task-a', 'project-a', 'task-a');
  lineage.register('task-b', 'project-b', 'task-b');
  lineage.created('popup-b', 'task-b');
  assert.deepEqual(lineage.owner('nested'), { projectId: 'project-a', taskId: 'task-a' });
  assert.deepEqual(lineage.activeTargets(), [
    { targetId: 'nested', owner: { projectId: 'project-a', taskId: 'task-a' } },
    { targetId: 'popup-b', owner: { projectId: 'project-b', taskId: 'task-b' } }
  ]);
});

test('rejects conflicting task roots and cyclic or inconsistent event history', () => {
  const lineage = new PopupLineage();
  lineage.created('popup', 'task-a');
  lineage.register('task-a', 'project-a', 'task-a');
  assert.throws(() => lineage.register('popup', 'project-b', 'task-b'), /conflicting/);
  assert.deepEqual(lineage.owner('popup'), { projectId: 'project-a', taskId: 'task-a' });
  assert.throws(() => lineage.created('popup', 'task-b'), /conflicting opener/);
  lineage.created('another', 'unknown-parent');
  lineage.register('another', 'project-b', 'task-b');
  assert.throws(() => lineage.created('unknown-parent', 'task-a'), /conflicting/);
  assert.deepEqual(lineage.owner('another'), { projectId: 'project-b', taskId: 'task-b' });
  lineage.created('one', 'two');
  assert.throws(() => lineage.created('two', 'one'), /cycle/);
  assert.throws(() => lineage.destroyed('unknown'), /no creation event/);
});
