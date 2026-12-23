/**
 * D.Mike — Solution selection: model.
 *
 * Criteria (weighted or must) and solutions, with separate ratings for the
 * Pugh matrix and the weighted sum, the chosen method and the decision of the
 * team. No DOM, no i18n.
 *
 * A Pugh rating belongs to its reference: the key holds the reference, so
 * changing it shows the ratings made against the new one and keeps the others.
 * Must checks are facts and shared by both methods. A missing entry means "not
 * rated yet". Removing a criterion or solution removes its entries.
 *
 * Stored: `{ _schema, method, criteria, alternatives, datumId, mustChecks, pughRatings, scores, decision }`.
 */
import {
  defineModel, command, list, object, map, text, number, oneOf, idOf, index,
} from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { uid } from '../../../core/uid.js';
import { cellKey, originKey, pughKey } from './keys.js';
import { evaluate } from './results.js';
import { sensitivity } from './sensitivity.js';

/** Most criteria a matrix takes. */
export const MAX_CRITERIA = 30;
/** Most solutions a matrix takes. */
export const MAX_ALTERNATIVES = 12;

/**
 * Lists the types the derived values use, so the description shows their shape.
 * @typedef {import('./results.js').Evaluation} Evaluation
 * @typedef {import('./sensitivity.js').SensitivityRow} SensitivityRow
 */

/**
 * Reject with `param` and the hint `hintKey` for the user interface.
 * @param {string} param @param {unknown} value @param {boolean} ok @param {string} allowed @param {string} hintKey
 */
function requireHinted(param, value, ok, allowed, hintKey) {
  try {
    requireForm(param, value, ok, allowed);
  } catch (err) {
    throw Object.assign(/** @type {Error} */ (err), { hintKey });
  }
}

/** @param {string} id @returns {boolean} usable as part of a map key */
const validId = (id) => id !== '' && !id.includes(':');

/** @param {ReadonlyArray<{ id: string }>} items @returns {boolean} */
function distinctIds(items) {
  return items.every((x) => validId(x.id)) && new Set(items.map((x) => x.id)).size === items.length;
}

/**
 * Later duplicates go, unusable ids are renewed.
 * @template {{ id: string }} T
 * @param {T[]} items @returns {T[]}
 */
function repairIds(items) {
  const seen = new Set();
  return items.filter((x) => {
    if (!validId(x.id)) x.id = uid();
    if (seen.has(x.id)) return false;
    seen.add(x.id);
    return true;
  });
}

/**
 * The entries of a map whose key passes.
 * @template T
 * @param {Readonly<Record<string, T>>} entries @param {(key: string) => boolean} keep @returns {Record<string, T>}
 */
function keepKeys(entries, keep) {
  return Object.fromEntries(Object.entries(entries).filter(([k]) => keep(k)));
}

/**
 * Checks for the keys of the rating maps.
 * @param {{ criteria: ReadonlyArray<{ id: string }>, alternatives: ReadonlyArray<{ id: string }> }} m
 */
function keyChecks(m) {
  const criteria = new Set(m.criteria.map((c) => c.id));
  const alternatives = new Set(m.alternatives.map((a) => a.id));
  return {
    /** @param {string} key @returns {boolean} */
    cell(key) {
      const [a, c, ...rest] = key.split(':');
      return rest.length === 0 && alternatives.has(a) && criteria.has(c);
    },
    /** @param {string} key @returns {boolean} */
    pugh(key) {
      const [d, a, c, ...rest] = key.split(':');
      return rest.length === 0 && d !== a && alternatives.has(d) && alternatives.has(a) && criteria.has(c);
    },
  };
}

/**
 * Move the element with an id to its end index.
 * @template {{ id: string }} T
 * @param {ReadonlyArray<T>} items @param {string} id @param {number} to @returns {T[]}
 */
function moved(items, id, to) {
  const out = items.slice();
  const [item] = out.splice(out.findIndex((x) => x.id === id), 1);
  out.splice(to, 0, item);
  return out;
}

/** Persisted state of the solution selection: criteria, solutions, ratings per method and the decision. */
export class State extends defineModel({
  version: '1.0',
  fields: {
    /** the active method; it selects the valid result */
    method: oneOf(['pugh', 'weighted']),
    /** the criteria (rows) in display order */
    criteria: list(object({
      id: text(),
      name: text(),
      kind: oneOf(['weighted', 'must']),
      weight: number({ integer: true, min: 1, max: 10, default: 5 }),
    }), { maxCount: 30 }),
    /** the solutions (columns) in display order; `origin` names the concept a solution was taken from */
    alternatives: list(object({
      id: text(),
      name: text(),
      note: text(),
      origin: object({ instanceId: text(), conceptId: text() }, { nullable: true }),
    }), { maxCount: 12 }),
    /** id of the solution the Pugh matrix compares with; null only without solutions */
    datumId: text({ nullable: true }),
    /** `<solution>:<criterion>` → does the solution meet the must criterion */
    mustChecks: map(text(), oneOf(['met', 'failed'])),
    /** `<reference>:<solution>:<criterion>` → better (1), equal (0) or worse (-1) than the reference */
    pughRatings: map(text(), number({ integer: true, min: -1, max: 1 })),
    /** `<solution>:<criterion>` → points 1 to 10 */
    scores: map(text(), number({ integer: true, min: 1, max: 10 })),
    /** the choice of the team and its reason */
    decision: object({ alternativeId: text({ nullable: true }), reason: text() }),
  },
  invariants: {
    uniqueIds: {
      fields: ['criteria', 'alternatives'],
      test(m) { return distinctIds(m.criteria) && distinctIds(m.alternatives); },
      repair(m) {
        m._v.criteria = repairIds(m._v.criteria);
        m._v.alternatives = repairIds(m._v.alternatives);
      },
    },
    validDatum: {
      fields: ['datumId', 'alternatives'],
      test(m) {
        return m.alternatives.length === 0 ? m.datumId === null : m.alternatives.some((a) => a.id === m.datumId);
      },
      repair(m) { m._v.datumId = m._v.alternatives[0]?.id ?? null; },
    },
    knownRatings: {
      fields: ['mustChecks', 'pughRatings', 'scores', 'criteria', 'alternatives'],
      test(m) {
        const ok = keyChecks(m);
        return Object.keys(m.mustChecks).every(ok.cell) && Object.keys(m.scores).every(ok.cell)
          && Object.keys(m.pughRatings).every(ok.pugh);
      },
      repair(m) {
        const ok = keyChecks(m._v);
        m._v.mustChecks = keepKeys(m._v.mustChecks, ok.cell);
        m._v.scores = keepKeys(m._v.scores, ok.cell);
        m._v.pughRatings = keepKeys(m._v.pughRatings, ok.pugh);
      },
    },
    validDecision: {
      fields: ['decision', 'alternatives'],
      test(m) {
        const id = m.decision.alternativeId;
        return id === null || m.alternatives.some((a) => a.id === id);
      },
      repair(m) { m._v.decision.alternativeId = null; },
    },
  },
  commands: {
    addCriterion: command({
      returns: text(),
      run() {
        requireHinted('command', 'addCriterion', this.criteria.length < MAX_CRITERIA, `at most ${MAX_CRITERIA} criteria`, 'maxCriteria');
        const id = uid();
        this.criteria.push({ id, name: '', kind: 'weighted', weight: 5 });
        return id;
      },
    }),
    removeCriterion: command({
      params: { criterionId: idOf('criteria') },
      run({ criterionId }) {
        this.criteria = this.criteria.filter((c) => c.id !== criterionId);
        this.dropUnknownRatings();
      },
    }),
    moveCriterion: command({
      params: { criterionId: idOf('criteria'), to: index('criteria', { existing: true }) },
      run({ criterionId, to }) { this.criteria = moved(this.criteria, criterionId, to); },
    }),
    addAlternative: command({
      returns: text(),
      run() {
        requireHinted('command', 'addAlternative', this.alternatives.length < MAX_ALTERNATIVES, `at most ${MAX_ALTERNATIVES} solutions`, 'maxAlternatives');
        const id = uid();
        this.alternatives.push({ id, name: '', note: '', origin: null });
        this.datumId ??= id;
        return id;
      },
    }),
    removeAlternative: command({
      params: { alternativeId: idOf('alternatives') },
      run({ alternativeId }) {
        this.alternatives = this.alternatives.filter((a) => a.id !== alternativeId);
        if (this.datumId === alternativeId) this.datumId = this.alternatives[0]?.id ?? null;
        if (this.decision.alternativeId === alternativeId) this.decision.alternativeId = null;
        this.dropUnknownRatings();
      },
    }),
    moveAlternative: command({
      params: { alternativeId: idOf('alternatives'), to: index('alternatives', { existing: true }) },
      run({ alternativeId, to }) { this.alternatives = moved(this.alternatives, alternativeId, to); },
    }),
    setDatum: command({
      params: { alternativeId: idOf('alternatives') },
      run({ alternativeId }) { this.datumId = alternativeId; },
    }),
    setMustCheck: command({
      params: { alternativeId: idOf('alternatives'), criterionId: idOf('criteria'), value: oneOf(['met', 'failed'], { nullable: true }) },
      run({ alternativeId, criterionId, value }) {
        this.requireKind(criterionId, 'must');
        this.mustChecks = this.withEntry(this.mustChecks, cellKey(alternativeId, criterionId), value);
      },
    }),
    setPughRating: command({
      params: { alternativeId: idOf('alternatives'), criterionId: idOf('criteria'), value: number({ integer: true, min: -1, max: 1, nullable: true }) },
      run({ alternativeId, criterionId, value }) {
        requireForm('alternativeId', alternativeId, alternativeId !== this.datumId, 'a solution other than the reference');
        this.requireKind(criterionId, 'weighted');
        this.pughRatings = this.withEntry(this.pughRatings, pughKey(this.datumId, alternativeId, criterionId), value);
      },
    }),
    setScore: command({
      params: { alternativeId: idOf('alternatives'), criterionId: idOf('criteria'), value: number({ integer: true, min: 1, max: 10, nullable: true }) },
      run({ alternativeId, criterionId, value }) {
        this.requireKind(criterionId, 'weighted');
        this.scores = this.withEntry(this.scores, cellKey(alternativeId, criterionId), value);
      },
    }),
    importConcepts: command({
      params: {
        concepts: list(object({
          name: text(),
          note: text(),
          origin: object({ instanceId: text({ nonEmpty: true }), conceptId: text({ nonEmpty: true }) }),
        })),
      },
      returns: number({ integer: true }),
      run({ concepts }) {
        requireHinted('concepts', concepts, this.alternatives.length + concepts.length <= MAX_ALTERNATIVES,
          `at most ${MAX_ALTERNATIVES} solutions together with the existing ones`, 'maxAlternatives');
        const origins = [...this.alternatives, ...concepts].flatMap((a) => (a.origin ? [originKey(a.origin)] : []));
        requireHinted('concepts', concepts, new Set(origins).size === origins.length, 'concepts not taken over yet, each once', 'conceptKnown');
        this.alternatives = [...this.alternatives, ...concepts.map((c) => ({ id: uid(), name: c.name, note: c.note, origin: { ...c.origin } }))];
        this.datumId ??= this.alternatives[0]?.id ?? null;
        return concepts.length;
      },
    }),
    importCriteria: command({
      params: {
        criteria: list(object({
          criterionId: text({ nullable: true }),
          name: text(),
          weight: number({ integer: true, min: 1, max: 10 }),
        })),
      },
      returns: number({ integer: true }),
      run({ criteria }) {
        const ids = criteria.flatMap((c) => (c.criterionId === null ? [] : [c.criterionId]));
        const weighted = new Set(this.criteria.filter((c) => c.kind === 'weighted').map((c) => c.id));
        requireForm('criteria', criteria, new Set(ids).size === ids.length && ids.every((id) => weighted.has(id)),
          'criterionId null or the id of a weighted criterion, each once');
        requireHinted('criteria', criteria, this.criteria.length + criteria.length - ids.length <= MAX_CRITERIA,
          `at most ${MAX_CRITERIA} criteria together with the existing ones`, 'maxCriteria');
        const weights = new Map(criteria.map((c) => [c.criterionId, c.weight]));
        this.criteria = [
          ...this.criteria.map((c) => ({ ...c, weight: weights.get(c.id) ?? c.weight })),
          ...criteria.filter((c) => c.criterionId === null).map((c) => ({ id: uid(), name: c.name, kind: /** @type {const} */ ('weighted'), weight: c.weight })),
        ];
        return criteria.length;
      },
    }),
    decide: command({
      params: { alternativeId: idOf('alternatives') },
      run({ alternativeId }) { this.decision.alternativeId = alternativeId; },
    }),
    clearDecision: command({
      run() { this.decision.alternativeId = null; },
    }),
  },
  derived: {
    /**
     * State, values and rank of every solution under the active method.
     * @this {import('./model.types.js').StateModel}
     * @returns {Evaluation}
     */
    result() { return evaluate(this); },
    /**
     * Per weighted criterion the nearest weight that changes the leader; null
     * without the weighted sum or with fewer than two ranked solutions.
     * @this {import('./model.types.js').StateModel}
     * @returns {SensitivityRow[]|null}
     */
    sensitivity() { return sensitivity(this); },
  },
}) {
  /**
   * Reject a criterion of the other kind.
   * @param {string} criterionId @param {'must'|'weighted'} kind
   */
  requireKind(criterionId, kind) {
    const found = this.criteria.find((/** @type {{ id: string }} */ c) => c.id === criterionId);
    requireForm('criterionId', criterionId, found?.kind === kind, `a ${kind} criterion`);
  }

  /**
   * A copy of a rating map with one entry set, or without it for `null`.
   * @template T
   * @param {Readonly<Record<string, T>>} entries @param {string} key @param {T|null} value @returns {Record<string, T>}
   */
  withEntry(entries, key, value) {
    return value === null ? keepKeys(entries, (k) => k !== key) : { ...entries, [key]: value };
  }

  /** Remove the ratings of criteria and solutions that are gone. */
  dropUnknownRatings() {
    const ok = keyChecks(/** @type {import('./model.types.js').StateModel} */ (/** @type {unknown} */ (this)));
    this.mustChecks = keepKeys(this.mustChecks, ok.cell);
    this.scores = keepKeys(this.scores, ok.cell);
    this.pughRatings = keepKeys(this.pughRatings, ok.pugh);
  }
}
