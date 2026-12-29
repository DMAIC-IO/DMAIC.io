/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'dot-plot',
  version: '1.0.0',
  icon: 'module.dot-plot',
  phase: 'data',
  group: 'visualize',
  uses: ['worksheet'],
  load: () => import('./viewmodel/viewmodel.js'),
  tables: () => import('./domain/tables.js'),
};
