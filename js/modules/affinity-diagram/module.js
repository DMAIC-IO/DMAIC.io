/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'affinity-diagram',
  version: '1.0.0',
  icon: 'module.affinity-diagram',
  phase: 'define',
  group: 'customer',
  uses: ['voc-ctx-tree'],
  cycles: {
    dmaic: { phase: 'define' },
    dmadv: { phase: 'define' },
    eightd: { phase: 'problem' },
  },
  load: () => import('./viewmodel/viewmodel.js'),
};
