/**
 * D.Mike — route gate for module instances (route-gate.js)
 * DOM-free helper of createModule's route wiring (core/template-module.js).
 */

/**
 * Pure gate: returns true iff the given route store state belongs to the
 * specified module instance.  Used by createModule's generic onRouteChanged
 * wiring. Lives apart from template-module.js so it loads without Alpine
 * (unit-tested in node).
 *
 * @param {{ instanceId?: string, sub?: unknown } | null | undefined} store
 * @param {string} instanceId
 * @returns {boolean}
 */
export function shouldApplyRoute(store, instanceId) {
  return Boolean(store && store.instanceId === instanceId);
}
