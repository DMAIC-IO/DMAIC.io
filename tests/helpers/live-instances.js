/**
 * A stand-in for the instances service (js/core/instances.js) in tests of the API surface:
 * every instance counts as mounted, reads and writes go to the viewmodel `resolve` names.
 * @param {(id: string) => any} resolve viewmodel of an instance (or a promise of it); without one the service
 *   throws `unknown_instance`, as the real one does when mounting takes too long
 * @returns {{ read: Function, write: Function }}
 */
export function liveInstances(resolve) {
  const need = async (id) => {
    const vm = await resolve(id);
    if (!vm) throw Object.assign(new Error('unknown_instance'), { code: 'unknown_instance' });
    return vm;
  };
  return {
    async read(id, options, assertScope) {
      const vm = await need(id);
      assertScope?.();
      return vm.read(options);
    },
    async write(id, fn, assertScope) {
      const vm = await need(id);
      assertScope?.();
      return { mounted: true, result: fn(vm.model) };
    },
  };
}
