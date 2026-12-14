/**
 * Course widget `anova-table` (regression ANOVA lesson): columns built up by
 * params, the dataset toggle all / 170–180 cm, progress values, the p display
 * rule of the regression module, t² = F, degenerate data, and the module
 * layout whose labels must equal the regression module's i18n.
 * Reference values as in anova-data.test.js.
 */
import { suite, test, assertDeepEqual, assertEqual, assertTrue } from '../../test-utils.js';
import { WIDGETS } from '../../../js/pages/training/widgets/index.js';
import { WIDGET_COMPONENTS } from '../../../js/pages/training/widgets/registry.js';
import { PRESETS } from '../../../js/pages/training/correlation-data.js';
import { fmtP } from '../../../js/modules/regression/viewmodel/present.js';
import de from '../../../i18n/de.json' with { type: 'json' };
import en from '../../../i18n/en.json' with { type: 'json' };
import moduleDe from '../../../js/modules/regression/resources/i18n/ui.de.json' with { type: 'json' };
import moduleEn from '../../../js/modules/regression/resources/i18n/ui.en.json' with { type: 'json' };

/** Resolve a dotted key in a nested dictionary, `{name}` placeholders filled. */
const lookup = (dict) => (key, vars) => {
  const raw = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), dict);
  if (typeof raw !== 'string') return key;
  return raw.replace(/\{(\w+)\}/g, (_, n) => (vars && n in vars ? String(vars[n]) : `{${n}}`));
};

const MODULE_KEYS = ['source', 'sourceRegression', 'sourceResiduals', 'sourceTotal', 'pValue', 'term', 'coefficient', 'stdErrorCoef', 'tValue', 'adjR2', 'predR2', 'stdError'];

suite('anova-table widget', () => {
  const mount = (params, lang) => {
    const i18n = lang
      ? { t: lookup(lang === 'de' ? de : en), getLanguage: () => lang }
      : { t: (k) => k };
    const sim = WIDGET_COMPONENTS['anova-table'].factory({ i18n });
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params);
    return { sim, events, last: () => events[events.length - 1].detail };
  };

  test('WIDGETS and WIDGET_COMPONENTS both list anova-table', () => {
    assertTrue(WIDGETS.includes('anova-table'));
    assertEqual(WIDGET_COMPONENTS['anova-table'].component, 'trainingAnovaTable');
  });

  test('columns appear in the given order', () => {
    const { sim } = mount({ columns: ['ss', 'df'] });
    assertDeepEqual(sim.headers().map((h) => h.key), ['source', 'ss', 'df']);
    assertDeepEqual(sim.sourceRows().map((r) => r.key), ['reg', 'err', 'total']);
    assertDeepEqual(sim.headers().map((h) => h.label), ['training.course.anova.col.source', 'training.course.anova.col.ss', 'training.course.anova.col.df']);
    const full = mount({ columns: ['ss', 'df', 'ms', 'f'] }).sim;
    assertEqual(full.cell('total', 'ms'), '');
    assertEqual(full.cell('err', 'f'), '');
    assertEqual(full.cell('err', 'df'), '15');
  });

  test('unknown columns are dropped', () => {
    const { sim } = mount({ columns: ['ss', 'bogus', 'df'] });
    assertDeepEqual(sim.headers().map((h) => h.key), ['source', 'ss', 'df']);
  });

  test('window toggle switches the numbers', () => {
    const { sim } = mount({ columns: ['ss', 'df', 'ms', 'f'], window: [170, 180] });
    assertEqual(sim.datasetAttr(), 'all');
    assertEqual(Number(sim.fAttr()).toFixed(2), '72.81');
    assertEqual(sim.dfErrAttr(), '15');
    sim.toggleDataset();
    assertEqual(sim.datasetAttr(), 'window');
    assertEqual(Number(sim.fAttr()).toFixed(3), '5.625');
    assertEqual(sim.dfErrAttr(), '4');
    sim.toggleDataset();
    assertEqual(sim.dfErrAttr(), '15');
  });

  test('without a window param there is no toggle', () => {
    const { sim } = mount({ columns: ['ss'] });
    assertTrue(!sim.hasWindow());
    sim.toggleDataset();
    assertEqual(sim.datasetAttr(), 'all');
  });

  test('records dataset on mount and on toggle', () => {
    const { sim, last } = mount({ columns: ['ss', 'df'], window: [170, 180] });
    assertDeepEqual(last().values, { dataset: { all: 1 } });
    sim.toggleDataset();
    assertDeepEqual(last().values, { dataset: { all: 1, window: 1 } });
    assertEqual(last().count, 0);
  });

  test('p uses the module rule', () => {
    const { sim } = mount({ columns: ['ss', 'df', 'ms', 'f', 'p'], window: [170, 180] }, 'de');
    assertEqual(sim.cell('reg', 'p'), fmtP(3.8563607642879837e-07, 'de'));
    assertEqual(sim.cell('reg', 'p'), '< 0,0001');
    sim.toggleDataset();
    assertEqual(sim.cell('reg', 'p'), fmtP(0.07667814018767882, 'de'));
    assertEqual(sim.cell('reg', 'p'), '0,0767');
  });

  test('F is shown with two decimals', () => {
    const { sim } = mount({ columns: ['f'] }, 'de');
    assertEqual(sim.cell('reg', 'f'), '72,81');
  });

  test('summary rows in the given order', () => {
    const { sim } = mount({ summary: ['s', 'r2', 'r2adj', 'r2pred'], window: [170, 180] }, 'de');
    assertDeepEqual(sim.summaryRows().map((r) => r.key), ['s', 'r2', 'r2adj', 'r2pred']);
    assertEqual(Number(sim.r2adjAttr()).toFixed(4), '0.8178');
    sim.toggleDataset();
    assertEqual(Number(sim.r2adjAttr()).toFixed(4), '0.4805');
  });

  test('sRow adds S below the table', () => {
    const { sim } = mount({ columns: ['ss', 'df', 'ms'], sRow: true });
    assertDeepEqual(sim.summaryRows().map((r) => r.key), ['s']);
  });

  test('coefficients rows and t of the slope', () => {
    const { sim } = mount({ coefficients: true });
    assertDeepEqual(sim.coefRows().map((r) => r.key), ['intercept', 'slope']);
    assertDeepEqual(sim.coefColumns().map((c) => c.key), ['term', 'coef', 'se', 't', 'p']);
    assertEqual(Number(sim.tSlopeAttr()).toFixed(3), '8.533');
  });

  test('tSquared shows the same number for t² and F in the window', () => {
    const { sim } = mount({ coefficients: true, tSquared: true, window: [170, 180] }, 'de');
    sim.toggleDataset();
    const nums = sim.tSquaredText().match(/\d+,\d+/g);
    assertEqual(nums[1], nums[2], `t² and F must read the same: ${sim.tSquaredText()}`);
  });

  test('tSquared shows t² next to F', () => {
    const { sim } = mount({ coefficients: true, tSquared: true }, 'de');
    const text = sim.tSquaredText();
    assertTrue(text.includes('72,81'), text);
    assertEqual(text.split('72,81').length - 1, 2, text);
  });

  test('infinite F renders as dash', () => {
    const line = PRESETS['line-steep'];
    const { sim } = mount({ columns: ['ss', 'df', 'ms', 'f', 'p'], coefficients: true, data: { x: line.x, y: line.y } });
    assertEqual(sim.cell('reg', 'f'), '–');
    assertEqual(sim.cell('reg', 'p'), '–');
    assertEqual(sim.coefCell('slope', 't'), '–');
    assertEqual(sim.coefCell('slope', 'p'), '–');
    assertEqual(sim.fAttr(), '');
  });

  test('highlighted column carries the text cue', () => {
    const { sim } = mount({ columns: ['ss', 'df'], highlight: 'df' }, 'de');
    assertTrue(sim.isHighlight('df'));
    assertTrue(!sim.isHighlight('ss'));
    assertEqual(sim.newCue(), de.training.course.anova.newCue);
  });

  test('module layout labels equal the regression module\'s i18n', () => {
    for (const [lang, dict, moduleDict] of [['de', de, moduleDe], ['en', en, moduleEn]]) {
      for (const key of MODULE_KEYS) {
        assertEqual(dict.training.course.anova.module[key], moduleDict[key], `${lang}: ${key}`);
      }
      const { sim } = mount({ layout: 'module', columns: ['ss', 'df', 'ms', 'f', 'p'], summary: ['s', 'r2', 'r2adj', 'r2pred'], coefficients: true }, lang);
      assertEqual(sim.layoutAttr(), 'module');
      const headers = sim.headers().map((h) => h.label);
      assertEqual(headers[0], moduleDict.source, `${lang}: source header`);
      assertEqual(headers[headers.length - 1], moduleDict.pValue, `${lang}: p header`);
      assertDeepEqual(sim.sourceRows().map((r) => r.label), [moduleDict.sourceRegression, moduleDict.sourceResiduals, moduleDict.sourceTotal]);
      assertDeepEqual(sim.coefColumns().map((c) => c.label), [moduleDict.term, moduleDict.coefficient, moduleDict.stdErrorCoef, moduleDict.tValue, moduleDict.pValue]);
      assertEqual(sim.coefRows()[0].label, 'Intercept');
      const summary = Object.fromEntries(sim.summaryRows().map((r) => [r.key, r.label]));
      assertEqual(summary.s, moduleDict.stdError);
      assertEqual(summary.r2adj, moduleDict.adjR2);
      assertEqual(summary.r2pred, moduleDict.predR2);
      const legend = sim.legend();
      assertTrue(legend.length >= 4, `${lang}: legend`);
      assertTrue(legend.some((l) => l.module === moduleDict.sourceResiduals), `${lang}: legend maps residuals`);
      assertTrue(legend.every((l) => l.lesson && l.module), `${lang}: legend pairs`);
    }
  });

  test('lesson layout has no legend', () => {
    const { sim } = mount({ columns: ['ss'] }, 'de');
    assertEqual(sim.layoutAttr(), 'lesson');
    assertEqual(sim.legend().length, 0);
  });

  test('help key on every header', () => {
    const { sim } = mount({ columns: ['ss', 'df', 'ms', 'f', 'p'], summary: ['s', 'r2', 'r2adj', 'r2pred'], coefficients: true });
    const legendRows = mount({ layout: 'module', columns: ['ss'] }).sim.legend();
    for (const h of [...sim.headers(), ...sim.coefColumns(), ...sim.summaryRows(), ...sim.sourceRows(), ...sim.coefRows(), ...legendRows]) {
      assertTrue(h.helpKey && h.helpKey.startsWith('training.course.anova.help.'), `${h.key}: ${h.helpKey}`);
    }
  });

  test('template carries the anova-table contract', async () => {
    const html = await (await fetch(new URL('../../../js/pages/training/training.html', import.meta.url))).text();
    const start = html.indexOf("isWidget(b, 'anova-table')");
    assertTrue(start > 0, 'template present');
    const block = html.slice(start, html.indexOf('</template>', html.indexOf('training-anova', start) + 1));
    for (const needle of ['x-data="trainingAnovaTable"', ':data-dataset=', ':data-f=', ':data-p=', ':data-df-err=', ':data-r2adj=', ':data-t-slope=', ':data-layout=', 'scope="col"', 'training-anova__dataset']) {
      assertTrue(block.includes(needle), needle);
    }
  });
});
