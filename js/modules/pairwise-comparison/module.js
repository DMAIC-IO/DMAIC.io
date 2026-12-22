/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'pairwise-comparison',
  version: '1.0.0',
  icon: 'module.pairwise-comparison',
  phase: 'analyze',
  group: 'statistics',
  cycles: {
    dmaic: { phase: 'analyze', allowedPhases: ['analyze', 'define', 'measure', 'improve', 'control'] },
    dmadv: { phase: 'analyze', allowedPhases: ['analyze', 'define', 'measure', 'design', 'verify'] },
    eightd: {
      phase: 'rootcause',
      allowedPhases: ['rootcause', 'prepare', 'team', 'problem', 'containment', 'corrective', 'implementation', 'prevent', 'recognize'],
    },
  },
  uses: ['voc-ctx-tree'],
  load: () => import('./viewmodel/viewmodel.js'),
};
