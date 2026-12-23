/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'attribute-capability',
  version: '1.0.0',
  icon: 'module.attribute-capability',
  phase: 'measure',
  group: 'capability',
  cycles: {
    dmaic: { phase: 'measure', allowedPhases: ['measure', 'improve'] },
    dmadv: { phase: 'measure', allowedPhases: ['measure', 'verify'] },
    eightd: { phase: 'problem', allowedPhases: ['problem', 'implementation'] },
  },
  uses: ['worksheet'],
  load: () => import('./viewmodel/viewmodel.js'),
  tile: () => import('./tile/tile.js'),
  tables: () => import('./domain/tables.js'),
};
