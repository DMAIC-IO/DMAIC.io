/**
 * Algorithm Lab — self-test: the content of the record, section by section.
 *
 * SECTIONS is the order in the file. A section is a function that returns its
 * title and blocks, or null when it has nothing to say; to change the record,
 * change the list or one function. The file itself is made in record-html.js.
 */
import { figuresOf, resultOf, totalsOf } from './runner.js';
import { OUTSIDE_LAB, REFERENCE_ELSEWHERE } from './outside-lab.js';
import { algoPlainName, locValue } from '../lab-text.js';

/**
 * @typedef {import('./runner.js').SelfTestRecord} SelfTestRecord
 * @typedef {import('./runner.js').ProcedureRecord} ProcedureRecord
 * @typedef {import('./runner.js').CaseRecord} CaseRecord
 * @typedef {import('./runner.js').Tolerance} Tolerance
 * @typedef {{ text: string } | { list: string[] } | { facts: Array<[string, string]> }
 *   | { head: string[], rows: string[][], numeric?: number[] }} Block `numeric`: right-aligned columns
 * @typedef {{ title: string, blocks: Block[] }} Section
 * @typedef {object} Context
 * @property {SelfTestRecord} record
 * @property {import('./environment.js').AppBuild} build
 * @property {import('./environment.js').Platform} platform
 * @property {string} lang
 * @property {(key: string, params?: object) => string} t texts below `lab.selfTest`
 * @property {(key: string) => string} caseText texts below `lab.validation`
 * @property {(date: Date) => string} dateTime
 * @property {(iso: string) => string} day
 */

/** @param {ProcedureRecord} p @param {Context} c */
const nameOf = (p, c) => algoPlainName(p, c.lang);

/**
 * A tolerance in words: "rel. 1e-10 / abs. 1e-12", or that the values must be equal.
 * No-break spaces and hyphens keep each number on one line.
 * @param {Tolerance} tolerance @param {(key: string, params?: object) => string} t
 * @returns {string}
 */
export function toleranceText({ relative, absolute }, t) {
  if (relative === 0 && absolute === 0) return t('toleranceExact');
  return [relative > 0 ? t('toleranceRelative', { value: relative.toExponential() }) : '',
    absolute > 0 ? t('toleranceAbsolute', { value: absolute.toExponential() }) : '']
    .filter(Boolean).map((text) => text.replaceAll(' ', '\u00a0').replaceAll('-', '\u2011')).join(' / ');
}

/**
 * "3 of 3", or a dash where there is no case of the kind.
 * @param {{ passed: number, total: number }} n @param {(key: string, params?: object) => string} t
 * @returns {string}
 */
export function shareText({ passed, total }, t) {
  return total === 0 ? '–' : t('ofTotal', { n: passed, total });
}

/** What went wrong in a case. @param {CaseRecord} k @param {Context} c */
const reasonOf = (k, c) => (k.key ? c.caseText(k.key) : k.details);

/** @param {ProcedureRecord} p @param {Context} c */
const missingReference = (p, c) => c.t(`noReference.${REFERENCE_ELSEWHERE[p.id] ?? 'none'}`);

/** @type {Record<string, (c: Context) => Section|null>} */
const section = {
  head: (c) => ({
    title: '',
    blocks: [{ facts: [
      [c.t('record.version'), c.build.released === false ? c.t('record.developmentBuild', { version: c.build.version }) : c.build.version],
      [c.t('record.date'), c.dateTime(c.record.finishedAt)],
      [c.t('record.browser'), c.platform.browser ?? c.t('record.unknown')],
      [c.t('record.system'), c.platform.system ?? c.t('record.unknown')],
      [c.t('record.userAgent'), c.platform.userAgent],
      [c.t('record.scope'), c.t(c.record.cancelled ? 'record.cancelled' : 'record.complete')],
    ] }],
  }),

  meaning: (c) => ({ title: c.t('record.meaningTitle'), blocks: [{ text: c.t('about') }, { text: c.t('limits') }] }),

  summary: (c) => {
    const { procedures, reference, other } = totalsOf(c.record);
    const cases = (/** @type {typeof reference} */ n) => [n.total, n.passed, n.failed, n.notRun].map(String);
    return {
      title: c.t('record.summaryTitle'),
      blocks: [
        { head: [c.t('col.procedures'), c.t('col.count')], numeric: [1], rows: [
          ...(/** @type {const} */ (['passed', 'failed', 'noReference', 'notRun'])).map((r) => [c.t(`resultLong.${r}`), String(procedures[r])]),
          [c.t('total'), String(procedures.total)]] },
        { head: [c.t('col.cases'), c.t('total'), c.t('result.passed'), c.t('result.failed'), c.t('result.notRun')], numeric: [1, 2, 3, 4], rows: [
          [c.t('casesReference'), ...cases(reference)], [c.t('casesOther'), ...cases(other)]] },
      ],
    };
  },

  deviations: (c) => {
    const rows = c.record.procedures.flatMap((p) => p.cases.filter((k) => k.status === 'failed')
      .map((k) => [nameOf(p, c), k.id, k.tolerance ? toleranceText(k.tolerance, c.t) : '', reasonOf(k, c)]));
    return rows.length === 0 ? null : {
      title: c.t('record.deviationsTitle'),
      blocks: [{ text: c.t('record.deviationsText') }, { head: [c.t('col.procedure'), c.t('col.case'), c.t('col.tolerance'), c.t('col.deviation')], rows }],
    };
  },

  notRun: (c) => {
    const rows = c.record.procedures.filter((p) => p.cases.length === 0 || p.cases.some((k) => k.status === 'notRun')).map((p) => {
      const { all } = figuresOf(p);
      const reason = p.loadFailed ? 'load' : all.total === 0 ? 'noCases' : 'cancelled';
      return [nameOf(p, c), c.t('ofTotal', { n: all.notRun, total: all.total }), c.t(`notRunReason.${reason}`)];
    });
    return rows.length === 0 ? null : {
      title: c.t('record.notRunTitle'),
      blocks: [{ head: [c.t('col.procedure'), c.t('col.casesNotRun'), c.t('col.reason')], rows }],
    };
  },

  noReference: (c) => {
    const rows = c.record.procedures.filter((p) => !p.cases.some((k) => k.evidence)).map((p) => [nameOf(p, c), missingReference(p, c)]);
    return rows.length === 0 ? null : {
      title: c.t('record.noReferenceTitle'),
      blocks: [{ text: c.t('record.noReferenceText') }, { head: [c.t('col.procedure'), c.t('col.reason')], rows }],
    };
  },

  procedures: (c) => ({
    title: c.t('record.proceduresTitle'),
    blocks: [{
      head: [c.t('col.procedure'), c.t('col.result'), c.t('col.referencePassed'), c.t('col.otherPassed'), c.t('col.failed'), c.t('col.sources'), c.t('col.tolerance')],
      numeric: [2, 3, 4],
      rows: c.record.procedures.map((p) => {
        const f = figuresOf(p);
        return [nameOf(p, c), c.t(`result.${resultOf(p)}`), shareText(f.reference, c.t), shareText(f.other, c.t), String(f.all.failed),
          f.kinds.map((k) => c.t(`kind.${k}`)).join(', ') || '–', f.tolerances.map((x) => toleranceText(x, c.t)).join('; ') || '–'];
      }),
    }],
  }),

  references: (c) => ({
    title: c.t('record.referencesTitle'),
    blocks: [{ text: c.t('record.referencesText') }, {
      head: [c.t('col.procedure'), c.t('col.case'), c.t('col.source'), c.t('col.compared'), c.t('col.tolerance'), c.t('col.result')],
      rows: c.record.procedures.flatMap((p) => p.cases.filter((k) => k.evidence).map((k) => [
        nameOf(p, c), k.id, k.evidence?.source ?? '', c.day(k.evidence?.retrieved_at ?? ''),
        k.tolerance ? toleranceText(k.tolerance, c.t) : '–', c.t(`result.${k.status}`)])),
    }],
  }),

  outsideLab: (c) => ({
    title: c.t('record.outsideTitle'),
    blocks: [{ text: c.t('record.outsideText') }, { list: OUTSIDE_LAB.map((p) => locValue(p.name, c.lang)) }],
  }),

  method: (c) => ({ title: c.t('record.methodTitle'), blocks: [{ text: c.t('record.methodText') }] }),
};

/** The order of the sections in the record. */
export const SECTIONS = [
  section.head, section.meaning, section.summary, section.deviations, section.notRun, section.noReference,
  section.procedures, section.references, section.outsideLab, section.method,
];

/**
 * All sections that have something to say.
 * @param {Context} context
 * @returns {Section[]}
 */
export function sectionsOf(context) {
  return SECTIONS.map((build) => build(context)).filter((s) => s !== null);
}
