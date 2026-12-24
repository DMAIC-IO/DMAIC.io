/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'transformed-imr-chart',
  version: '2.0.0',
  icon: 'module.transformed-imr-chart',
  phase: 'control',
  group: 'charts',
  allowedPhases: ['control', 'improve'],
  cycles: {
    dmaic: { phase: 'control', allowedPhases: ['control', 'improve'] },
    dmadv: { phase: 'verify', allowedPhases: ['verify'] },
    eightd: { phase: 'implementation', allowedPhases: ['implementation', 'prevent'] },
  },
  uses: ['worksheet'],
  load: () => import('./viewmodel/viewmodel.js'),
  tables: () => import('./domain/tables.js'),
};
