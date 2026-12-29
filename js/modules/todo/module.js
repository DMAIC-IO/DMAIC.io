/** @type {import('../../core/module-descriptor.js').ModuleDescriptor} */
export default {
  id: 'todo',
  version: '1.0.0',
  icon: 'module.todo',
  phase: 'define',
  group: 'team',
  allowedPhases: ['define', 'measure', 'analyze', 'improve', 'control'],
  cycles: {
    dmaic: { phase: 'define', allowedPhases: ['define', 'measure', 'analyze', 'improve', 'control'] },
    dmadv: { phase: 'define', allowedPhases: ['define', 'measure', 'analyze', 'design', 'verify'] },
    eightd: { phase: 'team', allowedPhases: ['prepare', 'team', 'problem', 'containment', 'rootcause', 'corrective', 'implementation', 'prevent', 'recognize'] },
  },
  load: () => import('./viewmodel/viewmodel.js'),
  tile: () => import('./tile/tile.js'),
};
