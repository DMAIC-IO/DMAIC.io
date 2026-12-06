/**
 * D.Mike — module loss of a cycle switch (switch-impact.js)
 * Pure math for the cycle page (cycle.js): no DOM, no dialogs, so it loads
 * and is unit-tested in node.
 */

import { getPhaseIds } from '../../core/cycles/cycles.js';

/**
 * Pure module-loss math for a cycle switch. No I/O — `phases` is the already-read
 * `stateManager.get('phases')` object.
 * @param {string} fromCycle
 * @param {string} toCycle
 * @param {object} phases               - { [phaseId]: [{moduleId}], extras: [...] }
 * @param {import('../../core/module-registry.js').ModuleRegistry} moduleRegistry
 * @returns {{ lostPhases: string[], newAdded: string[], mapped: number, fallback: number }}
 */
export function computeSwitchImpact(fromCycle, toCycle, phases, moduleRegistry) {
  const oldPhases = getPhaseIds(fromCycle);
  const newPhases = getPhaseIds(toCycle);
  const lostPhases = oldPhases.filter(p => !newPhases.includes(p));
  const newAdded = newPhases.filter(p => !oldPhases.includes(p));

  let mapped = 0;
  let fallback = 0;
  const phasesObj = phases || {};
  for (const oldPhase of oldPhases) {
    for (const item of (phasesObj[oldPhase] || [])) {
      const def = moduleRegistry.get(item.moduleId);
      if (def && def.cycles && def.cycles[toCycle] && def.cycles[toCycle].phase) mapped++;
      else fallback++;
    }
  }
  fallback += (phasesObj.extras || []).length;

  return { lostPhases, newAdded, mapped, fallback };
}
