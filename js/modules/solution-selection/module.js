/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'solution-selection',
  version: '1.0.0',
  icon: 'module.solution-selection',
  phase: 'improve',
  group: 'solutions',
  uses: ['morphological-box', 'pairwise-comparison', 'todo'],
  cycles: {
    dmaic: { phase: 'improve' },
    dmadv: { phase: 'design', allowedPhases: ['design', 'analyze'] },
    eightd: { phase: 'corrective' },
  },
  load: () => import('./viewmodel/viewmodel.js'),
  tables: () => import('./domain/tables.js'),
};
