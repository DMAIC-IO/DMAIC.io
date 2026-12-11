/**
 * D.Mike — chart editor: reference line and area rows. Like a series row, the
 * header holds the colour swatch, right behind it the name input and the
 * delete button; colour and name have no separate rows below. For lines the
 * swatch opens a style picker (colour plus line style), and direction and value
 * sit side by side; areas put min and max side by side.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { edRefLinesSection, edRefAreasSection } from '../../../js/core/chart/chart-editor.js';

const t = (k) => k;

function build(lines, picked = 'rgba(1,2,3,1)', section = edRefLinesSection) {
  let updates = 0;
  let lastOpts;
  const sec = section(lines, {
    onUpdate: () => updates++,
    onOpenColorPicker: (_e, _cur, cb, opts) => { lastOpts = opts; cb(picked); },
  }, t);
  return { sec, updates: () => updates, pickerOpts: () => lastOpts };
}

suite('chart editor — reference lines', () => {
  test('header: swatch, then the name input, the eye, then delete', () => {
    const { sec } = build([{ dir: 'h', value: 5, label: 'Ziel', color: 'rgba(0,128,0,1)', dash: 'dash' }]);
    const header = sec.querySelector('.dmike-chart-ed-ref-header');
    const kids = [...header.children];
    assertTrue(kids[0].classList.contains('dmike-chart-ed-color-swatch'), kids[0].className);
    assertEqual(kids[1].tagName, 'INPUT');
    assertEqual(kids[1].value, 'Ziel');
    assertEqual(kids[1].getAttribute('aria-label'), 'label');
    assertTrue(kids[2].classList.contains('dmike-chart-ed-vis-toggle'), kids[2].className);
    assertEqual(kids[2].getAttribute('aria-pressed'), 'true');
    assertTrue(kids[3].classList.contains('dmike-chart-ed-btn-icon'), kids[3].className);
    assertEqual(kids[0].style.background, 'rgb(0, 128, 0)');
  });

  test('the swatch changes the colour; no colour or label row below', () => {
    const line = { dir: 'h', value: 5, label: '', color: 'rgba(0,128,0,1)', dash: 'dash' };
    const { sec, updates } = build([line]);
    const item = sec.querySelector('.dmike-chart-ed-ref-item');
    assertEqual(item.querySelector('.dmike-chart-ed-color-pair'), null);
    assertEqual(item.querySelector('.dmike-chart-ed-ref-color'), null);
    assertEqual(item.querySelectorAll('.dmike-chart-ed-inline-editor input:not(.dmike-chart-ed-num)').length, 0);
    item.querySelector('.dmike-chart-ed-color-swatch').dispatchEvent(new MouseEvent('click'));
    assertEqual(line.color, 'rgba(1,2,3,1)');
    assertEqual(updates(), 1);
  });

  test('the name input writes the label', () => {
    const line = { dir: 'v', value: 1, label: '', color: 'red', dash: 'dash' };
    const { sec, updates } = build([line]);
    const inp = sec.querySelector('.dmike-chart-ed-ref-header input');
    inp.value = 'LSL';
    inp.dispatchEvent(new Event('change'));
    assertEqual(line.label, 'LSL');
    assertEqual(updates(), 1);
  });

  test('direction and value sit side by side, no line style row', () => {
    const { sec } = build([{ dir: 'h', value: 5, label: '', color: 'red', dash: 'dash' }]);
    const editor = sec.querySelector('.dmike-chart-ed-inline-editor');
    const num = editor.querySelector('input.dmike-chart-ed-num');
    const pair = num.closest('.dmike-chart-ed-pair-row');
    assertTrue(!!pair, 'pair row');
    assertEqual(editor.querySelectorAll('select').length, 1);
    assertEqual(pair.querySelector('select').value, 'h');
    assertEqual(pair.querySelector('label').textContent, 'direction');
  });

  test('the swatch opens a style picker with the line style', () => {
    const line = { dir: 'h', value: 5, label: '', color: 'red', dash: 'dash' };
    const { sec, updates, pickerOpts } = build([line]);
    sec.querySelector('.dmike-chart-ed-color-swatch').dispatchEvent(new MouseEvent('click'));
    const sel = pickerOpts().select;
    assertDeepEqual(sel.label, { text: 'lineStyle', help: 'chart.editor.help.refLineStyle' });
    assertEqual(sel.value, 'dash');
    assertEqual(sel.options.map(o => o.label).join(','), 'dashSolid,dashDash,dashDot,dashLongdash');
    sel.onChange('dot');
    assertEqual(line.dash, 'dot');
    assertEqual(updates(), 2);
  });

  test('areas: the picker has no line style', () => {
    const { sec, pickerOpts } = build([{ dir: 'y', min: 1, max: 2, label: '', color: 'red' }], 'rgba(9,9,9,1)', edRefAreasSection);
    sec.querySelector('.dmike-chart-ed-color-swatch').dispatchEvent(new MouseEvent('click'));
    assertEqual(pickerOpts(), undefined);
  });

  test('the eye hides and shows the line', () => {
    const line = { dir: 'h', value: 5, label: '', color: 'red', dash: 'dash' };
    const { sec, updates } = build([line]);
    const eye = sec.querySelector('.dmike-chart-ed-ref-header .dmike-chart-ed-vis-toggle');
    eye.dispatchEvent(new MouseEvent('click'));
    assertEqual(line.hidden, true);
    assertEqual(eye.getAttribute('aria-pressed'), 'false');
    eye.dispatchEvent(new MouseEvent('click'));
    assertEqual('hidden' in line, false);
    assertEqual(eye.getAttribute('aria-pressed'), 'true');
    assertEqual(updates(), 2);
  });

  test('areas: swatch and name in the header, min and max side by side', () => {
    const area = { dir: 'y', min: 1, max: 2, label: 'Zone', color: 'rgba(0,0,255,1)' };
    const { sec, updates } = build([area], 'rgba(9,9,9,1)', edRefAreasSection);
    const kids = [...sec.querySelector('.dmike-chart-ed-ref-header').children];
    assertTrue(kids[0].classList.contains('dmike-chart-ed-color-swatch'), kids[0].className);
    assertEqual(kids[1].value, 'Zone');
    assertTrue(kids[2].classList.contains('dmike-chart-ed-vis-toggle'), kids[2].className);
    assertTrue(kids[3].classList.contains('dmike-chart-ed-btn-icon'), kids[3].className);
    const item = sec.querySelector('.dmike-chart-ed-ref-item');
    assertEqual(item.querySelector('.dmike-chart-ed-color-pair'), null);
    assertEqual(item.querySelectorAll('.dmike-chart-ed-inline-editor input:not(.dmike-chart-ed-num)').length, 0);
    const nums = [...item.querySelectorAll('.dmike-chart-ed-inline-editor input.dmike-chart-ed-num')];
    assertEqual(nums.length, 2);
    assertTrue(!!nums[0].closest('.dmike-chart-ed-pair-row'), 'pair row');
    assertEqual(nums[0].closest('.dmike-chart-ed-pair-row'), nums[1].closest('.dmike-chart-ed-pair-row'));
    kids[0].dispatchEvent(new MouseEvent('click'));
    assertEqual(area.color, 'rgba(9,9,9,1)');
    kids[1].value = 'Neu';
    kids[1].dispatchEvent(new Event('change'));
    assertEqual(area.label, 'Neu');
    assertEqual(updates(), 2);
  });

  test('with onChange, name and number fields keep the editor (Tab moves on)', () => {
    const line = { dir: 'v', value: 1, label: '', color: 'red', dash: 'dash' };
    const area = { dir: 'x', min: 1, max: 2, label: '', color: 'red' };
    let updates = 0;
    let changes = 0;
    const callbacks = { onUpdate: () => updates++, onChange: () => changes++, onOpenColorPicker: () => {} };
    const edit = (inp, value) => { inp.value = value; inp.dispatchEvent(new Event('change')); };
    const lines = edRefLinesSection([line], callbacks, t);
    edit(lines.querySelector('.dmike-chart-ed-ref-header input'), 'LSL');
    edit(lines.querySelector('input.dmike-chart-ed-num'), '3');
    const areas = edRefAreasSection([area], callbacks, t);
    edit(areas.querySelector('.dmike-chart-ed-ref-header input'), 'Zone');
    const [min, max] = areas.querySelectorAll('input.dmike-chart-ed-num');
    edit(min, '4');
    edit(max, '6');
    assertEqual(`${line.label} ${line.value} ${area.label} ${area.min} ${area.max}`, 'LSL 3 Zone 4 6');
    assertEqual(changes, 5);
    assertEqual(updates, 0);
  });
});
