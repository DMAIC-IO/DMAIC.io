/**
 * D.Mike — The Alpine instance of the module core (alpine-instance.js)
 *
 * `createModule` (core/template-module.js) defines a module without Alpine:
 * validation, `loadDetached`, `readDetached` and the example loaders run in
 * node. Only mounting and the runtime methods need Alpine; they read it here.
 * The app entry (`app.js`) and the unit test runner (`tests/runner.html`)
 * provide it once, before anything mounts. Importing `@alpinejs/csp` here
 * instead would pull the DOM-bound Alpine build into every module definition.
 */

/** @type {any} */
let instance = null;

/**
 * Hand the Alpine instance to the module core.
 * @param {any} alpine  the default export of `@alpinejs/csp`
 * @returns {void}
 */
export function provideAlpine(alpine) { instance = alpine; }

/**
 * The provided Alpine instance.
 * @returns {any}
 * @throws {Error} if nothing provided it (an entry point without `provideAlpine`)
 */
export function alpine() {
  if (!instance) throw new Error('Alpine not provided: call provideAlpine(Alpine) at the entry point before mounting a module');
  return instance;
}
