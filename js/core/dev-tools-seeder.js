/**
 * D.Mike — Dev-Tools seeder (dev-tools-seeder.js)
 *
 * Pure orchestration for the Settings → Dev-Tools "Alle Module + Beispiele
 * laden" button. DOM-free except for the calls into the injected `workspace`
 * (which owns the detached mount). Testable with fake registries/workspace.
 */

import { findExistingInstance, createInstance, isInstanceRefusal } from './router/instance-ops.js';

/**
 * Add every not-yet-present module to its derived phase and, if the module has
 * a catalog example, headlessly load the FIRST one into a detached instance.
 *
 * Idempotent: modules that already have an instance are skipped (no second
 * instance, no example reload). A failing `loadExample` for one module does not
 * abort the run — it is caught per module and the detached instance is always
 * disposed via `finally`.
 *
 * @param {object}   deps
 * @param {object}   deps.moduleRegistry   — exposes getAll(), getActiveCycle()
 * @param {object}   deps.examplesRegistry — exposes getForModule(id), load(id)
 * @param {object}   deps.stateManager
 * @param {object}   deps.eventBus
 * @param {object}   deps.workspace        — exposes instantiateDetached(), disposeDetached()
 * @returns {Promise<{ added: string[], examplesLoaded: string[], skipped: string[] }>}
 *   A module the instance rules refuse (e.g. completed project) is skipped.
 * @throws {Error} any error from creating an instance that is not a refusal
 *   (`isInstanceRefusal`) — the run stops there.
 */
export async function seedAllModules({
  moduleRegistry, examplesRegistry, stateManager, eventBus, workspace,
}) {
  const added = [];
  const examplesLoaded = [];
  const skipped = [];

  for (const def of moduleRegistry.getAll()) {
    if (findExistingInstance(stateManager, def.id)) {
      skipped.push(def.id);
      continue;
    }

    // `createInstance` wirft bei einer Absage (abgeschlossenes Projekt): das
    // Modul bleibt unangelegt und zählt als übersprungen, der Lauf geht weiter.
    // Jeder andere Fehler ist keine Absage, sondern ein Fehler: er bricht den
    // Lauf ab, `frame/dev-tools.js` meldet `settings.devtools.seedError`.
    let instanceId;
    try {
      instanceId = createInstance(stateManager, moduleRegistry, eventBus, def.id, def, { silent: true });
    } catch (err) {
      if (!isInstanceRefusal(err)) throw err;
      console.warn(`[DevTools] Skipped ${def.id}: ${err.reason}`);
      skipped.push(def.id);
      continue;
    }
    added.push(def.id);

    const ex = (await examplesRegistry.getForModule(def.id))[0];
    if (!ex) continue;                                 // module stays empty

    const instance = await workspace.instantiateDetached(instanceId, def.id);
    if (typeof instance?.loadExample !== 'function') {
      await workspace.disposeDetached(instanceId, instance);
      continue;
    }
    try {
      await instance.loadExample(await examplesRegistry.load(ex.id));
      examplesLoaded.push(def.id);
    } catch (err) {
      console.warn('[dev-tools-seeder] loadExample failed', def.id, err);
    } finally {
      await workspace.disposeDetached(instanceId, instance);
    }
  }

  return { added, examplesLoaded, skipped };
}
