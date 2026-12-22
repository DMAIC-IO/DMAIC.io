/**
 * D.Mike — Paarweiser Vergleich: Model.
 *
 * Kriterien (getippt oder aus einem Knoten des VoC→CTx-Baums), die gemischte Paarfolge, die Vergleichsmatrix und der
 * Fortschritt; der angezeigte Reiter ist ein Ansichtsfeld. Jede Änderung der
 * Kriterien leert den Lauf und zeigt die Eingabe. Punkte und Rangfolge sind
 * abgeleitet. Ohne DOM, ohne i18n.
 *
 * Gespeichert: `{ _schema, criteria, matrix, pairs, currentPair, source, viewPhase }`.
 * Dass der Reiter zum Lauf passt, sichert die Invariante `reachablePhase` —
 * beim Laden repariert (auf `input`), beim Schreiben abgelehnt. Matrixform und
 * Paarnummern prüft das Model beim Laden nicht (nicht strenger als die
 * Altform); die Entscheidungen lehnen ein kaputtes anstehendes Paar ab.
 */
import {
  defineModel, command, list, object, number, text, oneOf, index,
} from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { finiteOrNull } from '../../../core/api/api-results.js';
import { from0, from1 } from './migrations.js';
import {
  MAX_CRITERIA, MIN_CRITERIA, PHASES, makePairs, zeroMatrix, scores, ranked,
  compareReachable, currentPairOf, resultsReachable, phaseReachable, nextCell, mirrorCell,
} from './run.js';

import { sameNodes } from './link.js';

export { MAX_CRITERIA, MIN_CRITERIA, PHASES };

/**
 * Lehnt ab, mit `param` und dem Hinweis `hintKey` für das Formular.
 * @param {string} param @param {unknown} value @param {boolean} ok @param {string} allowed @param {string} hintKey
 */
function requireHinted(param, value, ok, allowed, hintKey) {
  try {
    requireForm(param, value, ok, allowed);
  } catch (err) {
    throw Object.assign(err, { hintKey });
  }
}

/**
 * Kein Baumknoten steht zweimal in der Liste.
 * @param {ReadonlyArray<{ nodeId: string|null }>} xs @returns {boolean}
 */
function distinctNodes(xs) {
  const ids = xs.flatMap((x) => (x.nodeId === null ? [] : [x.nodeId]));
  return new Set(ids).size === ids.length;
}

/**
 * Lehnt ein Kommando ab, solange kein Vergleich läuft (`param` `command`) oder
 * das anstehende Paar keine zwei gültigen Zeilennummern der Matrix enthält
 * (`param` `pairs`); liefert sonst das Paar.
 * @param {{ matrix: ReadonlyArray<ReadonlyArray<number>>, pairs: ReadonlyArray<ReadonlyArray<number>>, currentPair: number }} m
 * @param {string} name
 * @returns {[number, number]}
 */
function requireRunning(m, name) {
  requireForm('command', name, compareReachable(m), 'a command while a comparison is running');
  const pair = currentPairOf(m);
  requireForm('pairs', m.pairs[m.currentPair], pair !== null, 'two different row numbers of the matrix');
  return /** @type {[number, number]} */ (pair);
}

/**
 * Die Auswertung des Paarvergleichs, sobald alle Paare entschieden sind.
 *
 * @typedef {object} Result
 * @property {number[]} scores  Punkte je Kriterium, in Eingabereihenfolge
 * @property {number} maxScore  höchste Punktzahl
 * @property {RankEntry[]} ranking  Rangfolge, absteigend nach Punkten
 */

/**
 * @typedef {object} RankEntry
 * @property {string} name  Kriterium
 * @property {number} score  Punkte
 * @property {number} idx  Nummer des Kriteriums ab 0
 * @property {number|null} rank  Rang ab 1; gleiche Punkte teilen sich ihn
 * @property {string|null} nodeId  Knoten im VoC→CTx-Baum, bei getippten Kriterien null
 */

/** Persisted state of the pairwise comparison: criteria, the shuffled pair order, the comparison matrix and the progress. */
export class State extends defineModel({
  version: '2.0',
  migrations: { '0→1.0': from0, '1.0→2.0': from1 },
  fields: {
    /** die Kriterien in Eingabereihenfolge, adressiert über ihre Nummer ab 0 */
    criteria: list(object({
      text: text(),
      nodeId: text({ nullable: true }),
      path: text(),
    }), { apiWrite: false }),
    /** matrix[i][j]: wie Kriterium i gegen j abgeschnitten hat (1, 0.5, 0); leer ohne Lauf */
    matrix: list(list(number()), { apiWrite: false }),
    /** die gemischte Folge der zu entscheidenden Paare, je Eintrag zwei Kriteriennummern */
    pairs: list(list(number({ integer: true })), { apiWrite: false }),
    /** wie viele Paare schon entschieden sind — der Index des nächsten in `pairs` */
    currentPair: number({ integer: true, apiWrite: false }),
    /** woher verknüpfte Kriterien stammen: Instanz des VoC→CTx-Baums (`null`: keine) und Ebene */
    source: object({
      instanceId: text({ nullable: true }),
      level: oneOf(['need', 'driver', 'req']),
    }, { apiWrite: false }),
  },
  view: {
    /** der angezeigte Reiter */
    viewPhase: oneOf(['input', 'compare', 'results']),
  },
  invariants: {
    reachablePhase: {
      fields: ['viewPhase', 'pairs', 'currentPair'],
      test(m) { return phaseReachable(m.viewPhase, m); },
      repair(m) { m._v.viewPhase = 'input'; },
    },
    uniqueNodeIds: {
      fields: ['criteria'],
      test(m) { return distinctNodes(m.criteria); },
      // Das spätere Kriterium verliert nur den Knoten: die Matrix zählt nach Nummer.
      repair(m) {
        const seen = new Set();
        for (const c of m._v.criteria) {
          if (c.nodeId !== null && seen.has(c.nodeId)) c.nodeId = null;
          seen.add(c.nodeId);
        }
      },
    },
  },
  commands: {
    addCriterion: command({
      params: { text: text({ trim: true, nonEmpty: true }) },
      returns: number({ integer: true }),
      run({ text: name }) {
        requireHinted('text', name, !this.criteria.some((c) => c.text === name), 'a name not yet in the list', 'duplicateWarning');
        requireHinted('text', name, this.criteria.length < MAX_CRITERIA, `at most ${MAX_CRITERIA} criteria`, 'maxReached');
        this.criteria.push({ text: name, nodeId: null, path: '' });
        this.clearRun();
        return this.criteria.length - 1;
      },
    }),
    removeCriterion: command({
      params: { i: index('criteria', { existing: true }) },
      run({ i }) {
        this.criteria.splice(i, 1);
        this.clearRun();
      },
    }),
    linkCriteria: command({
      params: {
        instanceId: text({ nonEmpty: true }),
        level: oneOf(['need', 'driver', 'req']),
        nodes: list(object({
          nodeId: text({ nonEmpty: true }),
          text: text({ trim: true, nonEmpty: true }),
          path: text(),
        })),
      },
      returns: number({ integer: true }),
      /** @type {import('./model.types.js').LinkCriteriaConfirm} */
      confirm({ nodes }) {
        if (sameNodes(this.criteria, nodes)) return null;
        if (this.currentPair > 0) return { key: 'confirm.linkCriteria' };
        // An empty selection only removes: worth a question even without decisions.
        return nodes.length === 0
          ? { key: 'confirm.unlinkCriteria', params: { n: this.criteria.filter((c) => c.nodeId !== null).length } }
          : null;
      },
      run({ instanceId, level, nodes }) {
        requireForm('nodes', nodes, distinctNodes(nodes), 'a list with distinct nodes');
        const typed = this.criteria.filter((c) => c.nodeId === null).map((c) => ({ ...c }));
        requireHinted('nodes', nodes, typed.length + nodes.length <= MAX_CRITERIA,
          `at most ${MAX_CRITERIA} criteria together with the typed ones`, 'maxReached');
        this.source = { instanceId, level };
        if (sameNodes(this.criteria, nodes)) {
          // Dieselben Knoten: nur Namen und Herkunft, die Nummern der Matrix bleiben.
          const byId = new Map(nodes.map((n) => [n.nodeId, n]));
          this.criteria = this.criteria.map((c) => ({ ...c, ...(c.nodeId === null ? {} : byId.get(c.nodeId)) }));
          return this.criteria.length;
        }
        this.criteria = [...typed, ...nodes.map((n) => ({ text: n.text, nodeId: n.nodeId, path: n.path }))];
        this.clearRun();
        return this.criteria.length;
      },
    }),
    startComparison: command({
      run() {
        requireForm('command', 'startComparison', this.criteria.length >= MIN_CRITERIA,
          `a command with at least ${MIN_CRITERIA} criteria`);
        const n = this.criteria.length;
        this.matrix = zeroMatrix(n);
        this.pairs = makePairs(n);
        this.currentPair = 0;
        this.viewPhase = 'compare';
      },
    }),
    chooseLeft: command({
      run() {
        const [a, b] = requireRunning(this, 'chooseLeft');
        this.decide(a, b, 1);
      },
    }),
    chooseRight: command({
      run() {
        const [a, b] = requireRunning(this, 'chooseRight');
        this.decide(b, a, 1);
      },
    }),
    tieCurrent: command({
      run() {
        const [a, b] = requireRunning(this, 'tieCurrent');
        this.decide(a, b, 0.5);
      },
    }),
    cycleCell: command({
      params: { i: index('criteria', { existing: true }), j: index('criteria', { existing: true }) },
      run({ i, j }) {
        requireForm('j', j, j !== i, 'a criterion other than i');
        requireForm('command', 'cycleCell', this.matrix.length > 0, 'a command once a comparison was started');
        const next = nextCell(this.matrix[i][j]);
        this.setCells(i, j, next);
      },
    }),
  },
  derived: {
    /**
     * Die Auswertung: Punkte je Kriterium und Rangfolge; null, solange nicht
     * alle Paare entschieden sind.
     * @this {import('./model.types.js').StateModel}
     * @returns {Result|null}
     */
    result() {
      if (!resultsReachable(this)) return null;
      const sc = scores(this.matrix);
      return {
        scores: sc.map(finiteOrNull),
        maxScore: finiteOrNull(Math.max(0, ...sc)),
        ranking: ranked(this.criteria, sc).map((r) => ({ ...r, score: finiteOrNull(r.score) })),
      };
    },
  },
}) {
  /**
   * Inhalt hat der Vergleich, sobald es ein Kriterium gibt.
   * @returns {boolean}
   */
  hasContent() {
    return this.criteria.length > 0;
  }

  /** Leert Matrix, Paare und Fortschritt und zeigt die Eingabe. */
  clearRun() {
    this.matrix = [];
    this.pairs = [];
    this.currentPair = 0;
    this.viewPhase = 'input';
  }

  /**
   * Schreibt eine Zelle und ihre Gegenzelle als neue Matrix.
   * @param {number} i @param {number} j @param {number} v Wert für matrix[i][j]
   */
  setCells(i, j, v) {
    const m = this.matrix.map((row) => row.slice());
    m[i][j] = v;
    m[j][i] = mirrorCell(v);
    this.matrix = m;
  }

  /**
   * Vermerkt die Entscheidung des anstehenden Paars und rückt vor; nach dem
   * letzten Paar zeigt die Ansicht das Ergebnis.
   * @param {number} winner @param {number} other @param {number} v 1 für Sieg, 0.5 für gleichwertig
   */
  decide(winner, other, v) {
    this.setCells(winner, other, v);
    this.currentPair += 1;
    if (this.currentPair >= this.pairs.length) this.viewPhase = 'results';
  }
}
