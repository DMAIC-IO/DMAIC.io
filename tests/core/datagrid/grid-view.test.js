/** Virtualisiertes Zeichnen (core/datagrid/view/grid-view.js). Läuft im Browser. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { TableData } from '../../../js/core/table-data.js';
import { createGridView } from '../../../js/core/datagrid/view/grid-view.js';

const N = 100000;
const mkCols = () => [
  { id: 'a', name: 'Wert', shortName: 'A', type: 'numeric', unit: 'mm', format: { decimals: 1 }, role: 'continuous' },
  { id: 'b', name: 'Text', shortName: 'B', type: 'text', format: {}, lock: 'hard' },
];
function mk(n = N) {
  const a = Array.from({ length: n }, (_, i) => i);
  const b = Array.from({ length: n }, (_, i) => `t${i}`);
  return new TableData(n, [a, b]);
}
// Der Runner lädt die Datagrid-Stylesheets nicht; ohne sie ist der Scrollbereich nicht begrenzt.
const loads = [];
for (const f of ['datagrid.css', 'view/grid-view.css']) {
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL(`../../../js/core/datagrid/${f}`, import.meta.url).href;
  loads.push(new Promise((res) => { l.onload = res; l.onerror = res; }));
  document.head.appendChild(l);
}
const cssReady = Promise.all(loads);
function setup(n = N) {
  const host = document.createElement('div');
  host.style.cssText = 'height:400px;width:600px;display:flex;flex-direction:column';
  document.body.appendChild(host);
  const view = createGridView(host, { t: (k) => k.split('.').pop(), lang: 'en' });
  const table = mk(n);
  const cols = mkCols();
  const f = {};
  view.draw(table, cols, f, {});
  return { host, view, table, cols, f, done: () => { view.destroy(); host.remove(); } };
}

suite('GridView — virtualisiertes Zeichnen', () => {
  test('bei 100 000 Zeilen stehen nur wenige Zeilen im DOM', async () => {
    await cssReady;
    const s = setup();
    try {
      const rows = s.host.querySelectorAll('tbody tr[data-pool]').length;
      assertTrue(rows > 0 && rows <= 400 / 20 + 20 + 2, `Zeilen im DOM: ${rows}`);
    } finally { s.done(); }
  });

  test('scrollToRow(50000) zeigt die Zeile mit formatiertem Wert', async () => {
    await cssReady;
    const s = setup();
    try {
      s.view.scrollToRow(50000);
      const td = s.view.cellAt(0, 50000);
      assertTrue(td !== null, 'Zelle vorhanden');
      assertEqual(td.dataset.rowIdx, '50000');
      assertEqual(td.textContent, '50000.0');
      assertEqual(s.host.querySelector('td[data-col-idx="1"][data-row-idx="50000"]').textContent, 't50000');
      assertEqual(s.view.cellAt(0, 5), null);
    } finally { s.done(); }
  });

  test('draw mit gleicher rev setzt keinen Text neu', async () => {
    await cssReady;
    const s = setup();
    try {
      const td = s.view.cellAt(0, 3);
      let writes = 0;
      const desc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
      Object.defineProperty(td, 'textContent', { configurable: true, get() { return desc.get.call(this); }, set(v) { writes++; desc.set.call(this, v); } });
      s.view.draw(s.table, s.cols, s.f, {});
      assertEqual(writes, 0);
      s.view.draw(s.table, s.cols);
      assertEqual(writes, 0);
      s.table.columns[0][3] = 99; s.table.rev++;
      s.view.draw(s.table, s.cols, s.f, {});
      assertEqual(writes, 1);
      assertEqual(td.textContent, '99.0');
    } finally { s.done(); }
  });

  test('Kopf mit Typabzeichen, Einheit und Sperre wie heute', async () => {
    await cssReady;
    const s = setup();
    try {
      const th = s.host.querySelector('thead th[data-col-idx="0"]');
      assertTrue(th !== null);
      assertTrue(th.querySelector('.col-type-badge') !== null, 'Typabzeichen');
      assertEqual(th.querySelector('.col-unit').textContent, '[mm]');
      assertEqual(th.querySelector('.col-id').textContent, 'A');
      const locked = s.host.querySelector('thead th[data-col-idx="1"]');
      assertTrue(locked.classList.contains('col-locked'));
      assertTrue(locked.classList.contains('col-locked--hard'));
      assertTrue(locked.querySelector('.col-lock-icon') !== null);
      assertTrue(s.view.cellAt(1, 0).classList.contains('cell-locked--hard'));
    } finally { s.done(); }
  });

  test('Formelzelle trägt Klasse und Titel; rowAtY liefert Datenindex', async () => {
    await cssReady;
    const s = setup(50);
    try {
      s.view.draw(s.table, s.cols, { a: { 2: '=1+1' } }, {});
      const td = s.view.cellAt(0, 2);
      assertTrue(td.classList.contains('cell-formula'));
      assertEqual(td.title, '=1+1');
      assertEqual(s.view.rowAtY(0), 0);
    } finally { s.done(); }
  });

  // Ein Rechenfehler steht im Model als `null` (recalcFormulas). Die Zelle zeigt
  // trotzdem den Fehlercode, wie das Altraster — sonst sähe der Nutzer eine
  // leere Zelle und wüsste nicht, dass seine Formel scheitert.
  test('Formelzelle mit Rechenfehler zeigt den Fehlercode', async () => {
    await cssReady;
    const s = setup(50);
    try {
      s.table.columns[0][3] = null;
      s.table.rev += 1;
      s.view.draw(s.table, s.cols, { a: { 3: '=10/0' } }, {});
      const td = s.view.cellAt(0, 3);
      assertEqual(td.textContent, '#DIV/0');
      assertTrue(td.classList.contains('cell-formula-error'), `Klasse: ${td.className}`);
      assertEqual(td.title, '=10/0 → #DIV/0');
    } finally { s.done(); }
  });

  // Gegenstück: das Raster rechnet eine Formel mit `null` nach, um den
  // Fehlercode zu zeigen (das Model hält Fehler nicht). Ein leeres Ergebnis
  // ohne Fehler (Bezug auf eine leere Zelle) bleibt leer, ohne Fehlerklasse.
  test('Formelzelle mit leerem Ergebnis ohne Fehler bleibt leer', async () => {
    await cssReady;
    const s = setup(50);
    try {
      s.table.columns[0][4] = null;
      s.table.columns[0][3] = null;
      s.table.rev += 1;
      s.view.draw(s.table, s.cols, { a: { 3: '=C1[5]' } }, {});
      const td = s.view.cellAt(0, 3);
      assertEqual(td.textContent, '');
      assertTrue(!td.classList.contains('cell-formula-error'), `Klasse: ${td.className}`);
      assertEqual(td.title, '=C1[5]');
    } finally { s.done(); }
  });

  // Sichtbild wie das Altraster: ein Abstandhalter der Höhe 0 nimmt keinen
  // Pixel ein (eine leere Zelle mit height:0 bleibt sonst 1 px hoch).
  test('oben ungescrollt beginnt die erste Zeile direkt unter dem Kopf', async () => {
    await cssReady;
    const s = setup(50);
    try {
      const head = s.host.querySelector('thead').getBoundingClientRect();
      const first = s.view.cellAt(0, 0).getBoundingClientRect();
      assertEqual(Math.round(first.top - head.bottom), 0);
    } finally { s.done(); }
  });

  for (const n of [1000, 1001, 1002, 1003]) {
    test(`letzte Zeile wird bei n=${n} (Parität ${n % 2}) gezeichnet`, async () => {
      await cssReady;
      const s = setup(n);
      try {
        s.view.scrollToRow(n - 1);
        const td = s.view.cellAt(0, n - 1);
        assertTrue(td !== null, 'letzte Zelle vorhanden');
        assertEqual(td.textContent, `${n - 1}.0`);
        const rows = s.host.querySelectorAll('tbody tr[data-pool]:not([hidden])').length;
        assertTrue(rows <= 400 / 20 + 2 * 10 + 2, `Zeilen im DOM: ${rows}`);
        const first = s.host.querySelector('tbody tr[data-pool]:not([hidden]) td').dataset.rowIdx;
        assertEqual(Number(first) % 2, 0);
      } finally { s.done(); }
    });
  }

  test('geändertes Format zeichnet bei gleicher rev neu', async () => {
    await cssReady;
    const s = setup(50);
    try {
      assertEqual(s.view.cellAt(0, 3).textContent, '3.0');
      const cols = [{ ...s.cols[0], format: { decimals: 2 } }, s.cols[1]];
      s.view.draw(s.table, cols, s.f, {});
      assertEqual(s.view.cellAt(0, 3).textContent, '3.00');
    } finally { s.done(); }
  });
});

suite('GridView — columns outside the visible part', () => {
  /** `nc` columns of 100 px and 500 rows in a grid 600 px wide. */
  function wide(nc) {
    const host = document.createElement('div');
    host.style.cssText = 'height:400px;width:600px;display:flex;flex-direction:column';
    document.body.appendChild(host);
    const view = createGridView(host, { t: (k) => k.split('.').pop(), lang: 'en' });
    const table = new TableData(500, Array.from({ length: nc }, (_, c) => Array.from({ length: 500 }, (_, r) => `${c}/${r}`)));
    const cols = Array.from({ length: nc }, (_, c) => ({ id: `c${c}`, name: `N${c}`, shortName: `C${c + 1}`, type: 'text', format: {} }));
    const colWidths = Object.fromEntries(cols.map((c) => [c.id, 100]));
    view.draw(table, cols, {}, { colWidths });
    /** Scrolls like the user; the scroll event follows with the next frame. */
    const scrollX = async (x) => { view.el.scrollLeft = x; await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); };
    const drawn = () => [...view.el.querySelectorAll('tbody tr[data-pool]:not([hidden])')][0].querySelectorAll('td[data-col-idx]').length;
    return { host, view, table, cols, colWidths, scrollX, drawn, done: () => { view.destroy(); host.remove(); } };
  }
  /** Every drawn cell of a row stands below its header. */
  function assertAligned(s, r) {
    for (const td of s.view.el.querySelectorAll(`td[data-col-idx][data-row-idx="${r}"]`)) {
      const c = td.dataset.colIdx;
      const [a, b] = [td, s.view.el.querySelector(`thead th[data-col-idx="${c}"]`)].map((n) => n.getBoundingClientRect());
      assertTrue(Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1, `column ${c}: cell ${a.left}/${a.width}, header ${b.left}/${b.width}`);
      assertEqual(td.textContent, `${c}/${r}`);
    }
  }

  /** No visible header has an empty place below it. */
  function assertVisibleDrawn(s, r, at = '') {
    const el = s.view.el.getBoundingClientRect();
    const visible = [...s.view.el.querySelectorAll('thead th[data-col-idx]')]
      .filter((th) => { const b = th.getBoundingClientRect(); return b.right > el.left && b.left < el.right; });
    assertTrue(visible.length > 3);
    for (const th of visible) assertTrue(s.view.cellAt(Number(th.dataset.colIdx), r) !== null, `${at}: column ${th.dataset.colIdx} is visible, but not drawn`);
  }
  const headOf = (s, c) => s.view.el.querySelector(`thead th[data-col-idx="${c}"]`).getBoundingClientRect();

  test('30 columns are all drawn, as before', async () => {
    await cssReady;
    const s = wide(30);
    try { assertEqual(s.drawn(), 30); assertEqual(s.view.el.querySelectorAll('.datagrid__col-spacer').length, 0); } finally { s.done(); }
  });

  test('300 columns: few cells per row, all headers, full scroll width', async () => {
    await cssReady;
    const s = wide(300);
    try {
      assertTrue(s.drawn() < 30, `cells per row: ${s.drawn()}`);
      assertEqual(s.view.el.querySelectorAll('thead th[data-col-idx]').length, 300);
      assertTrue(s.view.el.scrollWidth >= 30000, `scroll width ${s.view.el.scrollWidth}`);
      assertAligned(s, 0);
      assertEqual(s.view.cellAt(0, 0).textContent, '0/0');
      assertEqual(s.view.cellAt(299, 0), null);
    } finally { s.done(); }
  });

  test('300 columns: scrolling sideways, to the end and down draws the cells below their headers', async () => {
    await cssReady;
    const s = wide(300);
    try {
      for (const x of [777, 12345, 30000, 450, 0]) {
        await s.scrollX(x);
        assertVisibleDrawn(s, 0, `x ${x}`);
        assertAligned(s, 0);
      }
      await s.scrollX(12345);
      s.view.scrollToRow(300);
      assertEqual(s.view.cellAt(123, 300).textContent, '123/300');
      assertAligned(s, 300);
    } finally { s.done(); }
  });

  test('300 columns: other widths and fewer columns are drawn anew', async () => {
    await cssReady;
    const s = wide(300);
    try {
      const narrow = Object.fromEntries(s.cols.map((c) => [c.id, 40]));
      s.view.draw(s.table, s.cols, {}, { colWidths: narrow });
      assertVisibleDrawn(s, 0);
      assertAligned(s, 0);
      const few = new TableData(500, s.table.columns.slice(0, 31));
      s.view.draw(few, s.cols.slice(0, 31), {}, { colWidths: s.colWidths });
      await s.scrollX(5000);
      assertEqual(s.view.cellAt(30, 0).textContent, '30/0');
      assertAligned(s, 0);
      s.view.draw(new TableData(500, s.table.columns.slice(0, 3)), s.cols.slice(0, 3), {}, { colWidths: s.colWidths });
      assertEqual(s.drawn(), 3);
      assertAligned(s, 0);
    } finally { s.done(); }
  });

  test('300 columns: a column widened by a long text keeps its width out of view', async () => {
    await cssReady;
    const s = wide(300);
    try {
      s.table.columns[2][0] = 'a rather long text that does not fit into the column at all';
      s.view.draw(new TableData(500, s.table.columns), s.cols, {}, { colWidths: s.colWidths });
      const width = headOf(s, 2).width;
      assertTrue(width > 200, `widened: ${width}`);
      await s.scrollX(12345);
      assertEqual(s.view.cellAt(2, 0), null);
      assertTrue(Math.abs(headOf(s, 2).width - width) < 1, `out of view: ${headOf(s, 2).width}`);
      s.view.draw(new TableData(500, s.table.columns), s.cols, {}, { colWidths: s.colWidths, sortCol: 1, sortDir: 'asc' });
      assertTrue(Math.abs(headOf(s, 2).width - width) < 1, `with a new header: ${headOf(s, 2).width}`);
      s.view.draw(new TableData(500, s.table.columns), s.cols, {}, { colWidths: { ...s.colWidths, c2: 90 } });
      assertTrue(headOf(s, 2).width < 120, `set by the user: ${headOf(s, 2).width}`);
    } finally { s.done(); }
  });

  test('300 columns: wide cells that come in on the left do not move the visible columns', async () => {
    await cssReady;
    const s = wide(300);
    try {
      for (let c = 100; c < 113; c++) s.table.columns[c][0] = 'a rather long text that does not fit into the column at all';
      s.view.draw(new TableData(500, s.table.columns), s.cols, {}, { colWidths: s.colWidths });
      await s.scrollX(headOf(s, 115).left - s.view.el.getBoundingClientRect().left + s.view.el.scrollLeft);
      assertVisibleDrawn(s, 0);
      assertAligned(s, 1);
      assertTrue(headOf(s, 112).width > 200 && s.view.cellAt(115, 0) !== null);
      const left = headOf(s, 115).left - s.view.el.getBoundingClientRect().left;
      assertTrue(Math.abs(left) < 2, `column 115 is still the first one: ${left}`);
    } finally { s.done(); }
  });

  /** Redraws `s` with other columns, given by their index in the table of `s`. */
  function drawColumns(s, order) {
    s.view.draw(new TableData(500, order.map((c) => s.table.columns[c])), order.map((c) => s.cols[c]), {}, { colWidths: s.colWidths });
  }

  test('columns added or deleted out of view: every row still spans all columns', async () => {
    await cssReady;
    const s = wide(62);
    try {
      const upTo = (n) => Array.from({ length: n }, (_, c) => c);
      for (const n of [60, 61, 50, 31, 30, 62]) {
        drawColumns(s, upTo(n));
        const spans = [...s.view.el.querySelectorAll('tbody tr[data-pool]')]
          .map((tr) => [...tr.children].filter((td) => !td.hidden).reduce((sum, td) => sum + td.colSpan, 0));
        assertDeepEqual([...new Set(spans)], [n + 1], `${n} columns and the row header`);
        assertAligned(s, 0);
      }
    } finally { s.done(); }
  });

  test('wide columns deleted left of the view: no column takes over the width of another', async () => {
    await cssReady;
    const s = wide(300);
    try {
      const wideOnes = [10, 11, 12, 13, 14, 100];
      for (const c of wideOnes) s.table.columns[c][0] = 'a rather long text that does not fit into the column at all';
      drawColumns(s, s.cols.map((_, c) => c));
      const xOf = (c) => headOf(s, c).left - s.view.el.getBoundingClientRect().left + s.view.el.scrollLeft;
      for (const c of wideOnes) await s.scrollX(xOf(c));
      const widths = (list) => list.map((c) => Math.round(headOf(s, c).width));
      const before = widths([99, 100, 101, 104, 105, 106]);
      assertTrue(before[1] > 200 && before[4] < 150, String(before));
      // The view stays at its place in px, so other columns come into it.
      drawColumns(s, s.cols.map((_, c) => c).filter((c) => c < 10 || c > 14));
      await s.scrollX(0);
      assertEqual(s.view.cellAt(95, 0), null);
      assertDeepEqual(widths([94, 95, 96, 99, 100, 101]), before);
    } finally { s.done(); }
  });
});
