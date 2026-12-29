/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'benefit-tracking',
  version: '1.0.0',
  icon: 'module.benefit-tracking',
  phase: 'control',
  uses: ['project-charter'],
  cycles: {
    dmaic: { phase: 'control', allowedPhases: ['control', 'define', 'improve'] },
    dmadv: { phase: 'verify', allowedPhases: ['verify', 'define', 'design'] },
    eightd: { phase: 'recognize' },
  },
  load: () => import('./viewmodel/viewmodel.js'),
  tables: () => import('./domain/tables.js'),
  tile: () => import('./tile/tile.js'),
};
