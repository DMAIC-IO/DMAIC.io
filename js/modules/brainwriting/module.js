/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'brainwriting',
  version: '1.0.0',
  icon: 'module.brainwriting',
  phase: 'improve',
  group: 'solutions',
  uses: ['solution-selection', 'morphological-box'],
  cycles: {
    dmaic: { phase: 'improve' },
    dmadv: { phase: 'design' },
    eightd: { phase: 'corrective' },
  },
  load: () => import('./viewmodel/viewmodel.js'),
  tile: () => import('./tile/tile.js'),
};
