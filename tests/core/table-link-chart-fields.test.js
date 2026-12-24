/**
 * Fields of "chart from table" (core/table-link/chart-fields.js) on the real template.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { CHART_FIELDS_TEMPLATE, chartFields } from '../../js/core/table-link/chart-fields.js';

async function ensureTemplate() {
  if (document.querySelector(`template[data-tpl="${CHART_FIELDS_TEMPLATE}"]`)) return;
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', CHART_FIELDS_TEMPLATE);
  tpl.innerHTML = await (await fetch(new URL(`../../${CHART_FIELDS_TEMPLATE}`, import.meta.url), { cache: 'no-cache' })).text();
  document.body.append(tpl);
}

const col = (key, type) => ({ key, label: key.toUpperCase(), type });
const TABLE = { title: 'T', columns: [col('n', 'numeric'), col('name', 'text'), col('mean', 'numeric')], rows: [[1, 'A', 2]] };
const i18n = { t: (k) => k };
const pick = (select, value) => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); };
const values = (select) => [...select.options].map((o) => o.value);

suite('chart from table: fields', () => {
  test('starts with a bar chart, the first text column and the first numbers', async () => {
    await ensureTemplate();
    const f = chartFields(TABLE, i18n);
    assertDeepEqual(f.value(), { module: 'bar', x: 'name', y: 'n' });
    const [type, x, y] = f.node.querySelectorAll('select');
    assertDeepEqual(values(type), ['bar', 'pareto', 'xy-plot']);
    assertDeepEqual([...x.options].map((o) => o.textContent), ['N', 'NAME', 'MEAN']);
    assertDeepEqual(values(y), ['n', 'mean']);
    for (const s of [type, x, y]) {
      const label = f.node.querySelector(`label[for="${s.id}"]`);
      assertTrue(label.textContent.trim() !== '' && label.hasAttribute('data-help-key'));
    }
  });

  test('the value never repeats the label column; a valid choice is kept', async () => {
    await ensureTemplate();
    const f = chartFields(TABLE, i18n);
    const [type, x, y] = f.node.querySelectorAll('select');
    pick(y, 'mean');
    pick(x, 'n');
    assertDeepEqual(f.value(), { module: 'bar', x: 'n', y: 'mean' });
    pick(x, 'mean');
    assertDeepEqual(f.value(), { module: 'bar', x: 'mean', y: 'n' });
    pick(x, 'name');
    pick(type, 'xy-plot');
    assertDeepEqual(values(x), ['n', 'mean']);
    assertDeepEqual(f.value(), { module: 'xy-plot', x: 'n', y: 'mean' });
    assertEqual(values(y).includes('n'), false);
  });
});
