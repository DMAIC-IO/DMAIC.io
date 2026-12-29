/**
 * D.Mike — Benefit tracking: the cautious value (view part).
 *
 * Which goal of the project charter a benefit rests on, and the value at the
 * unfavourable limit of its confidence interval. The numbers come from the
 * derived `cautious`; the goals to choose from are read live and stay with the
 * charter. A charter whose module is not loaded yet is loaded once.
 */
import { formatNumber, formatPercent, roundTo } from '../../../core/number-format.js';
import { CHARTER, goalsOf } from '../domain/cautious.js';
import { cautiousTable } from '../domain/tables.js';
import { menuTable } from './table-menu.js';

/** Shown where a value does not exist. */
const NONE = '–';

/** @typedef {import('../domain/cautious.js').CautiousLine} CautiousLine */
/** @typedef {import('../domain/cautious.js').GoalValue} GoalValue */
/** @typedef {import('../domain/model.types.js').StateFields['benefits'][number]} Benefit */
/** @typedef {{ key: string, label: string, instanceId: string, goalId: string }} GoalOption */

/** One text for charter and goal, the value of an option. @param {string} instanceId @param {string} goalId */
const keyOf = (instanceId, goalId) => JSON.stringify([instanceId, goalId]);

/** @type {import('./state.types.js').BenefitTrackingViewFn} */
export const cautiousView = (ctx) => {
  /** Charters whose module this view already asked for. */
  const asked = new Set();
  return {
    init() {
      this.$watch(() => this.unreadCharters.join(','), () => this.loadCharters());
      this.loadCharters();
    },
    /** @returns {string[]} charters whose module is not loaded yet */
    get unreadCharters() {
      return ctx.source.list({ modules: [CHARTER] }).map((i) => i.instanceId).filter((id) => goalsOf(ctx.source, id) === 'unread');
    },
    /** Load the module of each unread charter once. */
    loadCharters() {
      for (const id of this.unreadCharters) {
        if (asked.has(id)) continue;
        asked.add(id);
        ctx.source.ensureLoaded(id).catch((/** @type {unknown} */ err) => console.warn('[benefit-tracking] loading a charter failed', id, err));
      }
    },

    // ─── Choosing the goal ────────────────────────────────
    /** The goals of all charters; the title tells several charters apart. @returns {GoalOption[]} */
    get goalOptions() {
      const charters = ctx.source.list({ modules: [CHARTER] });
      const titles = new Map(ctx.instances.list({ modules: [CHARTER] }).map((i) => [i.instanceId, i.title ?? '']));
      return charters.flatMap(({ instanceId }) => {
        const goals = goalsOf(ctx.source, instanceId);
        const title = charters.length > 1 ? titles.get(instanceId) ?? '' : '';
        return (Array.isArray(goals) ? goals : []).map((g, i) => {
          const name = (g.description ?? '').trim() || (g.metric ?? '').trim() || this.t('unnamedGoal', { n: i + 1 });
          return { key: keyOf(instanceId, g.id), label: title ? `${title}: ${name}` : name, instanceId, goalId: g.id };
        });
      });
    },
    /** There is something to choose or to show. */
    get hasGoals() { return this.goalOptions.length > 0 || this.model.benefits.some((/** @type {Benefit} */ b) => (b.goal ?? null) !== null); },
    get hasNoGoals() { return !this.hasGoals; },
    /** @param {Benefit} b @returns {string} the option of the linked goal, empty without one */
    goalKey(b) { return b.goal ? keyOf(b.goal.instanceId, b.goal.goalId) : ''; },
    /** The linked goal is not among the options, so it needs one of its own. @param {Benefit} b @returns {boolean} */
    isGoalUnlisted(b) {
      const key = this.goalKey(b);
      return key !== '' && !this.goalOptions.some((/** @type {GoalOption} */ o) => o.key === key);
    },
    /** What the option of a goal outside the list says: its charter is still loading, or it is gone. @param {Benefit} b @returns {string} */
    unlistedGoalText(b) { return this.t(this.cautiousOf(b.id)?.status === 'goalUnread' ? 'goalUnread' : 'goalGone'); },
    /** @param {Benefit} b @param {string} key @returns {boolean} */
    isLinkedGoal(b, key) { return this.goalKey(b) === key; },
    /** @param {Benefit} b @param {Event} ev */
    chooseGoal(b, ev) {
      const { value } = /** @type {HTMLSelectElement} */ (ev.target);
      const [instanceId, goalId] = value === '' ? [null, null] : JSON.parse(value);
      this.model.linkGoal({ benefitId: b.id, instanceId, goalId });
    },

    // ─── Lines ────────────────────────────────────────────
    /** @param {string} id @returns {CautiousLine|undefined} */
    cautiousOf(id) { return this.cautious.lines.find((/** @type {CautiousLine} */ l) => l.id === id); },
    /** @param {string} id @param {'baseline'|'current'|'limit'|'quantity'} field @returns {string} */
    cautiousNumber(id, field) {
      const value = this.cautiousOf(id)?.[field] ?? null;
      if (value === null) return NONE;
      return formatNumber(field === 'quantity' ? roundTo(value, 2) : value, ctx.i18n.getLanguage());
    },
    /** @param {string} id @returns {string} */
    cautiousFactor(id) {
      const factor = this.cautiousOf(id)?.factor ?? null;
      return factor === null ? NONE : formatPercent(factor, ctx.i18n.getLanguage(), 1);
    },
    /** @param {string} id @returns {string} */
    cautiousAmount(id) { return this.money(this.cautiousOf(id)?.amount ?? null); },
    /** A kind without a linked line has no cautious total. @param {'hard'|'soft'} kind @returns {boolean} */
    hasCautiousTotal(kind) { return this.model.benefits.some((/** @type {Benefit} */ b) => b.kind === kind && (b.goal ?? null) !== null); },
    /** @param {'hard'|'soft'} kind @returns {string} */
    cautiousTotal(kind) { return this.money(this.cautious[kind].amount); },
    /** Lines with a money value that keep a total open; empty while no total is shown. */
    get cautiousOpenText() {
      const open = /** @type {Array<'hard'|'soft'>} */ (['hard', 'soft']).filter((k) => this.hasCautiousTotal(k))
        .reduce((n, k) => n + this.cautious[k].open, 0);
      return open > 0 ? this.t('cautiousOpen', { n: open }) : '';
    },
    /** What a linked line lacks or what its value means, one sentence each. @returns {Array<{ id: string, text: string }>} */
    get cautiousNotes() {
      return this.model.benefits.flatMap((/** @type {Benefit} */ b, /** @type {number} */ i) => {
        const l = this.cautiousOf(b.id);
        if (!l || l.status === 'notLinked') return [];
        const name = b.name.trim() || this.t('unnamedBenefit', { n: i + 1 });
        if (l.status === 'ok') return l.factor !== null && l.factor <= 0 ? [{ id: b.id, text: `${name}: ${this.t('cautiousUnproven')}` }] : [];
        /** @type {GoalValue[]} */
        const entries = l.status === 'valuesMissing' ? l.missing : l.unreadable;
        return [{ id: b.id, text: `${name}: ${this.t(`cautiousReason_${l.status}`, { entries: entries.map((e) => this.t(`goalValue_${e}`)).join(', ') })}` }];
      });
    },
    /** The cautious values for the table menu. */
    cautiousTableExport() { return menuTable((linked) => cautiousTable(this.model, this.cautious, this.t, linked), { table: 'cautious', params: {} }); },
  };
};
