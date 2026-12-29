/**
 * D.Mike — every caption in the chart editor's side panel leads to its
 * context help (ADR design/help-anchor-on-every-label).
 *
 * The panel is built in JavaScript, so the static anchor coverage of
 * `test:build` (templates only) cannot see it. This guard opens the editor of
 * every chart type with an editor of its own, with every optional row shown
 * (reference lines and areas, filled areas, manual binning, donut centre),
 * and checks that each `<label>` with text carries a `data-help-key` from the
 * editor's help list (`editor-help.js`), that the key resolves in German and
 * English, and that every key of the list is used by some caption.
 *
 * The same rules hold for the style popups the swatches of the panel open
 * (series symbol, size and border, histogram pattern, scatter connecting line,
 * frame, reference line style, font sizes): each swatch is clicked, and the
 * captions of the popup — `<label>`s of its editor rows and the labels of its
 * extra slider and select — are checked, hidden tabs included. The R/G/B/A
 * channel letters and section titles are not captions.
 */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { editorHelpKeys } from '../../../js/core/chart/editor-help.js';
import de from '../../../i18n/de.json' with { type: 'json' };
import en from '../../../i18n/en.json' with { type: 'json' };

const vals = [9.8, 10.1, 10.0, 9.9, 10.3, 10.2, 9.7, 10.0, 10.1, 9.9];
const refs = {
  refLines: [{ dir: 'h', value: 10, label: '', dash: 'dash', width: 1.5, color: 'rgba(192,57,43,1)' }],
  refAreas: [{ dir: 'y', min: 9.8, max: 10.2, label: '', color: 'rgba(44,95,138,0.12)' }],
};

function contourGrid() {
  const grid = [];
  for (let j = 0; j < 12; j++) {
    const row = [];
    for (let i = 0; i < 12; i++) row.push((i - 6) * (j - 6));
    grid.push(row);
  }
  return grid;
}

/** type -> { load, config } */
const FIXTURES = {
  bar: {
    load: () => import('../../../js/core/chart/types/bar.js'),
    config: { categories: ['A', 'B', 'C'], groups: [{ name: 'G', values: [1, 2, 3] }], ...refs },
  },
  scatter: {
    load: () => import('../../../js/core/chart/types/scatter.js'),
    config: {
      series: [{ name: 'S', x: [1, 2, 3], y: [3, 4, 6] }, { name: 'T', x: [1, 2, 3], y: [1, 5, 2] }],
      editFills: true,
      fills: [{ series: 'S', to: 'value', value: 4, zone: 'all', color: 'rgba(0,0,0,0.2)' },
        { series: 'S', to: 'value', value: 4, zone: 'split', color: 'rgba(0,0,0,0.2)', colorBelow: 'rgba(0,0,0,0.3)' }],
      editConnectLine: true,
      // Gradient fill shows every row of the plot area block (anchor area: with angle).
      plotFill: { mode: 'gradient', color: 'rgba(0,0,0,1)', anchor: 'area', angle: 90, stops: [{ pos: 0, color: 'rgba(0,0,0,1)' }, { pos: 1, color: 'rgba(0,0,0,0)' }] },
      ...refs,
    },
  },
  histogram: {
    load: () => import('../../../js/core/chart/types/histogram.js'),
    config: { data: vals, binMethod: 'manual', binCount: 5, showNormalCurve: true },
  },
  'histogram (series)': {
    load: () => import('../../../js/core/chart/types/histogram.js'),
    config: { series: [{ name: 'A', values: vals }, { name: 'B', values: vals.map(v => v + 0.5) }] },
  },
  'dot-plot': {
    load: () => import('../../../js/core/chart/types/dot-plot.js'),
    config: { groups: [{ name: 'A', values: vals }] },
  },
  boxplot: {
    load: () => import('../../../js/core/chart/types/boxplot.js'),
    config: { groups: [{ name: 'A', values: vals }] },
  },
  'individual-value-plot': {
    load: () => import('../../../js/core/chart/types/individual-value-plot.js'),
    config: { groups: [{ name: 'A', values: vals, meanCI: [1, 2] }, { name: 'B', values: vals.map(v => v + 1) }] },
  },
  pareto: {
    load: () => import('../../../js/core/chart/types/pareto.js'),
    config: { items: [{ name: 'A', value: 5 }, { name: 'B', value: 3 }, { name: 'C', value: 1 }] },
  },
  pie: {
    load: () => import('../../../js/core/chart/types/pie.js'),
    config: { slices: [{ label: 'A', value: 2 }, { label: 'B', value: 3 }], innerRadius: 0.5 },
  },
  mosaic: {
    load: () => import('../../../js/core/chart/types/mosaic.js'),
    config: { categories: ['a', 'b'], groups: [{ name: 'X', values: [3, 1] }, { name: 'Y', values: [6, 1] }] },
  },
  heatmap: {
    load: () => import('../../../js/core/chart/types/heatmap.js'),
    config: { xCategories: ['a', 'b'], yCategories: ['x', 'y'], cells: [[1, 2], [3, 4]] },
  },
  contour: {
    load: () => import('../../../js/core/chart/types/contour.js'),
    config: { grid: contourGrid(), xRange: [-3, 3], yRange: [-3, 3], showDataPoints: true, points: [{ x: 0, y: 0, z: 0 }] },
  },
};

function mount(Ctor, config) {
  const host = document.createElement('div');
  host.style.width = '800px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new Ctor(host, JSON.parse(JSON.stringify(config)), { language: 'de' });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  return { host, chart };
}

/** Value at a dotted path, or undefined. */
function lookup(tree, key) {
  return key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), tree);
}

/**
 * Captions of the open editor: text and help key (on the label or inside it).
 * @param {HTMLElement} inner
 * @returns {{ text: string, key: string|null }[]}
 */
function captions(inner, selector = 'label') {
  return [...inner.querySelectorAll(selector)]
    .filter((lbl) => lbl.textContent.trim() !== '')
    .map((lbl) => {
      const anchor = lbl.matches('[data-help-key]') ? lbl : lbl.querySelector('[data-help-key]');
      return { text: lbl.textContent.trim(), key: anchor?.getAttribute('data-help-key') || null };
    });
}

const used = new Set();
const listed = new Set(editorHelpKeys());

/** Captions of a style popup: editor rows and the extra slider and select. */
const POPUP_CAPTIONS = 'label, .dmike-chart-ed-cp-extra-label';
/** Swatches of the panel that open a colour or style popup. */
const POPUP_OPENERS = '.dmike-chart-ed-color-swatch, .dmike-chart-ed-text-swatch';

/**
 * Check captions against the four rules; records used keys.
 * @param {{ text: string, key: string|null }[]} caps
 * @param {string} where - prefix of each problem line
 * @returns {string[]} problems
 */
function captionProblems(caps, where = '') {
  const problems = [];
  for (const { text, key } of caps) {
    if (!key) { problems.push(`${where}no anchor: ${text}`); continue; }
    used.add(key);
    if (!listed.has(key)) problems.push(`${where}not in editor-help.js: ${key}`);
    for (const [lang, tree] of [['de', de], ['en', en]]) {
      const help = lookup(tree, key);
      if (typeof help !== 'string' || help.trim() === '') problems.push(`${where}${lang}: ${key} missing`);
    }
  }
  return problems;
}

/**
 * Open the popup of every swatch in the editor, one after the other, and
 * collect its captions.
 * @param {object} chart
 * @returns {{ opened: number, caps: { text: string, key: string|null, where: string }[] }}
 */
function popupCaptions(chart) {
  const out = [];
  let opened = 0;
  const count = chart._editorInner.querySelectorAll(POPUP_OPENERS).length;
  for (let i = 0; i < count; i++) {
    // Re-query: closing a popup may rebuild the editor.
    const opener = chart._editorInner.querySelectorAll(POPUP_OPENERS)[i];
    if (!opener) continue;
    opener.click();
    const popup = document.querySelector('.dmike-chart-ed-cp-popup');
    if (!popup) continue;
    opened++;
    const where = `popup of ${opener.dataset.key || opener.getAttribute('aria-label') || opener.className} #${i}: `;
    for (const cap of captions(popup, POPUP_CAPTIONS)) out.push({ ...cap, where });
    document.querySelector('.dmike-chart-ed-cp-overlay')?.click();
  }
  return { opened, caps: out };
}

suite('Chart editor — every caption of the side panel has context help', () => {
  for (const [type, fx] of Object.entries(FIXTURES)) {
    test(`${type}: every caption is anchored on a listed key that resolves in de and en`, async () => {
      const Ctor = (await fx.load()).default;
      const { host, chart } = mount(Ctor, fx.config);
      try {
        const caps = captions(chart._editorInner);
        assertTrue(caps.length > 0, `${type}: no captions found`);
        const problems = captionProblems(caps);
        assertDeepEqual(problems, [], `${type}:\n${problems.join('\n')}`);
      } finally {
        chart.destroy();
        host.remove();
      }
    });

    test(`${type}: every caption of its style popups is anchored on a listed key that resolves in de and en`, async () => {
      const Ctor = (await fx.load()).default;
      const { host, chart } = mount(Ctor, fx.config);
      try {
        const { opened, caps } = popupCaptions(chart);
        assertTrue(opened > 0, `${type}: no popup opened`);
        const problems = caps.flatMap(({ where, ...cap }) => captionProblems([cap], where));
        assertDeepEqual(problems, [], `${type}:\n${problems.join('\n')}`);
      } finally {
        document.querySelector('.dmike-chart-ed-cp-overlay')?.click();
        chart.destroy();
        host.remove();
      }
    });
  }

  test('every key of the editor help list is used by a caption', () => {
    const unused = [...listed].filter((k) => !used.has(k)).sort();
    assertDeepEqual(unused, [], `unused editor help keys: ${unused.join(', ')}`);
  });
});
