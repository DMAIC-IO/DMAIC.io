/**
 * D.Mike — VoC → CTx tree: rank and Kano category at the nodes (view part).
 *
 * The badges come from the derived `priorities`; instances whose module is not
 * loaded yet are loaded once, their badges follow. The button starts a new
 * pairwise comparison in the tree's phase and opens it; the nodes are picked
 * there.
 */
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { userError } from '../../../core/user-error.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { VIRTUAL_PHASES } from '../../../core/cycles/cycles.js';

/** @typedef {{ key: string, kind: 'rank'|'kano', text: string, title: string }} Badge */

const PAIRWISE = 'pairwise-comparison';
const KANO = 'kano';

/** Runs of the module. */
export const priorityTasks = {
  createComparison: asyncTask({
    /** @returns {string|null} why no comparison can be started */
    blocked() {
      if (!this.model.vocs.some((/** @type {any} */ v) => v.needs.length > 0)) return this.t('comparisonNeedsNeeds');
      return readOnlyReason(this.model);
    },
    /**
     * Add a pairwise comparison in the tree's phase; from a tree under "More"
     * or "Data", which take any module by dragging only, in its default phase.
     * @returns {Promise<{ instanceId: string }>}
     */
    async run() {
      const { services, instanceId } = this._ui;
      const failText = this.t('comparisonFailed');
      const phase = services.instances.list({ modules: ['voc-ctx-tree'] }).find((/** @type {any} */ i) => i.instanceId === instanceId)?.phase;
      let res;
      let cause;
      try {
        res = await services.instances.interact([{ op: 'module.add', module: PAIRWISE, ...(Object.hasOwn(VIRTUAL_PHASES, phase) ? {} : { phase }) }]);
      } catch (err) {
        cause = err;
      }
      const added = res?.ok === true ? res.results[0]?.result?.instanceId : null;
      if (!added) {
        console.warn('[voc-ctx-tree] createComparison failed', cause ?? res);
        throw userError(failText, { cause: cause ?? res });
      }
      return { instanceId: added };
    },
  }),
};

/** @type {import('./state.types.js').VocCtxTreeViewFn} */
export const priorityView = (ctx) => {
  /** Instances whose module this view already asked for. */
  const asked = new Set();

  /**
   * Which instance a badge belongs to: its name, else its position, and its phase.
   * @param {any} vm @param {string} moduleId @param {string} key text with `{n}` @param {string} instanceId
   * @returns {string}
   */
  const originOf = (vm, moduleId, key, instanceId) => {
    const all = ctx.instances.list({ modules: [moduleId] });
    const at = all.findIndex((/** @type {any} */ i) => i.instanceId === instanceId);
    if (at < 0) return '';
    return ` (${all[at].title || vm.t(key, { n: at + 1 })}, ${ctx.i18n.t(`phases.${all[at].phase}`)})`;
  };

  return {
    init() {
      this.$watch(() => this.unreadPriorities.join(','), () => this.loadPriorities());
      this.loadPriorities();
    },
    /** Load the module of each unread instance once. */
    loadPriorities() {
      for (const id of this.unreadPriorities) {
        if (asked.has(id)) continue;
        asked.add(id);
        ctx.source.ensureLoaded(id).catch((/** @type {unknown} */ err) => console.warn('[voc-ctx-tree] loading a priority source failed', id, err));
      }
    },
    /**
     * Rank and Kano category of a node, ranks first.
     * @param {string} nodeId @returns {Badge[]}
     */
    badgesOf(nodeId) {
      const p = this.priorities.find((/** @type {any} */ x) => x.nodeId === nodeId);
      if (!p) return [];
      const ranks = p.ranks.map((/** @type {any} */ r) => ({
        key: `rank:${r.instanceId}`,
        kind: 'rank',
        text: this.t('rankBadge', { rank: r.rank, of: r.of }),
        title: this.t('rankTitle', { rank: r.rank, of: r.of })
          + (p.ranks.length > 1 ? originOf(this, PAIRWISE, 'comparisonNumber', r.instanceId) : ''),
      }));
      const kano = p.kano.map((/** @type {any} */ k) => ({
        key: `kano:${k.instanceId}`,
        kind: 'kano',
        text: this.t(`kanoShort.${k.category}`),
        title: this.t('kanoTitle', { category: this.t(`kanoLong.${k.category}`) })
          + (k.tie ? ` (${this.t('kanoTie')})` : '')
          + (p.kano.length > 1 ? originOf(this, KANO, 'kanoNumber', k.instanceId) : ''),
      }));
      return [...ranks, ...kano];
    },
    /** The badge texts per node, for the image export. @returns {Record<string, string[]>} */
    get badgeTexts() {
      return Object.fromEntries(this.priorities.map((/** @type {any} */ p) => [
        p.nodeId, this.badgesOf(p.nodeId).map((/** @type {Badge} */ b) => b.text),
      ]));
    },
    /** Why no comparison can be started, else `null`. @returns {string|null} */
    get comparisonBlocked() { return this._asyncTaskHost.blockedReason('createComparison'); },
    get isComparisonLocked() { return this.comparisonBlocked !== null || this._asyncTasks.createComparison.running; },
    /** Start a comparison and open it. @returns {Promise<void>} */
    async startComparison() {
      const out = await this._asyncTaskHost.start('createComparison', {});
      if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
      if (out.status === 'done') ctx.eventBus.emit('module:activated', out.value);
    },
  };
};
