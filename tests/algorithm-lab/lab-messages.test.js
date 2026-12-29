/**
 * Algorithm Lab — messages of the Validation and Try-It tabs.
 *
 * Every failure is shown in the app language and follows a language switch; the
 * raw text of an engine, parser or import never reaches the interface. Matching
 * against a fixture's `expected_error` keeps using the raw error.
 *
 * Runs in node only: the components import Prism, which the unbundled browser
 * runner cannot resolve.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import { createLabComponent } from '../../js/algorithm-lab/lab-component.js';
import { createTryItComponent } from '../../js/algorithm-lab/lab-tryit-component.js';

const LANGS = ['de', 'en'];
const TOL = { default: { absolute: 1e-9, relative: 1e-9 }, overrides: {} };

/** An algorithm around a real function that throws `Invalid number: "x"` for text. */
const ALGO = {
  id: 'probe',
  source: {
    file_path: 'js/algorithm-lab/lab-exec.js',
    function_name: 'parseNumberArray',
    signature: { parameters: [{ name: 'raw' }] },
  },
  try_it: {
    input_schema: {
      fields: [{ name: 'raw', label: { de: 'Werte', en: 'Values' }, required: true, parse_as: 'text' }],
    },
  },
};
const BROKEN = { ...ALGO, id: 'broken', source: { ...ALGO.source, function_name: 'missingExport' } };
const withField = (field) => ({
  ...ALGO, try_it: { input_schema: { fields: [{ ...ALGO.try_it.input_schema.fields[0], ...field }] } },
});

const CASES = [
  { id: 'ok', tier: 'standard', inputs: { raw: '1, 2' }, expected: { 0: 1, 1: 2 } },
  { id: 'differs', tier: 'standard', inputs: { raw: '1, 2' }, expected: { 0: 5 } },
  { id: 'throws', tier: 'edge', inputs: { raw: 'x' }, expected: { 0: 1 } },
  { id: 'expected', tier: 'edge', inputs: { raw: 'x' }, expected_error: { type: 'Error', message_contains: 'Invalid number' } },
  { id: 'other', tier: 'edge', inputs: { raw: 'x' }, expected_error: { type: 'RangeError', message_contains: 'n' } },
  { id: 'missed', tier: 'edge', inputs: { raw: '1' }, expected_error: { type: 'RangeError', message_contains: 'n' } },
];

/** @returns {Promise<{ i18n: any, eventBus: any, setLang: (lang: string) => void, text: (key: string, params?: object) => string }>} */
async function setup() {
  const texts = {};
  for (const lang of LANGS) {
    texts[lang] = await (await fetch(new URL(`../../i18n/${lang}.json`, import.meta.url), { cache: 'no-cache' })).json();
  }
  let current = 'de';
  const handlers = [];
  const i18n = {
    getLanguage: () => current,
    t: (key, params = {}) => {
      const raw = key.split('.').reduce((o, k) => o?.[k], texts[current]);
      return typeof raw === 'string' ? raw.replace(/\{(\w+)\}/g, (_, n) => params[n] ?? `{${n}}`) : key;
    },
  };
  return {
    i18n,
    eventBus: { on: (_, fn) => handlers.push(fn), off: () => {} },
    setLang: (lang) => { current = lang; handlers.forEach((fn) => fn()); },
    text: i18n.t,
  };
}

/** Runs `fn` with the console muted. @returns {Promise<unknown[][]>} the logged calls */
async function logged(fn) {
  const { warn, error } = console;
  const calls = [];
  console.warn = console.error = (...args) => { calls.push(args); };
  try { await fn(); } finally { Object.assign(console, { warn, error }); }
  return calls;
}

async function tryIt(algo = ALGO) {
  const env = await setup();
  const fixtures = { test_cases: CASES, tolerances: TOL };
  const c = createTryItComponent({ registry: { getFixtures: async () => fixtures }, ...env });
  c.init();
  await c.boot(algo);
  return { c, ...env };
}

/** The shown error in both languages, without running again. */
function shown({ c, setLang }) {
  return LANGS.map((lang) => { setLang(lang); return c.errorText(); });
}

suite('Algorithm Lab: Try-It messages', () => {
  const inputErrors = [
    ['required field empty', withField({}), 'manual', {}, ['Werte ist erforderlich', 'Values is required']],
    ['invalid JSON', withField({ parse_as: 'json' }), 'manual', { manual: { raw: '{' } },
      ['Werte: Das ist kein gültiges JSON.', 'Values: This is not valid JSON.']],
    ['invalid number', withField({ parse_as: 'number_array' }), 'manual', { manual: { raw: '1, abc' } },
      ['Werte: „abc“ ist keine Zahl.', 'Values: “abc” is not a number.']],
    ['no fixture chosen', ALGO, 'fixture', {}, ['Bitte einen Testfall auswählen.', 'Please choose a fixture.']],
    ['fixture gone', ALGO, 'fixture', { fixtureId: 'nope' },
      ['Diesen Testfall gibt es nicht mehr.', 'This fixture no longer exists.']],
    ['CSV empty', ALGO, 'csv', {}, ['Bitte CSV-Daten einfügen.', 'Please paste CSV data.']],
    ['CSV without numbers', ALGO, 'csv', { csvText: 'a,b' },
      ['Die CSV-Daten enthalten keine Zahlen.', 'The CSV data contains no numbers.']],
  ];
  for (const [name, algo, mode, state, expected] of inputErrors) {
    test(`${name}: in the app language, follows a switch`, async () => {
      const env = await tryIt(algo);
      Object.assign(env.c, { mode }, state);
      await env.c.run();
      assertDeepEqual(shown(env), expected);
    });
  }

  test('engine error: sentence in the interface, cause in the console', async () => {
    const env = await tryIt();
    env.c.manual = { raw: 'x' };
    const calls = await logged(() => env.c.run());
    assertDeepEqual(shown(env), [
      'Die Berechnung ist mit diesen Eingaben nicht möglich.', 'The calculation is not possible with these inputs.',
    ]);
    assertTrue(calls.flat().some((a) => a?.message === 'Invalid number: "x"'), 'cause logged');
  });

  test('algorithm that does not load: sentence, cause in the console', async () => {
    const env = await tryIt(BROKEN);
    env.c.manual = { raw: '1' };
    const calls = await logged(() => env.c.run());
    assertDeepEqual(shown(env), ['Der Algorithmus ließ sich nicht laden.', 'The algorithm could not be loaded.']);
    assertTrue(calls.flat().some((a) => /missingExport/.test(a?.message)), 'cause logged');
  });

  test('badges: expected, unexpected and missing error', async () => {
    const env = await tryIt();
    env.c.mode = 'fixture';
    const run = async (fixtureId) => {
      env.c.fixtureId = fixtureId;
      await logged(() => env.c.run());
      return LANGS.map((lang) => { env.setLang(lang); return [env.c.errorBadgeText(), env.c.errorBadgeClass()]; });
    };
    const PASS = 'lab__tryit-badge--pass';
    const FAIL = 'lab__tryit-badge--fail';
    assertDeepEqual(await run('expected'), [['Erwartet', PASS], ['Expected', PASS]]);
    assertDeepEqual(await run('other'), [['Unerwartet', FAIL], ['Unexpected', FAIL]]);
    await run('missed');
    env.setLang('de');
    assertEqual(env.c.missedErrorText(), 'Erwartet war ein Fehler (RangeError), es kam aber ein Ergebnis.');
    env.setLang('en');
    assertEqual(env.c.missedErrorText(), 'An error (RangeError) was expected, but there was a result.');
  });
});

suite('Algorithm Lab: Validation messages', () => {
  async function validation(algo) {
    const env = await setup();
    const c = createLabComponent({
      registry: {
        loadIndex: async () => {}, getCategories: () => [], getAlgorithmsByCategory: async () => new Map(),
        getAlgorithm: async () => algo, getFixtures: async () => ({ test_cases: CASES, tolerances: TOL }),
      },
      ...env,
    });
    await c.init();
    await c.navigate(algo.id, 'validation');
    const calls = await logged(() => c.runAll());
    const details = (lang) => {
      env.setLang(lang);
      return Object.fromEntries(c.vTiers.flatMap((t) => t.rows).map((r) => [r.id, r.details]));
    };
    return { c, calls, details };
  }

  test('details in the app language; the match uses the raw error', async () => {
    const { c, calls, details } = await validation(ALGO);
    assertDeepEqual(c.vRows.map((r) => r.status), ['pass', 'fail', 'fail', 'pass', 'fail', 'fail']);
    assertDeepEqual(details('de'), {
      ok: 'Alle Werte stimmen überein.',
      differs: '0: 1 ≠ 5',
      throws: 'Die Berechnung brach mit einem Fehler ab.',
      expected: 'Der erwartete Fehler trat auf.',
      other: 'Es trat ein anderer Fehler auf als erwartet.',
      missed: 'Der erwartete Fehler blieb aus.',
    });
    assertDeepEqual(details('en'), {
      ok: 'All values match.',
      differs: '0: 1 ≠ 5',
      throws: 'The calculation stopped with an error.',
      expected: 'The expected error occurred.',
      other: 'A different error occurred than expected.',
      missed: 'The expected error did not occur.',
    });
    assertEqual(calls.length, 2, 'only the two unwanted errors reach the console');
  });

  test('algorithm that does not load: every row says so', async () => {
    const { calls, details } = await validation(BROKEN);
    assertDeepEqual([...new Set(Object.values(details('de')))], ['Der Algorithmus ließ sich nicht laden.']);
    assertDeepEqual([...new Set(Object.values(details('en')))], ['The algorithm could not be loaded.']);
    assertEqual(calls.length, 1);
  });
});
