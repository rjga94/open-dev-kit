'use strict';

class PopupLineage {
  constructor() {
    this.targets = new Map();
    this.roots = new Map();
  }

  register(targetId, projectId, taskId) {
    if (![targetId, projectId, taskId].every(value => typeof value === 'string' && value)) {
      throw new TypeError('A task target and its project and task identifiers are required');
    }
    const previous = this.roots.get(targetId);
    if (previous && (previous.projectId !== projectId || previous.taskId !== taskId)) {
      throw new Error('Popup target has conflicting task ownership');
    }
    this.roots.set(targetId, { projectId, taskId });
    try {
      this.validate();
    } catch (error) {
      if (previous) this.roots.set(targetId, previous);
      else this.roots.delete(targetId);
      throw error;
    }
  }

  created(targetId, openerId) {
    if (typeof targetId !== 'string' || !targetId ||
        (openerId !== undefined && (typeof openerId !== 'string' || !openerId))) {
      throw new TypeError('Invalid popup target event');
    }
    const previous = this.targets.get(targetId);
    if (previous) {
      if (previous.openerId !== openerId) throw new Error('Popup target has conflicting opener history');
      return;
    }
    this.targets.set(targetId, { openerId, active: true });
    try {
      this.validate();
    } catch (error) {
      this.targets.delete(targetId);
      throw error;
    }
  }

  destroyed(targetId) {
    const target = this.targets.get(targetId);
    if (!target) throw new Error('Popup target destruction has no creation event');
    target.active = false;
  }

  owner(targetId) {
    let current = targetId;
    let owner;
    const visited = new Set();
    while (current) {
      if (visited.has(current)) throw new Error('Popup opener history contains a cycle');
      visited.add(current);
      const root = this.roots.get(current);
      if (root) {
        if (owner && (owner.projectId !== root.projectId || owner.taskId !== root.taskId)) {
          throw new Error('Popup target has conflicting task ownership');
        }
        owner = root;
      }
      current = this.targets.get(current)?.openerId;
    }
    return owner && { ...owner };
  }

  activeTargets() {
    return [...this.targets]
      .filter(([, target]) => target.active)
      .map(([targetId]) => ({ targetId, owner: this.owner(targetId) }))
      .filter(target => target.owner);
  }

  validate() {
    for (const target of this.targets.keys()) this.owner(target);
    for (const target of this.roots.keys()) this.owner(target);
  }
}

module.exports = { PopupLineage };
