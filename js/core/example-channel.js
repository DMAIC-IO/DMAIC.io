/**
 * D.Mike — core-only channel for loading examples (example-channel.js)
 *
 * The workspace puts it on each module context under this Symbol key; only
 * the example loader in `template-module.js` reads it. A module that writes
 * through `ctx.instances.interact` cannot take over the background toast
 * this way: the public `interact` options do not carry it.
 *
 * Shape of `ctx[EXAMPLE_CHANNEL]`:
 * - `interact(stack, report)`: runs a module stack in the background without
 *   activating newly created instances. Changed, undisplayed instances go to
 *   `report(ids)` for the example loader’s success message;
 * - `notifyBackground(ids)`: the background toast for ids that the loader
 *   collected but could not name in its own message.
 */

/**
 * Key of the example channel on the module context.
 * @type {symbol}
 */
export const EXAMPLE_CHANNEL = Symbol('exampleChannel');

/**
 * @typedef {{
 *   interact: (stack: any, report: (ids: string[]) => void) => Promise<any>,
 *   notifyBackground: (ids: string[]) => void,
 * }} ExampleChannel
 */
