/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'risk-register',
  version: '1.0.0',
  icon: 'module.risk-register',
  phase: 'improve',
  group: 'solutions',
  uses: ['project-charter', 'todo'],
  cycles: {
    dmaic: { phase: 'improve' },
    dmadv: { phase: 'design' },
    eightd: { phase: 'corrective', allowedPhases: ['corrective', 'implementation'] },
  },
  load: () => import('./viewmodel/viewmodel.js'),
};
