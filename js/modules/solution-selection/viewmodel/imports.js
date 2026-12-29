/**
 * D.Mike — Solution selection: taking over concepts and criteria (view part).
 *
 * Concepts come from the morphological boxes, criteria with suggested weights
 * from a pairwise comparison, both through `ctx.instances`. A dialog offers the
 * choice; confirmed, one command writes a copy in one history step. Nothing
 * stays linked: removing the source later changes nothing here.
 */
import { commandErrorText } from '../../../core/command-directives.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { conceptNote, listMorphologicalConcepts } from '../domain/concepts.js';
import { criteriaRows } from '../domain/criteria-import.js';
import { originKey } from '../domain/keys.js';

const BOX = 'morphological-box';
const COMPARISON = 'pairwise-comparison';

/**
 * @typedef {{ key: string, name: string, shownName: string, note: string, origin: { instanceId: string, conceptId: string },
 *   source: string, complete: boolean, conflict: boolean }} ConceptOption
 * @typedef {{ instanceId: string, label: string, done: boolean, read: any }} ComparisonOption
 * @typedef {import('../domain/criteria-import.js').CriteriaRow & { key: string }} CriterionOption
 */

/** @type {import('./state.types.js').SolutionSelectionViewFn} */
export const importsView = (ctx) => {
  /** @type {(() => void)|null} */
  let onModules = null;
  /** A dialog is being prepared or open. */
  let busy = false;

  /**
   * Instances of a module with the name shown for them.
   * @param {string} module @param {(n: number) => string} numbered @returns {{ instanceId: string, label: string }[]}
   */
  const sources = (module, numbered) => ctx.instances.list({ modules: [module] })
    .map((/** @type {any} */ info, /** @type {number} */ i) => ({ instanceId: info.instanceId, label: info.title || numbered(i + 1) }));

  /**
   * Read the sources, then lend the form to the dialog; one dialog at a time.
   * @param {any} vm @param {{ ref: 'conceptForm'|'criteriaForm', titleKey: string, prepare: () => Promise<boolean>, apply: () => boolean }} opts
   *   `prepare` returns false when there is nothing to show
   */
  const openImport = async (vm, { ref, titleKey, prepare, apply }) => {
    if (busy) return;
    busy = true;
    const opener = document.activeElement;
    try {
      let ready = false;
      try {
        ready = await prepare();
      } catch (err) {
        console.warn('[solution-selection] reading the import source failed', err);
        ctx.notify(vm.t('importFailed'), 'error');
      }
      if (!ready) return;
      vm.state.openForm = ref;
      // The dialog borrows the form only after its rows are rendered.
      await vm.$nextTick();
      await ctx.dialog.form({ title: vm.t(titleKey), content: vm.$refs[ref], confirmLabel: vm.t('importConfirm'), onConfirm: apply });
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    } finally {
      busy = false;
      vm.state.openForm = null;
    }
  };

  /**
   * Run an import command; a refusal is shown and keeps the dialog open.
   * @param {any} vm @param {() => number} run @param {string} doneKey @returns {boolean} close the dialog
   */
  const applyImport = (vm, run, doneKey) => {
    try {
      ctx.notify(vm.t(doneKey, { n: run() }), 'success');
      return true;
    } catch (err) {
      ctx.notify(commandErrorText(vm._ui, err), 'error');
      return false;
    }
  };

  return {
    init() {
      onModules = () => {
        this.state.hasBox = sources(BOX, String).length > 0;
        this.state.hasComparison = sources(COMPARISON, String).length > 0;
      };
      onModules();
      ctx.eventBus.on('module:added', onModules);
      ctx.eventBus.on('module:removed', onModules);
    },
    destroy() {
      if (!onModules) return;
      ctx.eventBus.off('module:added', onModules);
      ctx.eventBus.off('module:removed', onModules);
      onModules = null;
    },

    // ─── Concepts ─────────────────────────────────────────
    /** Why no concepts can be taken over, else `null`. @returns {string|null} */
    get conceptsBlocked() { return readOnlyReason(this.model) ?? (this.state.hasBox ? null : this.t('conceptsNoSource')); },
    /** @param {ConceptOption} option @returns {boolean} */
    isConceptKnown(option) {
      return this.model.alternatives.some((/** @type {any} */ a) => a.origin !== null && originKey(a.origin) === option.key);
    },
    /** What speaks against a concept, or where it is already. @param {ConceptOption} option @returns {string} */
    conceptMark(option) {
      if (this.isConceptKnown(option)) return this.t('conceptKnown');
      return [option.complete ? '' : this.t('conceptIncomplete'), option.conflict ? this.t('conceptConflict') : ''].filter(Boolean).join(', ');
    },
    /** @returns {Promise<void>} */
    async openConceptImport() {
      await openImport(this, {
        ref: 'conceptForm',
        titleKey: 'importConcepts',
        prepare: async () => {
          const boxes = sources(BOX, (n) => this.t('boxNumber', { n }));
          const concepts = await listMorphologicalConcepts(ctx.instances);
          /** @type {ConceptOption[]} */
          const options = concepts.map((c) => {
            const origin = { instanceId: c.instanceId, conceptId: c.conceptId };
            const n = concepts.filter((x) => x.instanceId === c.instanceId).indexOf(c) + 1;
            return {
              key: originKey(origin),
              name: c.name.trim(),
              shownName: c.name.trim() || this.t('unnamedConcept', { n }),
              note: conceptNote(c.picks),
              origin,
              source: boxes.length > 1 ? boxes.find((b) => b.instanceId === c.instanceId)?.label ?? '' : '',
              complete: c.complete,
              conflict: c.conflictCount > 0,
            };
          });
          if (options.length === 0) {
            ctx.notify(this.t('conceptsNone'), 'info');
            return false;
          }
          this.state.concepts = options;
          this.state.pickedConcepts = options.filter((o) => o.complete && !o.conflict && !this.isConceptKnown(o)).map((o) => o.key);
          return true;
        },
        apply: () => this.applyConcepts(),
      });
    },
    /** Append the chosen concepts. @returns {boolean} close the dialog */
    applyConcepts() {
      const concepts = this.state.concepts
        .filter((/** @type {ConceptOption} */ o) => this.state.pickedConcepts.includes(o.key))
        .map((/** @type {ConceptOption} */ { name, note, origin }) => ({ name, note, origin: { ...origin } }));
      if (concepts.length === 0) return true;
      return applyImport(this, () => this.model.importConcepts({ concepts }), 'conceptsImported');
    },

    // ─── Criteria ─────────────────────────────────────────
    /** Why no criteria can be taken over, else `null`. @returns {string|null} */
    get criteriaBlocked() { return readOnlyReason(this.model) ?? (this.state.hasComparison ? null : this.t('criteriaNoSource')); },
    /** Radio group name, one per instance. */
    get comparisonGroup() { return `${ctx.instanceId}-comparison`; },
    /** @param {string} instanceId @returns {boolean} */
    isComparison(instanceId) { return this.state.comparisonId === instanceId; },
    /** The criteria of the chosen comparison with their suggested weights. @returns {CriterionOption[]} */
    get criterionOptions() {
      const chosen = this.state.comparisons.find((/** @type {ComparisonOption} */ c) => c.instanceId === this.state.comparisonId);
      return chosen ? criteriaRows(chosen.read, this.model.criteria).map((r, i) => ({ ...r, key: String(i) })) : [];
    },
    /** @param {CriterionOption} option @returns {string} new weight, with the old one where it changes */
    importWeightText(option) {
      return option.oldWeight === null || option.oldWeight === option.weight
        ? String(option.weight)
        : this.t('weightChange', { from: option.oldWeight, to: option.weight });
    },
    /** Choose a comparison with all its criteria that can be taken over. @param {string|null} instanceId */
    showComparison(instanceId) {
      this.state.comparisonId = instanceId;
      this.state.pickedCriteria = this.criterionOptions.filter((/** @type {CriterionOption} */ o) => !o.blocked).map((/** @type {CriterionOption} */ o) => o.key);
    },
    /** @returns {Promise<void>} */
    async openCriteriaImport() {
      await openImport(this, {
        ref: 'criteriaForm',
        titleKey: 'importCriteria',
        prepare: async () => {
          const found = sources(COMPARISON, (n) => this.t('comparisonNumber', { n }));
          const options = await Promise.all(found.map(async (s) => {
            const read = await ctx.instances.read(s.instanceId);
            return { ...s, done: read.result !== null, read };
          }));
          this.state.comparisons = options;
          this.showComparison(options.find((o) => o.done)?.instanceId ?? null);
          return options.length > 0;
        },
        apply: () => this.applyCriteria(),
      });
    },
    /** Write the chosen criteria and weights. @returns {boolean} close the dialog */
    applyCriteria() {
      const criteria = this.criterionOptions
        .filter((/** @type {CriterionOption} */ o) => !o.blocked && this.state.pickedCriteria.includes(o.key))
        .map((/** @type {CriterionOption} */ { criterionId, name, weight }) => ({ criterionId, name, weight }));
      if (criteria.length === 0) return true;
      return applyImport(this, () => this.model.importCriteria({ criteria }), 'criteriaImported');
    },
  };
};
