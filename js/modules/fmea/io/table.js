/**
 * D.Mike — FMEA Export: die Risiken als Zeilen (für `exports.table()`); der
 * Exporter macht daraus CSV und XLSX.
 */
import { findFunction } from '../domain/structure.js';
import { rpn, ap, projS, projO, projD, projAp, isMsr, msrRating, projF, projM } from '../domain/rating.js';

/**
 * A function as "element: function", with a stand-in for an empty text.
 * @param {{ element: { name: string }, fn: { text: string } }} hit
 * @param {(key: string) => string} t translator of the module
 * @returns {string}
 */
export function functionLabel({ element, fn }, t) {
  return `${element.name || t('unnamedElement')}: ${fn.text || t('unnamedFunction')}`;
}

/**
 * The rows of an FMEA-MSR: S, F and M instead of S, O and D, monitoring and
 * system response instead of the detection control, no RPN. Same layout
 * otherwise: one row per action, risk columns and targets in the first row of
 * a risk only. S has no reduction, so its target is S itself.
 * @param {{ risks: ReadonlyArray<any> }} m
 * @param {(key: string) => string} t translator of the module
 * @returns {Array<Array<string|number>>}
 */
function msrRows(m, t) {
  /** @type {Array<Array<string|number>>} */
  const rows = [[
    '#', t('step'), t('failureMode'), t('effect'), t('cause'),
    t('preventionControl'), t('monitoring'), t('systemResponse'), t('specialChar'), t('justification'),
    'S', 'F', 'M', 'AP',
    t('action'), t('responsible'), t('dueDate'), t('done'), 'ΔF', 'ΔM',
    'Proj.S', 'Proj.F', 'Proj.M', 'Proj.AP',
  ]];
  m.risks.forEach((risk, idx) => {
    const head = [idx + 1, risk.step, risk.failureMode, risk.effect, risk.cause,
      risk.prevention, risk.monitoring ?? '', risk.systemResponse ?? '', risk.specialChar, risk.justification,
      risk.sev ?? '', risk.freq ?? '', risk.mon ?? '', msrRating.ap(risk) ?? ''];
    const targets = [risk.sev ?? '', risk.freq ? projF(risk) : '', risk.mon ? projM(risk) : '', msrRating.projAp(risk) ?? ''];
    if (!risk.actions.length) {
      rows.push([...head, '', '', '', '', '', '', ...targets]);
      return;
    }
    risk.actions.forEach((/** @type {any} */ a, /** @type {number} */ ai) => {
      const cols = [a.text, a.resp, a.date, t(a.done ? 'csvYes' : 'csvNo'), a.deltaF ?? 0, a.deltaM ?? 0];
      rows.push(ai === 0
        ? [...head, ...cols, ...targets]
        : [...head.map(() => ''), ...cols, ...targets.map(() => '')]);
    });
  });
  return rows;
}

/**
 * Element, function and requirement after the process step, once the FMEA has
 * elements; otherwise the rows stay as they are. The functions above (effect)
 * and below (cause) follow, once a risk is linked to one. The number in the first
 * column marks the first row of a risk, the other rows stay empty there.
 * @param {Array<Array<string|number>>} rows
 * @param {{ risks: ReadonlyArray<any>, elements: ReadonlyArray<any> }} m
 * @param {(key: string) => string} t translator of the module
 * @returns {Array<Array<string|number>>}
 */
function withStructure(rows, m, t) {
  if (m.elements.length === 0) return rows;
  const withNet = m.risks.some((r) => r.effectFunctionId || r.causeFunctionId);
  const label = (/** @type {string|undefined} */ functionId) => {
    const hit = findFunction(m.elements, functionId);
    return hit ? functionLabel(hit, t) : '';
  };
  return rows.map((row, i) => {
    if (i === 0) return [...row.slice(0, 2), t('element'), t('elementFunction'), t('requirement'),
      ...(withNet ? [t('functionAbove'), t('functionBelow')] : []), ...row.slice(2)];
    const risk = typeof row[0] === 'number' ? m.risks[row[0] - 1] : null;
    const hit = risk && findFunction(m.elements, risk.functionId);
    const cells = hit ? [hit.element.name, hit.fn.text, hit.fn.requirement] : ['', '', ''];
    const net = withNet ? [label(risk?.effectFunctionId), label(risk?.causeFunctionId)] : [];
    return [...row.slice(0, 2), ...cells, ...net, ...row.slice(2)];
  });
}

/**
 * The rows of the risk export: S/O/D or FMEA-MSR, with the structure columns
 * if the FMEA has elements.
 * @param {{ method: string, fmeaType: string, risks: ReadonlyArray<any>, elements: ReadonlyArray<any> }} m
 * @param {(key: string) => string} t translator of the module
 * @returns {Array<Array<string|number>>}
 */
export function toRows(m, t) {
  return withStructure(isMsr(m) ? msrRows(m, t) : sodRows(m, t), m, t);
}

/**
 * Kopfzeile wie der Altexport, dann je Maßnahme eine Zeile (ein Risiko ohne
 * Maßnahme eine). Die Risikospalten und die Zielwerte stehen nur in der
 * ersten Zeile eines Risikos. Spalten: #, Prozessschritt, Fehlermodus,
 * Folge, Ursache, Vermeidung, Entdeckung, besonderes Merkmal, Begründung,
 * S, O, D, RPN, AP, Maßnahme, Verantwortlich, Zieldatum, Umgesetzt, ΔS, ΔO,
 * ΔD, Ziel-S, Ziel-O, Ziel-D, Ziel-RPN, Ziel-AP. Leere Werte sind `''`.
 * Eine FMEA-MSR hat eigene Spalten (`msrRows`).
 * @param {{ risks: ReadonlyArray<any> }} m
 * @param {(key: string) => string} t Übersetzer des Moduls
 * @returns {Array<Array<string|number>>}
 */
function sodRows(m, t) {
  const yes = t('csvYes');
  const no = t('csvNo');
  /** @type {Array<Array<string|number>>} */
  const rows = [[
    '#', t('step'), t('failureMode'), t('effect'), t('cause'),
    t('preventionControl'), t('currentControls'), t('specialChar'), t('justification'),
    'S', 'O', 'D', 'RPN', 'AP',
    t('action'), t('responsible'), t('dueDate'), t('done'), 'ΔS', 'ΔO', 'ΔD',
    'Proj.S', 'Proj.O', 'Proj.D', 'Proj.RPN', 'Proj.AP',
  ]];
  m.risks.forEach((risk, idx) => {
    const s = risk.sev ?? 0, o = risk.occ ?? 0, d = risk.det ?? 0;
    const value = rpn(risk);
    // Ziel-S/O/D leer bei unbewerteter Stufe, wie die Tabelle sie zeigt.
    const ps = s ? projS(risk) : '', po = o ? projO(risk) : '', pd = d ? projD(risk) : '';
    const prpn = (s && o && d) ? Number(ps) * Number(po) * Number(pd) : '';
    const head = [idx + 1, risk.step, risk.failureMode, risk.effect, risk.cause,
      risk.prevention, risk.control, risk.specialChar, risk.justification,
      s || '', o || '', d || '', value || '', ap(risk) || ''];
    const blankHead = head.map(() => '');
    const pap = projAp(risk) || '';
    if (!risk.actions.length) {
      rows.push([...head, '', '', '', '', '', '', '', ps, po, pd, prpn, pap]);
      return;
    }
    risk.actions.forEach((/** @type {any} */ a, /** @type {number} */ ai) => {
      const actionCols = [a.text, a.resp, a.date, a.done ? yes : no, a.deltaS, a.deltaO, a.deltaD];
      rows.push(ai === 0
        ? [...head, ...actionCols, ps, po, pd, prpn, pap]
        : [...blankHead, ...actionCols, '', '', '', '', '']);
    });
  });
  return rows;
}
