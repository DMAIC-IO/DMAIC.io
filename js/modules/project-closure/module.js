/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'project-closure',
  version: '1.0.0',
  icon: 'module.project-closure',
  phase: 'control',
  uses: ['todo'],
  cycles: {
    dmaic: { phase: 'control' },
    dmadv: { phase: 'verify' },
    eightd: { phase: 'recognize' },
  },
  load: () => import('./viewmodel/viewmodel.js'),
};
