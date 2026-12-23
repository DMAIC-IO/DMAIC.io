/**
 * D.Mike — C&E matrix: taking over inputs and outputs from a SIPOC or a
 * process map (view part).
 *
 * The sources come through `ctx.instances`. A dialog offers their inputs and
 * outputs; confirmed, `importEntries` writes a copy in one history step.
 * Nothing stays linked: a later change of the source changes nothing here.
 */
import { commandErrorText } from '../../../core/command-directives.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { entriesFromProcessMap, entriesFromSipoc, knownAs } from '../domain/import.js';

/**
 * @typedef {'inputs'|'outputs'} Axis
 * @typedef {{ key: string, axis: Axis, name: string, step: string }} ImportOption
 * @typedef {{ instanceId: string, label: string, options: ImportOption[] }} ImportSource
 */

/** The modules entries come from, in the order of the dialog. */
const KINDS = [
  { module: 'sipoc', numbered: 'sipocNumber', entriesOf: entriesFromSipoc },
  { module: 'process-map', numbered: 'processMapNumber', entriesOf: entriesFromProcessMap },
];

/** @type {readonly Axis[]} */
const AXES = ['inputs', 'outputs'];

/** @type {import('./state.types.js').CeMatrixViewFn} */
export const importView = (ctx) => {
  /** A dialog is being prepared or open. */
  let busy = false;

  /** Read every source of the project. @param {any} vm @returns {Promise<ImportSource[]>} */
  const readSources = (vm) => Promise.all(KINDS.flatMap(({ module, numbered, entriesOf }) => ctx.instances.list({ modules: [module] })
    .map(async (/** @type {any} */ info, /** @type {number} */ i) => {
      const entries = entriesOf(await ctx.instances.read(info.instanceId));
      return {
        instanceId: info.instanceId,
        label: info.title || vm.t(numbered, { n: i + 1 }),
        options: AXES.flatMap((axis) => entries[axis].map(({ name, step = '' }, n) => ({ key: `${axis}:${n}`, axis, name, step }))),
      };
    })));

  return {
    /** The groups of the dialog. @returns {ReadonlyArray<Axis>} */
    get importAxes() { return AXES; },
    /** Radio group name, one per instance. */
    get sourceGroup() { return `${ctx.instanceId}-source`; },
    /** @returns {boolean} */
    get hasSourceChoice() { return this.state.sources.length > 1; },
    /** @returns {ImportOption[]} entries of the chosen source */
    get importOptions() {
      return this.state.sources.find((/** @type {ImportSource} */ s) => s.instanceId === this.state.sourceId)?.options ?? [];
    },
    /** @param {Axis} axis @returns {ImportOption[]} */
    optionsOf(axis) { return this.importOptions.filter((/** @type {ImportOption} */ o) => o.axis === axis); },
    /** @param {Axis} axis @returns {string} */
    axisLabel(axis) { return this.t(axis === 'inputs' ? 'importInputs' : 'importOutputs'); },
    /** @param {ImportSource} source @returns {boolean} */
    isSource(source) { return this.state.sourceId === source.instanceId; },
    /** @param {ImportSource} source @returns {boolean} */
    isSourceEmpty(source) { return source.options.length === 0; },
    /** @param {ImportOption} option @returns {boolean} already a row or column */
    isEntryKnown(option) { return knownAs(this.model, option.axis, option) === 'same'; },
    /** Why an entry is locked or not preselected, else empty. @param {ImportOption} option @returns {string} */
    entryMark(option) {
      const known = knownAs(this.model, option.axis, option);
      return known === null ? '' : this.t(known === 'same' ? 'importKnown' : 'importKnownName');
    },
    /** Choose a source with all its entries of a new name. @param {string|null} instanceId */
    showSource(instanceId) {
      this.state.sourceId = instanceId;
      this.state.picked = this.importOptions.filter((/** @type {ImportOption} */ o) => knownAs(this.model, o.axis, o) === null).map((/** @type {ImportOption} */ o) => o.key);
    },

    /** Read the sources and open the dialog; without entries only a hint. @returns {Promise<void>} */
    async openImport() {
      if (busy) return;
      const blocked = readOnlyReason(this.model);
      if (blocked) {
        ctx.notify(blocked, 'info');
        return;
      }
      busy = true;
      try {
        /** @type {ImportSource[]} */
        let sources;
        try {
          sources = await readSources(this);
        } catch (err) {
          console.warn('[ce-matrix] reading a source failed', err);
          ctx.notify(this.t('importFailed'), 'error');
          return;
        }
        const first = sources.find((s) => s.options.length > 0);
        if (!first) {
          ctx.notify(this.t(sources.length === 0 ? 'importNoSource' : 'importEmpty'), 'info');
          return;
        }
        this.state.sources = sources;
        this.showSource(first.instanceId);
        // The dialog borrows the form only after its rows are rendered.
        await this.$nextTick();
        await ctx.dialog.form({
          title: this.t('importTitle'),
          content: this.$refs.importForm,
          confirmLabel: this.t('importConfirm'),
          onConfirm: () => this.applyImport(),
        });
      } finally {
        busy = false;
      }
    },
    /** Take over the checked entries. @returns {boolean} close the dialog */
    applyImport() {
      const chosen = (/** @type {Axis} */ axis) => this.optionsOf(axis)
        .filter((/** @type {ImportOption} */ o) => !this.isEntryKnown(o) && this.state.picked.includes(o.key));
      const inputs = chosen('inputs').map((/** @type {ImportOption} */ { name, step }) => ({ name, step }));
      const outputs = chosen('outputs').map((/** @type {ImportOption} */ { name }) => ({ name }));
      if (inputs.length + outputs.length === 0) return true;
      try {
        this.model.importEntries({ inputs, outputs });
        ctx.notify(this.t('importDone', { inputs: inputs.length, outputs: outputs.length }), 'success');
        return true;
      } catch (err) {
        ctx.notify(commandErrorText(this._ui, err), 'error');
        return false;
      }
    },
  };
};
