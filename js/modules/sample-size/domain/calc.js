/**
 * D.Mike — Stichprobenumfang: Rechnung.
 *
 * Aus dem Stand des Models der erforderliche Umfang, die Effektgröße und die
 * Power-Kurve. Fehlt eine Effektangabe der gewählten Variante oder ist sie
 * nicht größer als 0, gibt es kein Ergebnis (`null`). Rein, ohne DOM und
 * i18n; die letzte Rechnung wird gemerkt, so rechnen Ansicht und Ableitung
 * je Änderung einmal.
 */
import { findRequiredN, isAgainstDirection } from '../../../engines/hypothesis-test-engine.js';
import { findRequiredNMonotone } from '../../../engines/attribute-power-engine.js';
import { VARIANTS, variantOf, algoIdOf, N_CAP, N_CAP_COUNTS } from './variants.js';

/** Kleinstes gesuchtes n bei Varianzen und Mittelwerten. */
const N_MIN = 4;

/** Unter so vielen erwarteten Ereignissen je Gruppe ist die Näherung grob. */
const FEW_EVENTS = 10;

/** Stützstellen der Kurve, soweit sie unter dem Kurvenende liegen. */
const LANDMARKS = Object.freeze([4, 5, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000]);

/**
 * @typedef {object} Inputs
 * @property {import('./variants.js').Category} category
 * @property {'one'|'two'} testType
 * @property {'two-sided'|'greater'|'less'} direction
 * @property {number} alpha
 * @property {number} power
 * @property {Record<string, Record<string, number|string|null>>} effect
 */

/**
 * @typedef {object} Analysis
 * @property {number|null} nRequired Umfang je Gruppe (höchstens `cap`); null, wenn kein n reicht (`blocked`)
 * @property {'equal'|'direction'|'design'|null} blocked warum kein n reicht: gleiche Anteile oder Raten, Effekt gegen die Testrichtung, zu wenige Versuche für die Faktoren
 * @property {number} cap Obergrenze der Suche
 * @property {boolean} capExceeded Ziel-Power auch bei `cap` nicht erreicht
 * @property {number|null} exactPower Power des exakten Tests bei `nRequired`; null, wo es keinen gibt oder kein n
 * @property {boolean} fewEvents zu wenige erwartete Ereignisse je Gruppe für die Näherung (nur zwei Stichproben)
 * @property {number|null} totalN Gesamtumfang, null wie `nRequired`
 * @property {number} alpha
 * @property {number} power
 * @property {import('./variants.js').EffectKey} effectKey
 * @property {number} effectValue
 * @property {import('./variants.js').AlgoId} algoId
 * @property {import('./variants.js').Unit} unit was n zählt
 * @property {number} perN Beobachtungen oder Versuche je n
 * @property {Array<{ n: number, power: number }>} curve Power je n
 */

/**
 * Die Power-Kurve über n: dichte Punkte ab `min` bis `min(cap, max(2·n, 30))`, dazu
 * die Lösung, Stützstellen und halbes/dreiviertel n.
 * @param {(n: number) => number} powerFn
 * @param {number} nReq
 * @param {number} [min]
 * @param {number} [cap]
 * @returns {Array<{ n: number, power: number }>}
 */
export function powerCurve(powerFn, nReq, min = N_MIN, cap = N_CAP) {
  const nMax = Math.min(cap, Math.max(nReq * 2, 30));
  const nSet = new Set();
  const step = Math.max(1, Math.round(nMax / 80));
  for (let n = min; n <= nMax; n += step) nSet.add(n);
  if (nReq < cap) nSet.add(nReq);
  nSet.add(nMax);
  for (const n of LANDMARKS) if (n <= nMax) nSet.add(n);
  if (nReq > 5 && nReq < cap) {
    nSet.add(Math.max(4, Math.round(nReq * 0.5)));
    nSet.add(Math.max(4, Math.round(nReq * 0.75)));
  }
  return [...nSet].sort((a, b) => a - b).map((n) => ({ n, power: powerFn(n) }));
}

/**
 * Der benötigte Stichprobenumfang mit Kennzahlen, wie ihn `read().result`
 * liefert.
 *
 * @typedef {object} Result
 * @property {number|null} nRequired  Umfang je Gruppe
 * @property {number|null} totalN  Gesamtumfang
 * @property {number} alpha  Signifikanzniveau
 * @property {number} power  Ziel-Teststärke
 * @property {string} effectLabel  Name der Effektgröße
 * @property {number} effectValue  Effektgröße
 * @property {'chi-square-variance'|'f-test'|'one-sample-t-test'|'two-sample-t-test'|'one-proportion'|'two-proportion'|'poisson-rate-one'|'poisson-rate-two'|'paired-t-test'|'one-way-anova'|'doe-planner'} algoId  Verfahren
 * @property {number|null} exactPower  Power des exakten Tests bei diesem Umfang
 * @property {boolean} fewEvents  Zu wenige erwartete Ereignisse je Gruppe
 */

/** @type {{ key: string, value: Analysis|null }|null} */
let memo = null;

/**
 * Die Rechnung zum Stand; `null`, solange eine Effektangabe der gewählten
 * Variante fehlt oder nicht größer als 0 ist.
 * @param {Inputs} m
 * @returns {Analysis|null}
 */
export function analyze(m) {
  const id = variantOf(m.category, m.testType);
  const variant = VARIANTS[id];
  const src = m.effect?.[id] ?? {};
  /** @type {import('./variants.js').Params} */
  const p = {};
  for (const k of variant.params) {
    const v = src[k];
    // `terms` is a choice; `fraction` is 0 for the full design.
    if (k !== 'terms' && (typeof v !== 'number' || !Number.isFinite(v) || (k === 'fraction' ? v < 0 : v <= 0))) return null;
    p[k] = v;
  }
  const isTwo = m.testType === 'two' && !variant.singleType;
  const key = JSON.stringify([id, isTwo, m.direction, m.alpha, m.power, p]);
  if (memo && memo.key === key) return memo.value;
  const powerFn = variant.powerFn(p, isTwo, m.alpha, m.direction);
  const { counts } = variant;
  const cap = counts ? N_CAP_COUNTS : N_CAP;
  const signed = variant.signedEffect?.(p);
  /** @type {Analysis['blocked']} */
  let blocked = null;
  if (variant.impossible?.(p)) blocked = 'design';
  else if (counts && signed === 0 && m.alpha < m.power) blocked = 'equal';
  else if (signed !== undefined && isAgainstDirection(signed, m.direction, m.alpha, m.power)) blocked = 'direction';
  // Without a possible n the curve still shows the power, up to N_CAP.
  let nFound = N_CAP;
  const nMin = variant.nMin ?? (counts ? 1 : undefined);
  if (!blocked) nFound = nMin === undefined ? findRequiredN(m.power, powerFn) : findRequiredNMonotone(m.power, powerFn, nMin, cap);
  const nRequired = blocked ? null : nFound;
  const capExceeded = (counts || blocked === 'design') && blocked ? false : !(powerFn(nFound) >= m.power);
  const solved = nRequired !== null && !capExceeded;
  const perN = variant.perN?.(p) ?? (isTwo ? 2 : 1);
  /** @type {Analysis} */
  const value = {
    nRequired,
    blocked,
    cap,
    capExceeded,
    exactPower: solved && counts?.exactPower ? counts.exactPower(nRequired, p, m.alpha, m.direction) : null,
    fewEvents: solved && !!counts?.eventsPerUnit && nRequired * counts.eventsPerUnit(p) < FEW_EVENTS,
    totalN: nRequired === null ? null : nRequired * perN,
    alpha: m.alpha,
    power: m.power,
    effectKey: variant.effectKey,
    effectValue: variant.effectValue(p),
    algoId: algoIdOf(m.category, m.testType),
    unit: variant.unit ?? (isTwo ? 'group' : 'sample'),
    perN,
    curve: powerCurve(powerFn, nFound, nMin ?? N_MIN, blocked ? N_CAP : cap),
  };
  memo = { key, value };
  return value;
}
