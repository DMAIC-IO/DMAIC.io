/**
 * D.Mike — Activity-Flowchart: Bandzeilen und Rasterlayout.
 *
 * Reine Funktionen über der Schrittliste. Die Zeilen sind die Bänder von oben
 * nach unten (Hauptpfad, dann je Raute ihr Band, tiefenzuerst unter dem Band,
 * in dem die Raute steht). Das Layout vergibt jedem Schritt eine Spalte:
 * gepackt je Band, eine Raute reicht ihre Spalte an ihr Band weiter, ein
 * Rückwärtsband läuft nach links, und der Hauptpfad weicht aus, wo ein Umweg
 * Platz für seinen Ausgang braucht. Wo verschachtelte Umwege diese Packung
 * verletzen, rechnet `solve` die Spalten aus den Abständen.
 */
import { MAIN_BRANCH, BRANCH_PREFIX } from './branches.js';

/**
 * @typedef {{ id: string, kind: string, branchId: string, decision: { label: string, noTarget: string }|null }} LayoutStep
 * @typedef {{ id: string, ownerId: string|null, label: string, depth: number }} BandRow
 * @typedef {{ colOf: Map<string, number>, count: number, unreachable: Set<string> }} Layout
 *   `unreachable`: Rauten, zu deren Ziel kein Ausgang führt — es steht im eigenen
 *   Umweg, oder die Umwege widersprechen sich
 * @typedef {{ from: string, to: string, gap: number }} Distance Spalte(to) ≥ Spalte(from) + gap
 */

/**
 * Die übersetzte Beschriftung eines Bands.
 * @param {LayoutStep|null} owner die Raute des Bands, beim Hauptpfad `null`
 * @param {(key: string, params?: object) => string} t Übersetzer des Moduls
 * @returns {string}
 */
export function bandLabel(owner, t) {
  if (!owner) return t('mainPath');
  return t('bandLabel', { q: owner.decision?.label || t('unnamedDecision') });
}

/**
 * Die Bandzeilen von oben nach unten.
 * @param {LayoutStep[]} steps
 * @param {(owner: LayoutStep|null) => string} label Beschriftung je Band
 * @returns {BandRow[]}
 */
export function bandRows(steps, label) {
  /** @type {BandRow[]} */
  const rows = [];
  /** @param {string} branchId @param {LayoutStep|null} owner @param {number} depth */
  const walk = (branchId, owner, depth) => {
    rows.push({ id: branchId, ownerId: owner ? owner.id : null, label: label(owner), depth });
    steps
      .filter((s) => s.kind === 'decision' && s.branchId === branchId)
      .forEach((d) => walk(BRANCH_PREFIX + d.id, d, depth + 1));
  };
  walk(MAIN_BRANCH, null, 0);
  return rows;
}

/**
 * Der Schritt und die Rauten, in deren Umwegen er steht, von innen nach außen.
 * @param {LayoutStep[]} steps @param {LayoutStep} step @returns {LayoutStep[]}
 */
function pathOf(steps, step) {
  const path = [step];
  for (let s = step; s.branchId !== MAIN_BRANCH;) {
    const owner = steps.find((x) => BRANCH_PREFIX + x.id === s.branchId);
    if (!owner || path.includes(owner)) break;
    path.push(owner);
    s = owner;
  }
  return path;
}

/** Läuft das Band, in dem der Schritt steht, nach links? @param {LayoutStep[]} steps @param {LayoutStep} step @returns {boolean} */
function inBackwardBand(steps, step) {
  const owner = pathOf(steps, step)[1];
  return !!owner && !!bandFlow(steps, owner)?.backward;
}

/**
 * Wohin der Umweg einer Raute führt und in welche Richtung ihr Band läuft. Ein
 * Ziel links von der Raute ist eine Nacharbeitsschleife (Band läuft nach
 * links); `'end'` oder ein unbekanntes Ziel ist eine Sackgasse. Auf dem
 * Hauptpfad steht links, was früher in der Kette kommt; in einem Band, das
 * selbst nach links läuft, ist es umgekehrt. Verglichen wird im innersten Band,
 * das Raute und Ziel (oder ihre umgebenden Rauten) gemeinsam haben.
 * @param {LayoutStep[]} steps @param {LayoutStep} decision
 * @returns {{ target: LayoutStep, backward: boolean, inside: boolean }|null}
 *   `inside`: das Ziel steht im eigenen Umweg der Raute
 */
export function bandFlow(steps, decision) {
  const id = decision?.decision?.noTarget || 'end';
  const target = id === 'end' ? undefined : steps.find((s) => s.id === id);
  if (!target) return null;
  const targets = pathOf(steps, target);
  if (targets.includes(decision)) return { target, backward: false, inside: true };
  for (const step of pathOf(steps, decision)) {
    const other = targets.find((s) => s.branchId === step.branchId);
    if (!other) continue;
    // Die Raute steht im Umweg ihres Ziels: zurück heißt gegen dessen Laufrichtung.
    if (other === step) return { target, backward: !bandFlow(steps, step)?.backward, inside: false };
    const earlier = steps.indexOf(other) < steps.indexOf(step);
    return { target, backward: earlier !== inBackwardBand(steps, step), inside: false };
  }
  return { target, backward: steps.indexOf(target) < steps.indexOf(decision), inside: false };
}

/** Steht für die erste Spalte. */
const LEFT_EDGE = '';

/**
 * Was jede Anordnung einhalten muss: ein Band beginnt unter seiner Raute, seine
 * Schritte folgen in Laufrichtung aufeinander, und zwischen letzter Karte und
 * Wiedereinstieg bleibt eine Spalte frei. Ohne Ausgang braucht ein Rückwärtsband
 * links von sich Platz für den Namen des Ziels.
 * @param {LayoutStep[]} steps @param {Set<string>} unreachable @returns {Distance[]}
 */
function distancesOf(steps, unreachable) {
  /** @type {Distance[]} */
  const out = [];
  const apart = (/** @type {string} */ a, /** @type {string} */ b, /** @type {number} */ gap, /** @type {boolean} */ back) => (
    out.push(back ? { from: b, to: a, gap } : { from: a, to: b, gap }));
  const chain = (/** @type {LayoutStep[]} */ members, /** @type {boolean} */ back) => (
    members.slice(1).forEach((s, i) => apart(members[i].id, s.id, 1, back)));
  chain(steps.filter((s) => s.branchId === MAIN_BRANCH), false);
  for (const d of steps) {
    if (d.kind !== 'decision') continue;
    const members = steps.filter((s) => s.branchId === BRANCH_PREFIX + d.id);
    const flow = bandFlow(steps, d);
    const back = !!flow?.backward;
    if (members.length) out.push({ from: d.id, to: members[0].id, gap: 0 }, { from: members[0].id, to: d.id, gap: 0 });
    chain(members, back);
    const last = (members.at(-1) ?? d).id;
    if (flow && !unreachable.has(d.id)) apart(last, flow.target.id, 2, back);
    else if (back) out.push({ from: LEFT_EDGE, to: last, gap: 1 });
  }
  return out;
}

/**
 * Die kleinsten Spalten, die alle Abstände einhalten.
 * @param {LayoutStep[]} steps @param {Distance[]} distances
 * @returns {Map<string, number>|null} `null`, wenn sie sich widersprechen
 */
function solve(steps, distances) {
  const colOf = new Map([[LEFT_EDGE, 1], ...steps.map((s) => /** @type {[string, number]} */ ([s.id, 1]))]);
  for (let round = 0; round <= steps.length; round++) {
    let moved = false;
    for (const { from, to, gap } of distances) {
      const min = Number(colOf.get(from)) + gap;
      if (Number(colOf.get(to)) >= min) continue;
      colOf.set(to, min);
      moved = true;
    }
    if (!moved) {
      colOf.delete(LEFT_EDGE);
      return colOf;
    }
  }
  return null;
}

/**
 * Löst die Kette; widersprechen sich die Umwege, verlieren die Rauten der Reihe
 * nach ihren Ausgang, bis die übrigen aufgehen.
 * @param {LayoutStep[]} steps @param {Set<string>} inside Rauten mit Ziel im eigenen Umweg
 * @returns {{ colOf: Map<string, number>, unreachable: Set<string> }|null}
 */
function solveChain(steps, inside) {
  const all = solve(steps, distancesOf(steps, inside));
  if (all) return { colOf: all, unreachable: inside };
  const targeted = steps.filter((s) => s.kind === 'decision' && !inside.has(s.id) && bandFlow(steps, s));
  const unreachable = new Set([...inside, ...targeted.map((s) => s.id)]);
  let colOf = solve(steps, distancesOf(steps, unreachable));
  if (!colOf) return null;
  for (const { id } of targeted) {
    unreachable.delete(id);
    const next = solve(steps, distancesOf(steps, unreachable));
    if (next) colOf = next;
    else unreachable.add(id);
  }
  return { colOf, unreachable };
}

/**
 * Die Packung: Spalte je Schritt (1-basiert).
 *
 * Jedes Band packt seine Schritte in seiner Laufrichtung; eine Raute reicht ihre
 * Spalte an ihr Band weiter, so steht die erste Umwegkarte direkt unter ihr.
 * Der Ausgang eines Bands braucht eine eigene Spalte zwischen seiner letzten
 * Karte und dem Wiedereinstieg, ein Umweg muss sein Ziel also um zwei Spalten
 * verfehlen. Wo er das nicht tut, rückt die Kette: vorwärts rücken das Ziel und
 * alles danach außer dem Umweg selbst, rückwärts alles hinter dem Ziel samt
 * Umweg. Wiederholt, bis nichts mehr rückt.
 * @param {LayoutStep[]} steps
 * @returns {Map<string, number>}
 */
function packed(steps) {
  /** @type {Map<string, number>} */
  const colOf = new Map();
  const next = new Map([[MAIN_BRANCH, 1]]);
  const dir = new Map([[MAIN_BRANCH, 1]]);
  for (const s of steps) {
    const c = next.get(s.branchId) ?? 1;
    colOf.set(s.id, c);
    next.set(s.branchId, c + (dir.get(s.branchId) ?? 1));
    if (s.kind === 'decision') {
      next.set(BRANCH_PREFIX + s.id, c);
      dir.set(BRANCH_PREFIX + s.id, bandFlow(steps, s)?.backward ? -1 : 1);
    }
  }

  const indexOf = new Map(steps.map((s, i) => [s.id, i]));
  for (let guard = 0; guard < steps.length + 1; guard++) {
    let shifted = false;
    for (const d of steps) {
      if (d.kind !== 'decision') continue;
      const flow = bandFlow(steps, d);
      if (!flow || flow.inside) continue;
      const band = BRANCH_PREFIX + d.id;
      const members = steps.filter((s) => s.branchId === band);
      const cols = [colOf.get(d.id), ...members.map((s) => colOf.get(s.id))].map(Number);
      const targetCol = Number(colOf.get(flow.target.id));
      const from = Number(indexOf.get(flow.target.id));
      const need = flow.backward
        ? targetCol + 2 - Math.min(...cols)
        : Math.max(...cols) + 2 - targetCol;
      if (need <= 0) continue;
      const own = flow.backward ? new Set() : new Set([d.id, ...members.map((s) => s.id)]);
      const start = flow.backward ? from + 1 : from;
      steps.forEach((s, i) => {
        if (i >= start && !own.has(s.id)) colOf.set(s.id, Number(colOf.get(s.id)) + need);
      });
      shifted = true;
    }
    if (!shifted) break;
  }

  return colOf;
}

/**
 * Spalte je Schritt (1-basiert), Zahl der Spalten und unerreichbare Ziele: die
 * Packung, solange sie alle Abstände einhält, sonst die Lösung aus den Abständen.
 * @param {LayoutStep[]} steps
 * @returns {Layout}
 */
export function layoutOf(steps) {
  const inside = new Set(steps.filter((s) => s.kind === 'decision' && bandFlow(steps, s)?.inside).map((s) => s.id));
  const pack = packed(steps);
  const col = (/** @type {string} */ id) => (id === LEFT_EDGE ? 1 : Number(pack.get(id)));
  const fits = distancesOf(steps, inside).every(({ from, to, gap }) => col(to) >= col(from) + gap);
  const { colOf, unreachable } = (fits ? null : solveChain(steps, inside)) ?? { colOf: pack, unreachable: inside };
  return { colOf, count: Math.max(0, ...colOf.values()), unreachable };
}

/**
 * Die Signatur, von der das Layout abhängt: ids, Arten, Bänder und Ziele —
 * keine Texte.
 * @param {LayoutStep[]} steps @returns {string}
 */
export function chainSignature(steps) {
  return steps.map((s) => [s.id, s.kind, s.branchId, s.decision?.noTarget ?? ''].join('\u0001')).join('\u0002');
}

/** Merker je Model: letzte Signatur und ihr Layout. */
const memo = new WeakMap();

/**
 * `layoutOf` mit einem Merker je Model: dieselbe Kette liefert dasselbe Objekt,
 * jede Karte, Bahn und Marke fragt so nur einmal je Stand.
 * @param {{ steps: LayoutStep[] }} model
 * @returns {Layout}
 */
export function layoutFor(model) {
  const key = chainSignature(model.steps);
  const hit = memo.get(model);
  if (hit && hit.key === key) return hit.layout;
  const layout = layoutOf(model.steps);
  memo.set(model, { key, layout });
  return layout;
}
