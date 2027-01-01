/**
 * D.Mike — DoE Planner: view part "design" (viewmodel/design.js)
 *
 * The design type picker with its recommendation, the type's own choice
 * (resolution table of the fractional factorial, Plackett-Burman row,
 * Box-Behnken note, Taguchi array) and the general options (randomise,
 * new seed, center points, replicates, blocks, CCD alpha and center points,
 * Box-Behnken center points). Choices go through the Model commands; a
 * command that raises the optimal runs gets the row count of the source
 * sheet. The tables are `computed` from the factors.
 */
import { DESIGNS, designOf } from '../domain/designs/registry.js';
import { hasMultiLevel } from '../domain/designs/check.js';
import { PB_DESIGNS, ALL_RUNS, K_RANGE, BOX_BEHNKEN } from '../domain/tables.js';
import fracType from '../domain/designs/frac.js';
import bbType from '../domain/designs/bb.js';
import { splitByKind } from '../domain/designs/crossed.js';
import taguchiType from '../domain/designs/taguchi.js';
import { judgedAtRunsOnly } from '../domain/designs/optimal.js';
import { fractionGenerators, overstatedResolution } from '../domain/designs/fraction.js';
import { correlatedPB, isOptimal, letter } from '../domain/design.js';
import { blocksPerReplicate, canVary, isSplitCcd, isSurface, possibleSplits, requiredAlpha, varyingHelps } from '../domain/blocks.js';
import { ccdAlpha } from '../../../engines/doe-planner-engine.js';
import { formatNumber } from '../../../core/number-format.js';
import { setFields } from '../../../core/model.js';
import { readSheet } from '../../../core/source-columns.js';

/** The design-type modules with their own helpers (the registry type knows only the common ones). */
const frac = /** @type {any} */ (fracType);
const bb = /** @type {any} */ (bbType);
const taguchi = /** @type {any} */ (taguchiType);

/** Entries of the type picker with their formula, in picker order. */
const DESIGN_TYPES = Object.freeze([
  { key: 'full', formula: '2ᵏ' },
  { key: 'frac', formula: '2⁽ᵏ⁻ᵖ⁾' },
  { key: 'pb', formula: 'PB' },
  { key: 'ccd', formula: 'CCD' },
  { key: 'bb', formula: 'BB' },
  { key: 'taguchi', formula: 'OA' },
  { key: 'dopt', formula: 'D-Opt' },
  { key: 'aopt', formula: 'A-Opt' },
  { key: 'gopt', formula: 'G-Opt' },
]);

/** Reasons of an invalid plan that come from its blocks. */
const BLOCK_REASONS = Object.freeze(['blocksNeedReplicates', 'blocksSource', 'blocksTwoLevelOnly', 'blocksHardFactors', 'blocksNotPossible',
  'blocksContinuousOnly', 'blocksNoOrthogonal', 'blocksNeedAlpha', 'alphaNeedsBlocks']);

/** Longer interactions listed by name; the rest is counted. */
const HIGHER_SHOWN = 12;

/** Text of a recommendation per type. */
const REC_KEYS = Object.freeze({ full: 'recFull', frac: 'recFrac', pb: 'recPB', bb: 'recBB', taguchi: 'recTaguchi' });

/**
 * One cell of the resolution table.
 * @typedef {object} ResCell
 * @property {number} k factor count of the column
 * @property {number} runs run count of the row
 * @property {string} cls CSS classes
 * @property {string} label resolution or empty
 * @property {boolean} selectable a fraction for the current factor count
 * @property {string|null} res resolution of a selectable cell
 * @property {number|null} p generators of a selectable cell
 */

/** @typedef {{ key: string, formula: string }} DesignTypeEntry */

/** @type {import('./state.types.js').DoePlannerViewFn} */
export const designView = (ctx) => ({
  // ── Source rows ───────────────────────────────────────────

  /**
   * Rows of the source sheet for the commands that raise the optimal runs;
   * null without a source (the argument is left out then).
   * @returns {number|null}
   */
  get sourceRowCount() {
    const ref = this.model.sourceWorksheet;
    return ref ? readSheet(ctx.source, ref)?.rowCount ?? 0 : null;
  },

  // ── Type picker ───────────────────────────────────────────

  /** @returns {ReadonlyArray<DesignTypeEntry>} */
  get designTypes() { return DESIGN_TYPES; },

  /** @param {DesignTypeEntry} dt @returns {boolean} the type needs two levels and a factor has more */
  designOptDisabled(dt) { return Boolean(DESIGNS[dt.key]?.twoLevelOnly) && hasMultiLevel(this.model); },

  /** @param {DesignTypeEntry} dt @returns {boolean} */
  isDesignType(dt) { return this.model.designType === dt.key; },

  /** @param {DesignTypeEntry} dt @returns {string} */
  designOptClass(dt) {
    const active = this.isDesignType(dt) ? 'doe__design-opt--active' : '';
    const disabled = this.designOptDisabled(dt) ? 'doe__design-opt--disabled' : '';
    return `${active} ${disabled}`.trim();
  },

  /** @param {DesignTypeEntry} dt @returns {string} */
  designOptTip(dt) { return this.designOptDisabled(dt) ? this.t('tipTwoLevelOnly') : this.t(`tip_${dt.key}`); },

  /** @param {DesignTypeEntry} dt @returns {string} */
  designLabel(dt) { return this.t(`design_${dt.key}`); },

  /** @param {DesignTypeEntry} dt @returns {boolean} full factorial of two-level factors: 2^k */
  showPowerFormula(dt) { return dt.key === 'full' && !hasMultiLevel(this.model); },

  /** @param {DesignTypeEntry} dt @returns {boolean} full factorial with more levels: a product */
  showProductFormula(dt) { return dt.key === 'full' && hasMultiLevel(this.model); },

  /** @param {DesignTypeEntry} dt @returns {boolean} */
  showFracFormula(dt) { return dt.key === 'frac'; },

  /** @param {DesignTypeEntry} dt @returns {boolean} */
  showPlainFormula(dt) { return dt.key !== 'full' && dt.key !== 'frac'; },

  /** @returns {string} e.g. "3×2" */
  get fullProductFormula() { return this.model.factors.map((f) => f.levels.length).join('×'); },

  // ── Recommendation ────────────────────────────────────────

  /** @returns {string} */
  get recommendationText() {
    return this.t(REC_KEYS[this.recommendation] || 'recFull', { k: this.model.factors.length });
  },

  /** @returns {string} */
  get recommendationLabel() { return this.recommendation ? this.t(`design_${this.recommendation}`) : ''; },

  // ── Blocks ────────────────────────────────────────────────

  /** @returns {boolean} the plan is to have blocks */
  get isBlocked() { return this.model.options.blockReplicates === true || blocksPerReplicate(this.model) > 1; },

  /** The chosen entry of `blockChoices`. @returns {string} */
  get blockChoice() {
    const split = blocksPerReplicate(this.model);
    if (split > 1) return String(split);
    return this.model.options.blockReplicates === true ? 'replicate' : 'none';
  },

  /**
   * The ways to form blocks this plan has; the chosen one is always listed.
   * @returns {Array<{ value: string, label: string }>}
   */
  get blockChoices() {
    const { replicates } = this.model.options;
    const chosen = blocksPerReplicate(this.model);
    /** @type {Array<{ value: string, label: string }>} */
    const out = [{ value: 'none', label: this.t('blocksNone') }];
    const source = this.isOptimal && this.model.sourceWorksheet !== null;
    if ((replicates > 1 && !source) || this.blockChoice === 'replicate') out.push({ value: 'replicate', label: this.t('blocksReplicate') });
    const splits = this.splits;
    for (const s of splits) {
      if (this.isOptimal) {
        const key = s.minRuns === s.runs ? 'Even' : 'Sizes';
        const params = { blocks: s.blocks, added: s.blocks - 1, min: s.minRuns ?? s.runs, runs: s.runs };
        out.push({ value: String(s.blocks), label: this.t(source ? `blocksSource${key}` : `blocksOptimal${key}${replicates > 1 ? 'Replicates' : ''}`, params) });
        continue;
      }
      const label = s.starRuns
        ? this.t(replicates > 1 ? 'blocksSplitCcdReplicates' : 'blocksSplitCcd', { ...s, cube: s.blocks - 1, alpha: this.alphaText(s.alpha ?? 0) })
        : this.t(replicates > 1 ? 'blocksSplitReplicates' : 'blocksSplit', { blocks: s.blocks, runs: s.runs });
      const { ccdCenterPoints, bbCenterPoints } = this.model.options;
      const center = this.model.designType === 'ccd' ? ccdCenterPoints : bbCenterPoints;
      out.push({ value: String(s.blocks), label: isSurface(this.model) ? this.t('blocksSplitCenter', { split: label, center }) : label });
    }
    if (chosen > 1 && !splits.some((s) => s.blocks === chosen)) out.push({ value: String(chosen), label: this.t('blocksSplitOnly', { blocks: chosen }) });
    return out;
  },

  /** @param {{ value: string }} c @returns {boolean} */
  isBlockChoice(c) { return c.value === this.blockChoice; },

  /** @returns {boolean} there is a choice, or blocks are on and need to be seen */
  get showBlockOption() { return this.blockChoices.length > 1; },

  /**
   * Takes over the chosen way to form blocks; an option that is off is not stored.
   * @param {Event} event change of the select
   * @returns {void}
   */
  blocksChanged(event) {
    const { blockReplicates: _replicates, blocksPerReplicate: _split, ...rest } = JSON.parse(JSON.stringify(this.model.options));
    const { value } = /** @type {HTMLSelectElement} */ (event.target);
    /** @type {{ blockReplicates?: boolean, blocksPerReplicate?: number }} */
    let own = {};
    if (value === 'replicate') own = { blockReplicates: true };
    else if (value !== 'none') own = { blocksPerReplicate: Number(value) };
    setFields(this.model, { options: { ...rest, ...own } });
  },

  /** @returns {boolean} the replicates can give up different interactions */
  get showPartialOption() { return canVary(this.model); },

  /** @returns {boolean} every replicate gives up other interactions */
  get isPartial() { return this.model.options.partialConfounding === true; },

  /**
   * Whether every replicate gives up other interactions; an option that is off is not stored.
   * @param {Event} event change of the checkbox
   * @returns {void}
   */
  partialChanged(event) {
    const { partialConfounding: _old, ...rest } = JSON.parse(JSON.stringify(this.model.options));
    const on = /** @type {HTMLInputElement} */ (event.target).checked;
    setFields(this.model, { options: on ? { ...rest, partialConfounding: true } : rest });
  },

  /** Why the plan cannot have its blocks; '' without such a reason. @returns {string} */
  get blockProblem() {
    return BLOCK_REASONS.includes(this.invalidReason ?? '') ? this.t(`blockReason_${this.invalidReason}`, this.blockReasonParams) : '';
  },

  /** @param {number} alpha @returns {string} an axial distance in the app language */
  alphaText(alpha) { return formatNumber(alpha, ctx.context.language, { decimals: 2 }); },

  /** The numbers in the reasons: axial distance needed and chosen, center points per block and in all. @returns {Record<string, string|number>} */
  get blockReasonParams() {
    if (this.invalidReason !== 'blocksNeedAlpha') return {};
    const { alphaType, ccdCenterPoints: center, replicates } = this.model.options;
    return {
      alpha: this.alphaText(requiredAlpha(this.model)),
      chosen: this.alphaText(ccdAlpha(this.model.factors.length, /** @type {any} */ (alphaType))),
      center,
      total: center * blocksPerReplicate(this.model) * replicates,
    };
  },

  /** @returns {boolean} the center points of the type count per block */
  get centerPointsPerBlock() { return isSurface(this.model) && blocksPerReplicate(this.model) > 1; },

  /** @returns {string} */
  get ccdCenterLabel() { return this.t(this.centerPointsPerBlock ? 'centerPointsPerBlock' : 'ccdCenterPoints'); },

  /** @returns {string} */
  get bbCenterLabel() { return this.t(this.centerPointsPerBlock ? 'centerPointsPerBlock' : 'bbCenterPoints'); },

  /** What to know about the blocks of the current design. @returns {Array<{ key: string, text: string }>} */
  get blockNotes() {
    const b = this.blocking;
    if (!b) return [];
    const note = (/** @type {string} */ key, /** @type {Record<string, any>} */ params = {}) => ({ key, text: this.t(key, params) });
    const named = (/** @type {string[]} */ words) => words.map((w) => this.interactionName(w)).join(', ');
    const runs = b.minRuns ? `${b.minRuns}–${b.maxRuns}` : b.runsPerBlock;
    const notes = [note('blocksInfo', { blocks: b.blocks, runs })];
    if (isSplitCcd(this.model)) notes.push(note('blocksInfoCcd', { alpha: this.alphaText(requiredAlpha(this.model)) }));
    if (this.centerPointsPerBlock) notes.push(note('blocksOrthogonal'));
    else if (this.isOptimal && blocksPerReplicate(this.model) > 1) notes.push(note('blocksInSearch'));
    else if (blocksPerReplicate(this.model) > 1) {
      if (b.twoFactor.length) notes.push(note(varyingHelps(this.model) ? 'blocksLostTwoFactorVary' : 'blocksLostTwoFactor', { terms: named(b.twoFactor) }));
      else if (!b.partial?.some((p) => p.term.length === 2)) notes.push(note('blocksKeepTwoFactor'));
    }
    if (blocksPerReplicate(this.model) > 1) {
      const rest = b.higher.length - HIGHER_SHOWN;
      if (rest > 0) notes.push(note('blocksLostHigherMore', { terms: named(b.higher.slice(0, HIGHER_SHOWN)), more: rest }));
      else if (b.higher.length) notes.push(note('blocksLostHigher', { terms: named(b.higher) }));
    }
    /** Notes on a list of interactions, the long ones cut. @param {string} key @param {string[]} terms */
    const listed = (key, terms) => {
      const rest = terms.length - HIGHER_SHOWN;
      const params = { terms: terms.slice(0, HIGHER_SHOWN).join(', ') };
      if (terms.length) notes.push(rest > 0 ? note(`${key}More`, { ...params, more: rest }) : note(key, params));
    };
    listed('blocksPartial', (b.partial ?? []).map((p) => this.t('blocksPartialTerm',
      { term: this.interactionName(p.term), replicates: p.replicates, all: this.model.options.replicates })));
    listed('blocksCoarse', (b.coarse ?? []).map((w) => this.interactionName(w)));
    if (this.model.options.replicates > 1) notes.push(note('blocksNoDispersion'));
    return notes;
  },

  /** @param {string} letters e.g. "AB" @returns {string} the interaction in factor names */
  interactionName(letters) {
    const names = new Map(this.model.factors.map((f, i) => [letter(i), f.name.trim() || letter(i)]));
    return [...letters].map((l) => names.get(l) ?? l).join(' · ');
  },

  // ── The type's own choice ─────────────────────────────────

  /** @param {string} type @returns {boolean} */
  isType(type) { return this.model.designType === type; },

  /** @returns {boolean} the design type is optimal (D, A, G) */
  get isOptimal() { return isOptimal(this.model); },

  /** @returns {readonly number[]} factor counts of the resolution table */
  get kRange() { return K_RANGE; },

  /** @param {number} k @returns {string} */
  resColClass(k) { return k === this.model.factors.length ? 'doe__res-col--active' : 'doe__res-col--inactive'; },

  /** @returns {string} */
  get resInfoText() {
    const s = this.model.selectedRes;
    if (!s) return this.t('resSelectPrompt');
    return `${s.k} ${this.t('factors')} · ${s.runs} ${this.t('runs')} · ${this.t('resolution')} ${s.res}`;
  },

  /** @returns {string} */
  get definingLabel() { return `${this.t('definingRelation')}:`; },

  /** @returns {string} */
  get pbInfoText() {
    const i = this.model.selectedPBIdx;
    return i !== null && PB_DESIGNS[i] ? `${PB_DESIGNS[i].label} ${this.t('factors')}` : this.t('pbSelectPrompt');
  },

  /** What is wrong with a stored Plackett-Burman design of an older version; '' for a correct one or while a new one is due. @returns {string} */
  get pbFlawText() {
    return !this.pending && correlatedPB(this.model.design) ? this.t('pbCorrelatedNote', { button: this.t('reshuffle') }) : '';
  },

  /** That a stored G-optimal design of an older version may be far from optimal; '' for a later one or while a new one is due. @returns {string} */
  get gCriterionText() {
    return !this.pending && judgedAtRunsOnly(this.model.design) ? this.t('gRunsOnlyNote', { button: this.t('reshuffle') }) : '';
  },

  /** What is wrong with a stored fraction whose resolution was stated too high; '' for a correct one or while a new one is due. @returns {string} */
  get fracFlawText() {
    const flaw = this.pending ? null : overstatedResolution(this.model.design);
    if (!flaw) return '';
    const groups = flaw.words.map((w) => this.interactionName(w.map(letter).join(''))).join('; ');
    return this.t(flaw.actual === 'III' ? 'fracMainAliasedNote' : 'fracInteractionsAliasedNote',
      { stated: flaw.stated, actual: flaw.actual, groups, button: this.t('reshuffle') });
  },

  /** @returns {typeof PB_DESIGNS} */
  get pbDesigns() { return PB_DESIGNS; },

  /** @param {number} di @returns {string} */
  pbRowClass(di) { return this.model.selectedPBIdx === di ? 'doe__pb-row--selected' : ''; },

  /** @returns {boolean} */
  get bbAvailable() { return bb.available(this.model); },

  /** @returns {string} */
  get bbDetailText() {
    const { continuous: k, copies } = splitByKind(this.model.factors);
    if (!BOX_BEHNKEN[k]) return '';
    return this.t(copies > 1 ? 'bbDetailCrossed' : 'bbDetail', { k, copies, pairs: BOX_BEHNKEN[k].length, runs: bb.runs(this.model) });
  },

  /** @returns {string} */
  get bbWarningText() { return this.t('bbNotAvailable', { k: splitByKind(this.model.factors).continuous, min: 3, max: 7 }); },

  /** @returns {string} */
  get taguchiInfoText() { return this.t(taguchi.levelsKey(this.model)); },

  /** The fitting arrays; none when the computation failed. @returns {Array<{ name: string, runs: number, maxFactors: number }>} */
  get taguchiList() { return Array.isArray(this.taguchiCandidates) ? this.taguchiCandidates : []; },

  /** @returns {boolean} */
  get hasTaguchiCandidates() { return this.taguchiList.length > 0; },

  /** @param {{ name: string }} oa @returns {string} */
  taguchiRowClass(oa) { return taguchi.selected(this.model) === oa.name ? 'doe__taguchi-row--selected' : ''; },

  /** @param {{ name: string }} oa @param {number} i @returns {string} */
  taguchiKey(oa, i) { return `${oa.name}:${i}`; },

  /** @returns {string} */
  get taguchiWarningText() {
    const lc = taguchi.levelCounts(this.model);
    return this.t('taguchiNotAvailable', { k: this.model.factors.length, levels: lc.length ? lc[0] : 0 });
  },

  /**
   * Generators, defining relation and aliases of the chosen fraction; null without one or when the
   * computation failed.
   * @returns {{ generators: string[], defining: string[], moreDefining: number, aliases: Array<{ term: string, aliasedWith: string, more: number }> }|null}
   */
  get aliasDetail() { const d = this.resAlias; return d && !d.error ? d : null; },

  /** The aliases of a table row, with the number of those not named. @param {{ aliasedWith: string, more: number }} a @returns {string} */
  aliasedText(a) { return a.more > 0 ? this.t('aliasMore', { terms: a.aliasedWith, more: a.more }) : a.aliasedWith; },

  /** @param {Array<{ more: number }>} rows @returns {boolean} some aliases are only counted */
  hasMoreAliases(rows) { return rows.some((a) => a.more > 0); },

  /** @returns {string} the defining words that are not named; '' without */
  get moreDefiningText() { return this.aliasDetail?.moreDefining ? this.t('definingMore', { more: this.aliasDetail.moreDefining }) : ''; },

  /** @returns {Array<{ runs: number, cells: ResCell[] }>} the table rows; none when the computation failed */
  get resTable() { return Array.isArray(this.resRows) ? this.resRows : []; },

  // ── General options ───────────────────────────────────────

  /** @returns {boolean} the general center-point option applies to the type */
  get showCenterPointsOption() {
    const type = designOf(this.model);
    return !type || type.centerPoints;
  },

  computed: {
    /**
     * The splits of a replicate into blocks this plan can have.
     * @returns {import('../domain/blocks.js').Split[]}
     */
    splits() { return possibleSplits(this.model); },
    /**
     * Rows of the resolution table: run counts by factor counts.
     * @returns {Array<{ runs: number, cells: ResCell[] }>}
     */
    resRows() {
      const k0 = this.model.factors.length;
      const sel = this.model.selectedRes;
      return ALL_RUNS.map((runs) => ({
        runs,
        cells: K_RANGE.map((k) => {
          const d = frac.def(k, runs);
          const selectable = Boolean(d) && k === k0;
          return {
            k,
            runs,
            cls: frac.cellClass(k, runs, { factors: this.model.factors, selectedRes: sel }),
            label: frac.cellLabel(k, runs, this.t),
            selectable,
            res: selectable ? d.res : null,
            p: selectable ? d.p : null,
          };
        }),
      }));
    },
    /**
     * Generators, defining relation and aliases of the chosen fraction, for a current design its own; null without.
     * @returns {{ generators: string[], defining: string[], moreDefining: number, aliases: Array<{ term: string, aliasedWith: string, more: number }> }|null}
     */
    resAlias() {
      const { design } = this.model;
      const own = !this.pending && design?.designType === 'frac' ? fractionGenerators(design.codedMatrix, design.p) : null;
      return frac.aliasDetail(this.model, own);
    },
    /**
     * The Taguchi arrays that fit the factors.
     * @returns {Array<{ name: string, runs: number, maxFactors: number }>}
     */
    taguchiCandidates() { return taguchi.candidates(this.model); },
  },
});
