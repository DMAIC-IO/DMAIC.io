/**
 * The TRIZ modules: where each cycle offers them.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../test-utils.js';
import { ModuleRegistry } from '../../js/core/module-registry.js';
import { allowedPhasesFor } from '../../js/core/router/instance-ops.js';
import nineWindows from '../../js/modules/triz-9-windows/module.js';
import contradictionMatrix from '../../js/modules/triz-contradiction-matrix/module.js';
import evolutionTrends from '../../js/modules/triz-evolution-trends/module.js';
import functionAnalysis from '../../js/modules/triz-function-analysis/module.js';
import ifr from '../../js/modules/triz-ifr/module.js';
import physicalContradiction from '../../js/modules/triz-physical-contradiction/module.js';
import resources from '../../js/modules/triz-resources/module.js';
import sufield from '../../js/modules/triz-sufield/module.js';

const TRIZ = [nineWindows, contradictionMatrix, evolutionTrends, functionAnalysis, ifr, physicalContradiction, resources, sufield];
const PHASES = { dmaic: 'improve', dmadv: 'design', eightd: 'corrective' };

suite('TRIZ modules: phase per cycle', () => {
  for (const [cycle, phase] of Object.entries(PHASES)) {
    test(`${cycle}: all eight under "${phase}", none under "extras"`, () => {
      assertEqual(TRIZ.length, 8);
      for (const def of TRIZ) assertDeepEqual(allowedPhasesFor(def, cycle), [phase], def.id);
      const registry = new ModuleRegistry();
      for (const def of TRIZ) registry.register(def);
      assertDeepEqual(registry.getByCycleAndPhase(cycle, 'extras'), []);
      assertEqual(registry.getByCycleAndPhase(cycle, phase).length, 8);
    });
  }
});
