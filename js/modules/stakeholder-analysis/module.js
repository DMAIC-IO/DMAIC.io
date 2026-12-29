/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'stakeholder-analysis',
  version: '1.0.0',
  icon: 'module.stakeholder-analysis',
  phase: 'define',
  group: 'team',
  allowedPhases: ['define', 'improve'],
  cycles: {
    dmaic: { phase: 'define', allowedPhases: ['define', 'improve'] },
    dmadv: { phase: 'define', allowedPhases: ['define', 'design'] },
    eightd: { phase: 'team', allowedPhases: ['team', 'implementation'] },
  },
  load: () => import('./viewmodel/viewmodel.js'),
  tile: () => import('./tile/tile.js'),
};
