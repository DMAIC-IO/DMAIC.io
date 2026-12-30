import { uid } from '../uid.js';
import { readItem, writeItem } from './local-store.js';
import { mergeSettings } from './merge-settings.js';

const SETTINGS_STAMP = '_dmikeSettingsImport';
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @typedef {import('./storage-adapter.js').ImportedSettings} ImportedSettings */
/** @typedef {{ value: object|null, id?: string, lineage?: string, revision?: number, edits?: Record<string, string> }} BrowserSettings */

/**
 * Read regular browser settings and their storage-only receipt and edit data.
 * @param {string} namespace
 * @returns {BrowserSettings}
 */
export function readBrowserSettings(namespace) {
  try {
    const stored = JSON.parse(readItem(`${namespace}settings`));
    if (isObject(stored)) {
      const { [SETTINGS_STAMP]: stamp, ...value } = stored;
      if (stamp?.namespace !== namespace) return { value };
      const { id, lineage, revision, edits } = stamp;
      return { value, id, lineage, revision, edits: isObject(edits) ? edits : undefined };
    }
  } catch { /* unreadable settings can be replaced */ }
  return { value: null };
}

/** @param {BrowserSettings} browser @param {ImportedSettings} imported */
function includesReceipt(browser, imported) {
  if (!imported.id) return !browser.id && browser.revision === imported.revision;
  return browser.id === imported.id || (imported.lineage && browser.lineage === imported.lineage
    && browser.revision > imported.revision);
}

/** @param {object} before @param {object} after @param {string[]} [parent] @returns {string[][]} */
function changedPaths(before, after, parent = []) {
  const paths = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const prior = Object.hasOwn(before, key) ? before[key] : undefined;
    const value = Object.hasOwn(after, key) ? after[key] : undefined;
    const path = [...parent, key];
    if (isObject(value) && (isObject(prior) || Object.keys(value).length)) {
      for (const nested of changedPaths(isObject(prior) ? prior : {}, value, path)) paths.push(nested);
    } else if (JSON.stringify(prior) !== JSON.stringify(value)) {
      paths.push(path);
    }
  }
  return paths;
}

/** @param {object} target @param {object} source @param {string[]} path @returns {object} */
function applyEdit(target, source, [key, ...tail]) {
  const out = { ...target };
  const hasValue = Object.hasOwn(source, key);
  if (tail.length) {
    const from = hasValue && isObject(source[key]) ? source[key] : {};
    const hasTarget = Object.hasOwn(out, key) && isObject(out[key]);
    const next = applyEdit(hasTarget ? out[key] : {}, from, tail);
    return hasTarget || Object.keys(next).length ? { ...out, [key]: next } : out;
  }
  if (hasValue) {
    const value = source[key];
    // An empty object initializes a missing branch. It leaves concurrent
    // entries in an existing object alone.
    if (isObject(value) && !Object.keys(value).length && Object.hasOwn(out, key) && isObject(out[key])) return out;
    return { ...out, [key]: value };
  }
  delete out[key];
  return out;
}

/** @param {BrowserSettings} browser @param {ImportedSettings} imported @returns {object} */
function reconcile(browser, imported) {
  if (!browser.value) return imported.value;
  if (!browser.edits) return mergeSettings(imported.browserBase, browser.value, imported.value);
  let value = imported.value;
  for (const [encoded, edit] of Object.entries(browser.edits)) {
    if (imported.browserEdits?.[encoded] === edit) continue;
    let path;
    try { path = JSON.parse(encoded); } catch { continue; }
    if (Array.isArray(path) && path.length && path.every(key => typeof key === 'string')) {
      value = applyEdit(value, browser.value, path);
    }
  }
  return value;
}

/**
 * Combine committed import settings with ordinary edits made by a tab that
 * has yet to see that receipt.
 * @param {string} namespace
 * @param {ImportedSettings|null} imported
 * @returns {BrowserSettings}
 */
export function readRevisionedSettings(namespace, imported) {
  const browser = readBrowserSettings(namespace);
  if (!imported || includesReceipt(browser, imported)) return browser;
  const { id, lineage, revision } = imported;
  return { ...browser, id, lineage, revision, value: reconcile(browser, imported) };
}

/**
 * Persist regular settings synchronously and record which fields the tab
 * actually edited, independent of any default values materialized on save.
 * @param {string} namespace
 * @param {ImportedSettings|null} imported
 * @param {object} base
 * @param {object} value
 * @returns {boolean}
 */
export function writeRevisionedSettings(namespace, imported, base, value) {
  const { id, lineage, revision, edits, value: stored } = readRevisionedSettings(namespace, imported);
  const paths = changedPaths(base, value);
  const settings = stored === null ? value : paths.reduce((current, path) => applyEdit(current, value, path), stored);
  const nextEdits = { ...edits };
  if (paths.length) {
    const edit = uid();
    for (const path of paths) nextEdits[JSON.stringify(path)] = edit;
  }
  const stamp = { namespace, id, lineage, revision, edits: nextEdits };
  return writeItem(`${namespace}settings`, JSON.stringify({ ...settings, [SETTINGS_STAMP]: stamp }));
}
