/**
 * D.Mike — Survey builder: view part "tree nodes" (viewmodel/tree-nodes.js)
 *
 * „Aus VoC-Baum“ at a Kano question: a dialog offers the nodes of the VoC
 * trees by level, read through `ctx.instances`; confirmed, the command
 * `takeTreeNodes` makes the chosen ones rows of the question in one history
 * step. Nodes taken over before are ticked and locked; confirming brings
 * their names up to date.
 */
import { commandErrorText } from '../../../core/command-directives.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { LEVELS, nodeKey, preselectedNodes, treeNodes } from '../domain/handover/nodes.js';

const TREE = 'voc-ctx-tree';
const LEVEL_LABELS = Object.freeze({ need: 'nodeLevelNeed', driver: 'nodeLevelDriver', req: 'nodeLevelReq' });

/** @typedef {import('../domain/handover/nodes.js').Level} Level */
/** @typedef {import('../domain/handover/nodes.js').TreeNode} TreeNode */
/** @typedef {import('../domain/handover/nodes.js').TreeSource} TreeSource */

/** @type {import('./state.types.js').SurveyBuilderViewFn} */
export const treeNodesView = (ctx) => {
  /** @type {(() => void)|null} */
  let onModules = null;
  /** The dialog is being prepared or open. */
  let busy = false;

  /** @returns {any[]} the VoC trees of the project */
  const trees = () => ctx.instances.list({ modules: [TREE] });

  return {
    init() {
      onModules = () => { this.state.hasTrees = trees().length > 0; };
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

    /** Why no nodes can be taken over, else `null`. @returns {string|null} */
    get nodesBlocked() {
      return readOnlyReason(this.model) ?? (this.state.hasTrees ? null : this.t('nodesNoTree'));
    },

    /** @returns {ReadonlyArray<Level>} */
    get nodeLevels() { return LEVELS; },
    /** @param {Level} level @returns {string} */
    nodeLevelLabel(level) { return this.t(LEVEL_LABELS[level]); },
    /** Name of the radio group, one per instance. @returns {string} */
    get nodeLevelGroup() { return `${ctx.instanceId}-node-level`; },
    /** @param {Level} level @returns {boolean} */
    isNodeLevel(level) { return this.state.nodeLevel === level; },

    /** @returns {string[]} keys of the nodes taken over to the question before, their row still there */
    get knownNodes() {
      const { nodeQuestionId: id } = this.state;
      const rowIds = (/** @type {any} */ (this.model).question(id)?.rows ?? []).map((/** @type {any} */ r) => r.id);
      return (this.model.transfers.vocTree.nodes ?? [])
        .filter((/** @type {any} */ m) => m.questionId === id && rowIds.includes(m.rowId)).map(nodeKey);
    },
    /** The nodes of the shown level, under their path. @returns {{ key: string, path: string, nodes: (TreeNode & { known: boolean })[] }[]} */
    get nodeGroups() {
      const known = this.knownNodes;
      /** @type {{ key: string, path: string, nodes: (TreeNode & { known: boolean })[] }[]} */
      const groups = [];
      for (const n of treeNodes(this.state.nodeTrees, this.state.nodeLevel)) {
        const node = { ...n, known: known.includes(n.key) };
        const last = groups.at(-1);
        if (last?.path === n.path) last.nodes.push(node);
        else groups.push({ key: n.key, path: n.path, nodes: [node] });
      }
      return groups;
    },
    /** @returns {boolean} */
    get isNodeLevelEmpty() { return this.nodeGroups.length === 0; },
    /** @param {TreeNode & { known: boolean }} node @returns {boolean} */
    isNodePicked(node) { return node.known || this.state.pickedNodes.includes(node.key); },
    /** Ticks or unticks a node. @param {TreeNode} node */
    toggleNode(node) {
      const picked = this.state.pickedNodes;
      this.state.pickedNodes = picked.includes(node.key) ? picked.filter((/** @type {string} */ k) => k !== node.key) : [...picked, node.key];
    },

    /** Shows a level with its preselection. @param {Level} level */
    showNodeLevel(level) {
      this.state.nodeLevel = level;
      this.state.pickedNodes = preselectedNodes(treeNodes(this.state.nodeTrees, level), this.knownNodes);
    },

    /**
     * Reads the trees and offers their nodes; one dialog at a time.
     * @param {string} questionId a Kano question
     * @returns {Promise<void>}
     */
    async openTreeNodes(questionId) {
      if (busy) return;
      busy = true;
      const opener = document.activeElement;
      try {
        /** @type {TreeSource[]} */
        let sources;
        /** @type {Level[]} */
        let filled;
        try {
          sources = await Promise.all(trees().map(async (info, i) => ({
            instanceId: info.instanceId,
            label: info.title || this.t('treeNumber', { n: i + 1 }),
            // A bulk field: read() delivers it only when it is named.
            vocs: (await ctx.instances.read(info.instanceId, { fields: ['vocs'] })).vocs,
          })));
          filled = LEVELS.filter((l) => treeNodes(sources, l).length > 0);
        } catch (err) {
          console.warn('[survey-builder] reading the VoC tree failed', err);
          ctx.notify(this.t('nodesFailed'), 'error');
          return;
        }
        if (filled.length === 0) {
          ctx.notify(this.t('nodesNone'), 'info');
          return;
        }
        this.state.nodeQuestionId = questionId;
        this.state.nodeTrees = sources;
        // The level some were taken from before, else the first with nodes.
        const known = this.knownNodes;
        this.showNodeLevel(filled.find((l) => treeNodes(sources, l).some((n) => known.includes(n.key))) ?? filled[0]);
        this.state.nodesOpen = true;
        // The dialog borrows the form only after its rows are rendered.
        await this.$nextTick();
        await ctx.dialog.form({
          title: this.t('nodesTitle'),
          content: this.$refs.treeNodesForm,
          confirmLabel: this.t('nodesConfirm'),
          onConfirm: () => this.applyTreeNodes(),
        });
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      } finally {
        busy = false;
        this.state.nodesOpen = false;
      }
    },

    /** Makes the ticked nodes rows of the question; a refusal is shown. @returns {boolean} close the dialog */
    applyTreeNodes() {
      const nodes = this.nodeGroups.flatMap((/** @type {any} */ g) => g.nodes).filter((/** @type {any} */ n) => this.isNodePicked(n))
        .map((/** @type {TreeNode} */ { instanceId, nodeId, text }) => ({ instanceId, nodeId, text }));
      if (nodes.length === 0) return true;
      try {
        const n = this.model.takeTreeNodes({ questionId: this.state.nodeQuestionId, nodes });
        const done = this.t('nodesDone', n);
        if (n.kept > 0) ctx.notify(`${done} ${this.t('nodesKept', { n: n.kept })}`, 'warning');
        else ctx.notify(done, 'success');
        return true;
      } catch (err) {
        ctx.notify(commandErrorText(this._ui, err), 'error');
        return false;
      }
    },
  };
};
