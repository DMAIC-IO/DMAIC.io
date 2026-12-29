/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'data-collection-plan',
  version: '1.0.0',
  icon: 'module.data-collection-plan',
  phase: 'measure',
  group: 'collect',
  uses: ['worksheet', 'pareto'],
  cycles: {
    dmaic: { phase: 'measure' },
    dmadv: { phase: 'measure' },
    eightd: { phase: 'problem' },
  },
  load: () => import('./viewmodel/viewmodel.js'),
  tables: () => import('./domain/tables.js'),
};
