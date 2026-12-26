/**
 * D.Mike — self-test: the record and the view, in German and English.
 * The words are part of the contract: the record reports a comparison and
 * claims neither validation nor certification nor conformity.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { readAppBuild, readPlatform } from '../../../js/algorithm-lab/self-test/environment.js';
import { recordHtml } from '../../../js/algorithm-lab/self-test/record-html.js';
import { sectionsOf, toleranceText } from '../../../js/algorithm-lab/self-test/record-sections.js';
import { createSelfTestComponent } from '../../../js/algorithm-lab/self-test/self-test-component.js';

const LANGS = ['de', 'en'];
const EVIDENCE = { kind: 'r', source: 'R <qcc> 2.7', retrieved_at: '2026-12-24' };
const TOL = { relative: 1e-10, absolute: 1e-12 };
const one = (over = {}) => ({ id: 'case_1', status: 'passed', key: 'allMatch', details: '', evidence: null, tolerance: TOL, ...over });
const procedure = (id, cases, over = {}) => ({ id, name: { de: `${id} de`, en: `${id} en` }, category: 'c', version: '1', loadFailed: false, cases, ...over });
const RECORD = {
  startedAt: new Date(2026, 11, 25, 10, 0, 0), finishedAt: new Date(2026, 11, 25, 10, 0, 3), cancelled: false,
  procedures: [
    procedure('proven', [one({ evidence: EVIDENCE }), one({ id: 'case_2' })]),
    procedure('cpk', [one()]),
    procedure('wrong', [one({ id: 'off', status: 'failed', key: null, details: 'cp: 1.7 ≠ 1.6', evidence: EVIDENCE })]),
    procedure('unloaded', [one({ status: 'notRun', key: null, evidence: EVIDENCE })], { loadFailed: true }),
  ],
};
const GOOD = { ...RECORD, procedures: RECORD.procedures.slice(0, 1) };

/** @returns {Promise<Record<string, any>>} */
async function loadTexts() {
  const out = {};
  for (const lang of LANGS) out[lang] = await (await fetch(new URL(`../../../i18n/${lang}.json`, import.meta.url), { cache: 'no-cache' })).json();
  return out;
}
const missing = [];
const translate = (texts, lang) => (key, params = {}) => {
  const value = key.split('.').reduce((o, k) => o?.[k], texts[lang]);
  if (typeof value !== 'string') { missing.push(`${lang} ${key}`); return key; }
  return value.replace(/\{(\w+)\}/g, (_, k) => String(params[k]));
};
const contextOf = (texts, lang, over = {}) => ({
  record: RECORD, build: { version: '2.15.0', released: true }, platform: { browser: 'Firefox 128.0', system: 'Linux', userAgent: 'UA <x>' }, lang,
  t: (key, params) => translate(texts, lang)(`lab.selfTest.${key}`, params), caseText: (key) => translate(texts, lang)(`lab.validation.${key}`),
  dateTime: (d) => d.toISOString(), day: (iso) => iso, ...over,
});

suite('self-test record: content', () => {
  test('every text exists in both languages', async () => {
    const texts = await loadTexts();
    missing.length = 0;
    for (const lang of LANGS) {
      recordHtml(contextOf(texts, lang));
      recordHtml(contextOf(texts, lang, { record: { ...RECORD, cancelled: true }, build: { version: '1', released: false }, platform: { browser: null, system: null, userAgent: '' } }));
    }
    assertDeepEqual(missing, []);
  });

  test('version, date, browser, system and what the record does not show are in it', async () => {
    const html = recordHtml(contextOf(await loadTexts(), 'de'));
    for (const part of ['2.15.0', RECORD.finishedAt.toISOString(), 'Firefox 128.0', 'Linux', 'Der Selbsttest belegt nicht', 'Split-Plot-Auswertung']) {
      assertTrue(html.includes(part), part);
    }
  });

  test('a build that is no release says so; an unreadable release file claims nothing', async () => {
    const texts = await loadTexts();
    const versionLine = (released) => sectionsOf(contextOf(texts, 'en', { build: { version: '2.15.0', released } }))[0].blocks[0].facts[0][1];
    assertTrue(versionLine(false).includes('not a release'));
    assertEqual(versionLine(null), '2.15.0');
  });

  test('neither a procedure without reference nor one that did not run counts as passed', async () => {
    const texts = await loadTexts();
    const rows = sectionsOf(contextOf(texts, 'en')).find((s) => s.title === 'Summary').blocks[0].rows;
    assertDeepEqual(rows.map((r) => r[1]), ['1', '1', '1', '1', '4']);
  });

  test('deviations, missing runs and missing references are named with their reason', async () => {
    const texts = await loadTexts();
    const by = (title) => sectionsOf(contextOf(texts, 'en')).find((s) => s.title === title).blocks.at(-1).rows;
    assertDeepEqual(by('Deviations'), [['wrong en', 'off', 'rel.\u00a01e\u201110 / abs.\u00a01e\u201112', 'cp: 1.7 ≠ 1.6']]);
    assertDeepEqual(by('Checks that did not run'), [['unloaded en', '1 of 1', 'The procedure could not be loaded.']]);
    assertTrue(by('Procedures without an independent expected value')[0][1].includes('listed under Cp'));
  });

  test('sections without content are left out', async () => {
    const titles = sectionsOf(contextOf(await loadTexts(), 'en', { record: GOOD })).map((s) => s.title);
    for (const title of ['Deviations', 'Checks that did not run', 'Procedures without an independent expected value']) assertEqual(titles.includes(title), false, title);
  });

  test('texts are escaped', async () => {
    const html = recordHtml(contextOf(await loadTexts(), 'de'));
    assertTrue(html.includes('R &lt;qcc&gt; 2.7') && html.includes('UA &lt;x&gt;'));
    assertEqual(/<qcc>|<x>/.test(html), false);
  });

  test('no word claims validation, certification or conformity', async () => {
    const texts = await loadTexts();
    for (const lang of LANGS) {
      const words = JSON.stringify(texts[lang].lab.selfTest) + recordHtml(contextOf(texts, lang));
      assertEqual(/validier|validat|zertifi|certif|konform|complian|conform|ISO \d|garant|guarant/i.exec(words), null, lang);
    }
  });

  test('a tolerance of zero reads as equality', () => {
    const t = (key, p) => (p ? `${key}=${p.value}` : key);
    assertEqual(toleranceText({ relative: 0, absolute: 0 }, t), 'toleranceExact');
    assertEqual(toleranceText({ relative: 0, absolute: 0.05 }, t), 'toleranceAbsolute=5e\u20112');
  });

  test('a line never breaks inside a tolerance, only between two of them', () => {
    const t = (key, p) => (p ? `${key === 'toleranceRelative' ? 'rel.' : 'abs.'} ${p.value}` : key);
    assertEqual(toleranceText({ relative: 1e-10, absolute: 1e-8 }, t), 'rel.\u00a01e\u201110 / abs.\u00a01e\u20118');
  });
});

suite('self-test record: browser and version', () => {
  const nav = (userAgent, platformVersion) => ({ userAgent, ...(platformVersion && { userAgentData: { getHighEntropyValues: async () => ({ platformVersion }) } }) });
  const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

  test('browsers are told apart although they name each other', async () => {
    const names = await Promise.all([WIN, `${WIN} Edg/143.0.3650.66`, 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', 'x']
      .map(async (ua) => (await readPlatform(nav(ua))).browser));
    assertDeepEqual(names, ['Chrome 143.0.0.0', 'Edge 143.0.3650.66', 'Firefox 128.0', 'Safari 18.1', null]);
  });

  test('Windows 10 and 11 only where the browser tells', async () => {
    const system = async (...a) => (await readPlatform(nav(...a))).system;
    assertDeepEqual([await system(WIN, '15.0.0'), await system(WIN, '10.0.0'), await system(WIN)], ['Windows 11', 'Windows 10', 'Windows 10 / 11']);
    assertEqual(await system('x'), null);
  });

  test('a release file without a version is a development build', async () => {
    assertDeepEqual(await readAppBuild(async () => ({ version: '9.1.0' })), { version: '9.1.0', released: true });
    assertEqual((await readAppBuild(async () => ({ channel: 'dev' }))).released, false);
    assertEqual((await readAppBuild(async () => { throw new Error('offline'); })).released, null);
  });
});

suite('self-test view', () => {
  async function setup(run) {
    const texts = await loadTexts();
    let lang = 'de';
    const listeners = new Set();
    const saved = [];
    const toasts = [];
    const component = createSelfTestComponent({
      registry: /** @type {any} */ ({}), run,
      i18n: { getLanguage: () => lang, t: (key, params) => translate(texts, lang)(key, params) },
      eventBus: { on: (_, fn) => listeners.add(fn), off: (_, fn) => listeners.delete(fn) },
      save: (html, fileName) => saved.push({ html, fileName }), notify: (m) => toasts.push(m),
    });
    component.init();
    return { component, saved, toasts, setLang: (l) => { lang = l; listeners.forEach((fn) => fn()); } };
  }

  test('rows that need attention come first and follow the language', async () => {
    const { component, setLang } = await setup(async () => RECORD);
    assertDeepEqual([component.hasRecord, component.rows], [false, []]);
    await component.start();
    assertDeepEqual(component.rows.map((r) => r.id), ['wrong', 'unloaded', 'cpk', 'proven']);
    assertEqual(component.rows[2].resultText, 'Ohne unabhängige Referenz');
    setLang('en');
    assertEqual(component.rows[2].resultText, 'No independent reference');
    assertDeepEqual(component.cards.map((c) => c.value), [1, 1, 1, 1]);
  });

  test('cancel reaches the run, a second start waits for it', async () => {
    let signal; let finish; let started = 0;
    const { component } = await setup((_, opts) => { started += 1; signal = opts.signal; return new Promise((resolve) => { finish = resolve; }); });
    const run = component.start();
    await component.start();
    assertEqual(started, 1);
    component.cancel();
    assertEqual(signal.aborted, true);
    finish({ ...RECORD, cancelled: true });
    await run;
    assertDeepEqual([component.running, component.wasCancelled], [false, true]);
  });

  test('a run that breaks off shows an error and offers no record', async () => {
    const { component } = await setup(async () => { throw new Error('x'); });
    await component.start();
    assertDeepEqual([component.broken, component.hasRecord, component.running], [true, false, false]);
  });

  test('the record is saved under version and date', async () => {
    const { component, saved, toasts } = await setup(async () => RECORD);
    await component.start();
    await component.saveRecord();
    assertTrue(/^dmike-selbsttest-\d+\.\d+\.\d+-2026-12-25\.html$/.test(saved[0].fileName), saved[0].fileName);
    assertTrue(saved[0].html.startsWith('<!DOCTYPE html>') && saved[0].html.includes('24.12.2026'));
    assertEqual(toasts.length, 1);
  });
});
