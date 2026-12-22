/**
 * D.Mike — Pairwise comparison: criteria from the VoC→CTx tree (view part).
 *
 * Reads the tree through `ctx.instances` into the UI state, reports renamed
 * and missing nodes, and runs the selection dialog. Nothing is stored except
 * through the command `linkCriteria`.
 */
import { runUiCommand, commandErrorText } from '../../../core/command-directives.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { MAX_CRITERIA } from '../domain/run.js';
import { LEVELS, candidates, linkStatus } from '../domain/link.js';

/** @typedef {import('../domain/link.js').TreeNode} TreeNode */
/** @typedef {import('../domain/link.js').Level} Level */
/** @typedef {TreeNode & { gone: boolean }} PickRow */
/** @typedef {{ key: string, path: string, gone: boolean, rows: PickRow[] }} PickGroup */

const TREE_MODULE = 'voc-ctx-tree';
const LEVEL_LABELS = Object.freeze({ need: 'levelNeed', driver: 'levelDriver', req: 'levelReq' });

/** @type {import('./state.types.js').PairwiseComparisonViewFn} */
export const nodePicker = (ctx) => {
  /** Counts the reads: an older one never overwrites a newer one. */
  let readSeq = 0;
  /** @type {(() => void)|null} */
  let onModules = null;
  /** @type {((payload: unknown) => void)|null} */
  let onData = null;
  /** The open dialog. @type {{ confirm: Function, cancel: Function }|null} */
  let dialog = null;
  let applied = false;
  let applying = false;

  /** @param {any} vm @param {unknown} error */
  const refuse = (vm, error) => ctx.notify(commandErrorText(vm._ui, error), 'error');

  return {
    // ─── Tree ─────────────────────────────────────────────
    /** Read the tree now and follow its changes. */
    init() {
      this.loadTree();
      onModules = () => { this.loadTree(); };
      onData = (payload) => { if (payload === `module:${this.state.treeId}`) this.loadTree(); };
      ctx.eventBus.on('module:added', onModules);
      ctx.eventBus.on('module:removed', onModules);
      ctx.eventBus.on('data:changed', onData);
    },
    destroy() {
      if (onModules) {
        ctx.eventBus.off('module:added', onModules);
        ctx.eventBus.off('module:removed', onModules);
      }
      if (onData) ctx.eventBus.off('data:changed', onData);
      onModules = null;
      onData = null;
      readSeq += 1;
      dialog?.cancel();
    },
    /** @returns {Promise<void>} */
    async loadTree() {
      const seq = ++readSeq;
      const ids = ctx.instances.list({ modules: [TREE_MODULE] }).map((/** @type {any} */ i) => i.instanceId);
      const stored = this.model.source.instanceId;
      const treeId = ids.includes(stored) ? stored : (ids[0] ?? null);
      /** @type {any[]} */
      let vocs = [];
      if (treeId !== null) {
        try {
          vocs = (await ctx.instances.read(treeId, { fields: ['vocs'] })).vocs;
        } catch (err) {
          // Keep the last state: a failed read says nothing about the nodes.
          console.warn('[pairwise-comparison] reading voc-ctx-tree failed', treeId, err);
          return;
        }
      }
      if (seq !== readSeq) return;
      this.state.treeId = treeId;
      this.state.vocs = vocs;
      this.state.treeKnown = true;
      if (treeId === null) dialog?.cancel();
    },

    // ─── Notices ──────────────────────────────────────────
    get hasLinked() { return this.model.criteria.some((/** @type {any} */ c) => c.nodeId !== null); },
    /** The linked tree was removed: one notice instead of a mark per criterion. */
    get isTreeGone() { return this.state.treeKnown && this.hasLinked && this.state.treeId !== this.model.source.instanceId; },
    /** @returns {{ renamed: TreeNode[], goneIds: string[] }} */
    get link() {
      return !this.state.treeKnown || this.isTreeGone
        ? { renamed: [], goneIds: [] }
        : linkStatus(this.model.criteria, this.state.vocs, this.model.source.level);
    },
    get isRenamed() { return this.link.renamed.length > 0; },
    get renamedText() { return this.t('nodesRenamed', { n: this.link.renamed.length }); },
    /** @param {string|null} nodeId @returns {boolean} */
    isGone(nodeId) { return nodeId !== null && this.link.goneIds.includes(nodeId); },
    /** Why the dialog cannot open, else `null`. @returns {string|null} */
    get pickReason() {
      if (!this.state.treeKnown || this.isTreeGone && this.state.treeId === null) return null;
      if (this.state.treeId === null) return this.t('treeNone');
      return LEVELS.some((l) => candidates(this.state.vocs, l).length > 0) ? null : this.t('treeEmpty');
    },
    get isPickBlocked() { return this.state.treeId === null || this.pickReason !== null; },
    /** Take over the current names and paths; the run stays. @returns {Promise<void>} */
    async refreshNames() {
      const now = new Map(this.link.renamed.map((/** @type {TreeNode} */ n) => [n.nodeId, n]));
      const nodes = this.model.criteria
        .filter((/** @type {any} */ c) => c.nodeId !== null)
        .map((/** @type {any} */ c) => ({ nodeId: c.nodeId, text: c.text, path: c.path, ...now.get(c.nodeId) }));
      const { instanceId, level } = this.model.source;
      const r = await runUiCommand(this._ui, 'linkCriteria', { instanceId, level, nodes });
      if ('error' in r) refuse(this, r.error);
    },

    // ─── Dialog ───────────────────────────────────────────
    get levels() { return LEVELS; },
    /** @param {Level} level @returns {string} */
    levelLabel(level) { return this.t(LEVEL_LABELS[level]); },
    /** Radio group name, one per instance. */
    get levelGroup() { return `${ctx.instanceId}-pick-level`; },
    /** @param {Level} level @returns {boolean} */
    isLevel(level) { return this.state.pickLevel === level; },
    /** The nodes on offer, missing ones first. @returns {PickRow[]} */
    get pickRows() {
      const { pickLevel, vocs } = this.state;
      const rows = candidates(vocs, pickLevel).map((n) => ({ ...n, gone: false }));
      if (pickLevel !== this.model.source.level) return rows;
      const known = new Set(rows.map((n) => n.nodeId));
      const gone = this.model.criteria
        .filter((/** @type {any} */ c) => c.nodeId !== null && !known.has(c.nodeId))
        .map((/** @type {any} */ c) => ({ nodeId: c.nodeId, text: c.text, path: c.path, gone: true }));
      return [...gone, ...rows];
    },
    get isLevelEmpty() { return this.pickRows.length === 0; },
    /** The rows under their path, in order. @returns {PickGroup[]} */
    get pickGroups() {
      /** @type {PickGroup[]} */
      const groups = [];
      for (const row of this.pickRows) {
        const last = groups[groups.length - 1];
        if (last && last.path === row.path && last.gone === row.gone) last.rows.push(row);
        else groups.push({ key: row.nodeId, path: row.path, gone: row.gone, rows: [row] });
      }
      return groups;
    },
    /** @returns {PickRow[]} the checked rows still on offer */
    get pickedRows() { return this.pickRows.filter((/** @type {PickRow} */ r) => this.state.picked.includes(r.nodeId)); },
    get typedCount() { return this.model.criteria.filter((/** @type {any} */ c) => c.nodeId === null).length; },
    get pickCountText() {
      const n = this.typedCount + this.pickedRows.length;
      return this.t('pickCount', { n, max: MAX_CRITERIA, pairs: (n * (n - 1)) / 2 });
    },
    /** @param {PickRow} row @returns {boolean} the limit is reached and the box is not checked */
    isPickLocked(row) {
      return !this.state.picked.includes(row.nodeId) && this.typedCount + this.pickedRows.length >= MAX_CRITERIA;
    },
    /**
     * Show a level with its preselection: the linked nodes, else all if they fit, else none.
     * @param {Level} level
     */
    showLevel(level) {
      this.state.pickLevel = level;
      const ids = this.pickRows.map((/** @type {PickRow} */ r) => r.nodeId);
      const linked = this.model.criteria.map((/** @type {any} */ c) => c.nodeId).filter((/** @type {any} */ id) => ids.includes(id));
      if (linked.length > 0) this.state.picked = linked;
      else this.state.picked = this.typedCount + ids.length <= MAX_CRITERIA ? ids : [];
    },
    async openPicker() {
      if (dialog || this.isPickBlocked) return;
      const opener = document.activeElement;
      this.showLevel(this.model.source.level);
      this.state.pickOpen = true;
      applied = false;
      await this.$nextTick();
      try {
        await ctx.dialog.form({
          title: this.t('pickNodes'),
          content: this.$refs.nodePicker,
          confirmLabel: this.t('pickApply'),
          hideConfirm: readOnlyReason(this.model) !== null,
          onMount: (/** @type {any} */ _body, /** @type {any} */ api) => {
            dialog = api;
            /** @type {HTMLElement|null} */ (this.$refs.nodePicker.querySelector('input[type="radio"]:checked'))?.focus();
          },
          onConfirm: () => {
            if (applied) return true;
            this.applyPicked();
            return false;
          },
        });
      } finally {
        dialog = null;
        this.state.pickOpen = false;
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      }
    },
    /** Link the checked nodes; the dialog stays open if the question is declined. @returns {Promise<void>} */
    async applyPicked() {
      if (applying) return;
      applying = true;
      const nodes = this.pickedRows.map((/** @type {PickRow} */ { nodeId, text, path }) => ({ nodeId, text, path }));
      const r = await runUiCommand(this._ui, 'linkCriteria', { instanceId: this.state.treeId, level: this.state.pickLevel, nodes });
      applying = false;
      if ('error' in r) refuse(this, r.error);
      if (!r.ok) return;
      applied = true;
      dialog?.confirm();
    },
  };
};
