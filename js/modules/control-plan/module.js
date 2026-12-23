/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'control-plan',
  version: '1.0.0',
  icon: 'module.control-plan',
  uses: [
    'control-chart', 'attribute-control-chart', 'rare-event-chart', 'short-run-chart', 'time-weighted-chart',
    'multivariate-control-chart', 'transformed-imr-chart', 'fmea', 'worksheet',
  ],
  phase: 'control',
  allowedPhases: ['control'],
  cycles: {
    dmaic: { phase: 'control', allowedPhases: ['control'] },
    dmadv: { phase: 'verify', allowedPhases: ['verify'] },
    eightd: { phase: 'implementation', allowedPhases: ['implementation', 'prevent'] },
  },
  load: () => import('./viewmodel/viewmodel.js'),
  tile: () => import('./tile/tile.js'),
};
