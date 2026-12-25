/**
 * Algorithm Lab — self-test: Alpine component of the view.
 *
 * Nested in the Lab, which stays mounted: a run goes on while the user reads
 * other entries, and the result stays until the page is reloaded.
 */
import { downloadFile } from '../../core/export-utils.js';
import { notify as coreNotify } from '../../core/notify.js';
import { localeOf } from '../../core/locale.js';
import { todayISO } from '../../core/local-date.js';
import { algoPlainName } from '../lab-text.js';
import { readAppBuild, readPlatform } from './environment.js';
import { OUTSIDE_LAB } from './outside-lab.js';
import { recordHtml } from './record-html.js';
import { toleranceText } from './record-sections.js';
import { RESULTS, figuresOf, runSelfTest, totalsOf } from './runner.js';

/** @type {Record<import('./runner.js').ProcedureResult, { icon: string, tone: string }>} */
const LOOK = {
  failed: { icon: 'status.error', tone: 'fail' },
  notRun: { icon: 'status.warning', tone: 'warn' },
  noReference: { icon: 'status.info', tone: 'info' },
  passed: { icon: 'status.ok', tone: 'pass' },
};

/**
 * @param {object} deps
 * @param {import('../lab-registry.js').LabRegistry} deps.registry
 * @param {any} deps.i18n
 * @param {any} deps.eventBus
 * @param {typeof runSelfTest} [deps.run]
 * @param {(html: string, fileName: string) => void} [deps.save]
 * @param {(message: string, type?: any) => unknown} [deps.notify]
 * @returns {object} Alpine component data
 */
export function createSelfTestComponent({
  registry, i18n, eventBus, run = runSelfTest, notify = coreNotify,
  save = (html, fileName) => downloadFile(html, fileName, 'text/html'),
}) {
  /** Kept out of Alpine's reach: a proxy around 1100 cases helps nobody. @type {import('./runner.js').SelfTestRecord|null} */
  let record = null;
  /** @type {AbortController|null} */
  let abort = null;
  const text = (/** @type {string} */ key, /** @type {object} */ params) => i18n.t(`lab.selfTest.${key}`, params);

  return {
    lang: i18n.getLanguage(),
    running: false,
    broken: false,
    done: 0,
    total: 0,
    current: /** @type {any} */ (null),
    runs: 0,          // counts finished runs, so that bindings notice a new record
    onLang: () => {},

    init() {
      this.onLang = () => { this.lang = i18n.getLanguage(); };
      eventBus.on('language:changed', this.onLang);
    },
    destroy() {
      eventBus.off('language:changed', this.onLang);
      abort?.abort();
    },

    /** @param {string} key @param {object} [params] */
    s(key, params) { return this.lang, text(key, params); },

    async start() {
      if (this.running) return;
      const mine = new AbortController();
      abort = mine;
      record = null;
      Object.assign(this, { running: true, broken: false, done: 0, total: 0, current: null });
      try {
        record = await run(registry, {
          signal: mine.signal,
          onProgress: ({ done, total, current }) => Object.assign(this, { done, total, current }),
        });
      } catch (err) {
        console.error('[self-test] run failed', err);
        this.broken = true;
      }
      this.running = false;
      this.runs += 1;
    },
    cancel() { abort?.abort(); },

    get hasRecord() { return this.runs > 0 && !this.running && record !== null; },
    get startLabel() { return this.s(this.runs > 0 ? 'again' : 'start'); },
    get percent() { return this.total ? Math.round((100 * this.done) / this.total) : 0; },
    get progressText() { return this.s('progress', { done: this.done, total: this.total }); },
    get currentName() { return this.current ? algoPlainName({ name: this.current }, this.lang) : ''; },

    /** @param {Date} date */
    dateTime(date) {
      return date.toLocaleString(localeOf(this.lang), {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
      });
    },
    get finishedText() { return this.hasRecord && record ? this.s('finished', { when: this.dateTime(record.finishedAt) }) : ''; },
    get wasCancelled() { return this.hasRecord && record !== null && record.cancelled; },
    get cards() {
      if (!this.hasRecord || !record) return [];
      const { procedures } = totalsOf(record);
      return ['passed', 'failed', 'noReference', 'notRun'].map((r) => ({
        id: r, value: procedures[r], label: this.s(`result.${r}`), tone: procedures[r] > 0 ? LOOK[r].tone : 'none',
      }));
    },
    get caseLine() {
      if (!this.hasRecord || !record) return '';
      const { reference, other } = totalsOf(record);
      return this.s('caseLine', { reference: reference.passed, referenceTotal: reference.total, other: other.passed, otherTotal: other.total });
    },
    get outsideLine() { return this.s('outsideLine', { n: OUTSIDE_LAB.length }); },
    /** One row per procedure, those that need attention first. */
    get rows() {
      if (!this.hasRecord || !record) return [];
      return record.procedures.map((p) => {
        const f = figuresOf(p);
        const of = (/** @type {{ passed: number, total: number }} */ n) => this.s('ofTotal', { n: n.passed, total: n.total });
        return {
          id: p.id, name: algoPlainName(p, this.lang), result: f.result, resultText: this.s(`result.${f.result}`),
          icon: LOOK[f.result].icon, tone: LOOK[f.result].tone,
          reference: of(f.reference), other: of(f.other), failed: f.all.failed,
          sources: f.kinds.map((k) => this.s(`kind.${k}`)).join(', ') || '–',
          tolerance: f.tolerances.map((x) => toleranceText(x, (k, v) => this.s(k, v))).join('; ') || '–',
        };
      }).sort((a, b) => RESULTS.indexOf(a.result) - RESULTS.indexOf(b.result));
    },

    async saveRecord() {
      const saved = record;
      if (!saved) return;
      const lang = this.lang;
      const [build, platform] = await Promise.all([readAppBuild(), readPlatform()]);
      const html = recordHtml({
        record: saved, build, platform, lang, t: text,
        caseText: (key) => i18n.t(`lab.validation.${key}`),
        dateTime: (date) => this.dateTime(date),
        day: (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(localeOf(lang), { year: 'numeric', month: '2-digit', day: '2-digit' }),
      });
      save(html, `${text('fileName')}-${build.version}-${todayISO(saved.finishedAt)}.html`);
      notify(text('saved'), 'success');
    },
  };
}
