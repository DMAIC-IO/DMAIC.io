/**
 * D.Mike — captions of the colour picker popup lead to context help. The
 * callers outside the chart editor (Settings, project-charter, voc-ctx-tree)
 * open the plain picker; it has no caption of its own. An extra slider or
 * select carries an anchor only with a caption object `{ text, help }`.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { openColorPicker } from '../../js/core/color-picker.js';
import { unanchoredCaptions, POPUP_CAPTIONS } from '../helpers/popup-captions.js';

/** Open a picker on a throwaway swatch. */
function open(opts) {
  const swatch = document.createElement('button');
  document.body.appendChild(swatch);
  const picker = openColorPicker({ target: swatch }, 'rgba(10,20,30,1)', () => {}, opts);
  return { popup: picker.popup, done: () => { picker.close(); swatch.remove(); } };
}

const slider = (label) => ({ label, value: 2, min: 0, max: 6, onInput: () => {} });
const select = (label) => ({ label, options: [{ value: 'a', label: 'A' }], value: 'a', onChange: () => {} });

suite('colour picker — captions and context help', () => {
  test('the plain picker of Settings, project-charter and voc-ctx-tree has no caption to anchor', () => {
    for (const opts of [undefined, { onCommit: () => {} }]) {
      const p = open(opts);
      try {
        assertEqual(p.popup.querySelectorAll(POPUP_CAPTIONS).length, 0, 'plain picker shows a caption');
      } finally { p.done(); }
    }
  });

  test('an extra slider or select with a plain string has no anchor', () => {
    const p = open({ slider: slider('Breite'), select: select('Linienart') });
    try {
      assertDeepEqual(unanchoredCaptions(p.popup).sort(), ['Breite', 'Linienart']);
    } finally { p.done(); }
  });

  test('a caption object anchors the label line; the accessible name stays the plain text', () => {
    const p = open({
      slider: slider({ text: 'Breite', help: 'x.help.width' }),
      select: select({ text: 'Linienart', help: 'x.help.style' }),
    });
    try {
      assertDeepEqual(unanchoredCaptions(p.popup), []);
      const keys = [...p.popup.querySelectorAll('.dmike-chart-ed-cp-extra-label [data-help-key]')]
        .map((el) => el.getAttribute('data-help-key')).sort();
      assertDeepEqual(keys, ['x.help.style', 'x.help.width']);
      assertEqual(p.popup.querySelector('[data-cp-slider] input[type="range"]').getAttribute('aria-label'), 'Breite');
      assertEqual(p.popup.querySelector('[data-cp-select] select').getAttribute('aria-label'), 'Linienart');
    } finally { p.done(); }
  });
});
