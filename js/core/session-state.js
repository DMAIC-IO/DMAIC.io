/**
 * D.Mike — Session store: what a module view leaves behind for its return.
 *
 * Only the active view is in the DOM. Everything a view holds besides the saved
 * model — open cards, a filter, a zoom, a chosen file — goes through here while
 * the view is gone. In memory only: never saved, exported or part of `read()`,
 * and gone after a reload.
 *
 * The key is project AND instance: the same file imported twice gives two
 * projects with the same instance ids.
 */

/**
 * @typedef {object} SessionEntry
 * @property {(key: string) => any} get
 * @property {(key: string, value: any) => void} set  keeps the value by reference
 * @property {() => void} clear
 */

/**
 * @typedef {object} SessionStore
 * @property {(projectId: string, instanceId: string) => SessionEntry} of
 * @property {(projectId: string, instanceId: string) => void} drop
 * @property {(projectId: string) => void} dropProject
 */

/** @param {Map<string, any>} values @returns {SessionEntry} */
const entryOver = (values) => Object.freeze({
  get: (key) => values.get(key),
  set: (key, value) => { values.set(key, value); },
  clear: () => values.clear(),
});

/** @returns {SessionEntry} an entry no store knows, for views without a workspace */
export function createSessionEntry() { return entryOver(new Map()); }

/** @returns {SessionStore} */
export function createSessionStore() {
  /** @type {Map<string, Map<string, SessionEntry>>} */
  const projects = new Map();
  /** @param {string} projectId @param {string} instanceId */
  const drop = (projectId, instanceId) => {
    const entries = projects.get(projectId);
    entries?.get(instanceId)?.clear();
    entries?.delete(instanceId);
  };
  return {
    of(projectId, instanceId) {
      const entries = projects.get(projectId) ?? new Map();
      projects.set(projectId, entries);
      const entry = entries.get(instanceId) ?? createSessionEntry();
      entries.set(instanceId, entry);
      return entry;
    },
    drop,
    dropProject(projectId) {
      for (const instanceId of [...(projects.get(projectId)?.keys() ?? [])]) drop(projectId, instanceId);
      projects.delete(projectId);
    },
  };
}
