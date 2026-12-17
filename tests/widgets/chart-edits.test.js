import { suite, test, assertDeepEqual } from '../test-utils.js';
import { checkValue } from '../../js/core/model.js';
import { REF_LINE } from '../../js/widgets/chart-parts.js';
import { applyEdits, diffEdits, ownedKeys, pickShown, rekeyEdits, storedRow } from '../../js/widgets/chart-edits.js';

const editable = { base: ['title', 'showLegend', 'refLines', 'barGap'], series: ['fillColor', 'visible'] };

suite('Editor-Einstellungen', () => {
  test('applyEdits: Basis überlagert, Reihen nach Name, vom Modul gesetzte refLines bleiben', () => {
    const cfg = { title: 'auto', refLines: [{ dir: 'h', value: 0 }], series: [{ name: 'A', fillColor: 'red' }, { name: 'B', fillColor: 'blue' }] };
    const edits = { title: 'Mein Titel', refLines: [], series: [{ name: 'B', fillColor: 'green' }, { name: 'Z', visible: false }] };
    const out = applyEdits(cfg, edits, editable, ownedKeys(cfg));
    assertDeepEqual(out.title, 'Mein Titel');
    assertDeepEqual(out.refLines, [{ dir: 'h', value: 0 }]);
    assertDeepEqual(out.series.map((s) => s.fillColor), ['red', 'green']);
  });

  test('applyEdits: Reihen sind Kopien, auch ohne Einstellung — Änderungen am Ergebnis erreichen die Konfiguration nicht', () => {
    const cfg = { series: [{ name: 'A', fillColor: 'red' }, { name: 'B', fillColor: 'blue' }] };
    const out = applyEdits(cfg, { series: [{ name: 'B', fillColor: 'green' }] }, editable, new Set());
    out.series[0].fillColor = 'pink';
    out.series[1].fillColor = 'pink';
    assertDeepEqual(cfg.series.map((s) => s.fillColor), ['red', 'blue']);
  });

  test('applyEdits: Reihen sind auch dann Kopien, wenn gar keine Reihen-Einstellungen gespeichert sind', () => {
    const cfg = { series: [{ name: 'A', showNormalCurve: true }] };
    const out = applyEdits(cfg, {}, editable, new Set());
    out.series[0].showNormalCurve = false;
    assertDeepEqual(cfg.series[0].showNormalCurve, true);
  });

  test('diffEdits: geänderte Schlüssel, geleertes Textfeld entfällt, Reihen nach Name', () => {
    const before = { title: 'auto', showLegend: true, series: [{ name: 'A', fillColor: 'red', visible: true }] };
    const after = { title: '', showLegend: false, series: [{ name: 'A', fillColor: 'pink', visible: true }] };
    const { next, cleared } = diffEdits({ title: 'alt', barGap: 2 }, before, after, editable, new Set());
    assertDeepEqual(next, { barGap: 2, showLegend: false, series: [{ name: 'A', fillColor: 'pink' }] });
    assertDeepEqual(cleared, ['title']);
  });

  test('diffEdits: eine Reihe, deren einziger Schlüssel der Name ist, wird nicht gespeichert', () => {
    const before = { series: [{ name: 'A', fillColor: 'red' }] };
    const after = { series: [{ name: 'A' }] };
    assertDeepEqual(diffEdits(null, before, after, editable, new Set()).next, {});
    const prev = { series: [{ name: 'A', fillColor: 'red' }] };
    assertDeepEqual(diffEdits(prev, before, after, editable, new Set()).next, {});
  });

  test('REF_LINE nimmt dash „dashdot“ an', () => {
    const line = { dir: 'h', value: 1, dash: 'dashdot' };
    assertDeepEqual(checkValue(REF_LINE, 'l', line), line);
  });

  test('diffEdits: Reihen-Einstellungen überleben Umsortieren', () => {
    const prev = { series: [{ name: 'B', fillColor: 'green' }] };
    const before = { series: [{ name: 'A', visible: true }, { name: 'B', visible: true }] };
    const after = { series: [{ name: 'A', visible: false }, { name: 'B', visible: true }] };
    assertDeepEqual(diffEdits(prev, before, after, editable, new Set()).next,
      { series: [{ name: 'B', fillColor: 'green' }, { name: 'A', visible: false }] });
  });

  test('diffEdits: Objekt-Schlüssel einer Reihe (Verbindungslinie) nach Inhalt verglichen', () => {
    const ed = { base: [], series: ['connectLine'] };
    const before = { series: [{ name: 'A', connectLine: { show: false, dash: 'solid', width: 2 } }] };
    const after = { series: [{ name: 'A', connectLine: { show: true, dash: 'dash', width: 2 } }] };
    assertDeepEqual(diffEdits(null, before, after, ed, new Set()).next,
      { series: [{ name: 'A', connectLine: { show: true, dash: 'dash', width: 2 } }] });
    const same = { series: [{ name: 'A', connectLine: { show: false, dash: 'solid', width: 2 } }] };
    assertDeepEqual(diffEdits(null, before, same, ed, new Set()).next, {});
  });

  test('pickShown mit Konfiguration: Name der Konfiguration als Schlüssel, abweichender Name als label', () => {
    const cfg = { series: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] };
    const chart = { series: [{ name: 'Neu', fillColor: 'r' }, { name: 'B' }, { name: '' }] };
    assertDeepEqual(pickShown(chart, editable, cfg).series,
      [{ name: 'A', label: 'Neu', fillColor: 'r' }, { name: 'B' }, { name: 'C' }]);
  });

  test('diffEdits: Umbenennen speichert label unter dem ursprünglichen Namen', () => {
    const before = { series: [{ name: 'A' }, { name: 'B' }] };
    const after = { series: [{ name: 'A', label: 'Mein A' }, { name: 'B' }] };
    assertDeepEqual(diffEdits(null, before, after, editable, new Set()).next, { series: [{ name: 'A', label: 'Mein A' }] });
  });

  test('diffEdits: Zurückbenennen oder leerer Name entfernt label, übrige Einstellungen bleiben', () => {
    const prev = { series: [{ name: 'A', label: 'Mein A', fillColor: 'red' }] };
    const before = { series: [{ name: 'A', label: 'Mein A', fillColor: 'red' }] };
    const back = { series: [{ name: 'A', fillColor: 'red' }] };
    assertDeepEqual(diffEdits(prev, before, back, editable, new Set()).next, { series: [{ name: 'A', fillColor: 'red' }] });
    assertDeepEqual(diffEdits({ series: [{ name: 'A', label: 'Mein A' }] }, { series: [{ name: 'A', label: 'Mein A' }] },
      pickShown({ series: [{ name: '' }] }, editable, { series: [{ name: 'A' }] }), editable, new Set()).next, {});
  });

  test('diffEdits: zweite Änderung einer umbenannten Reihe landet in derselben Zeile', () => {
    const cfg = { series: [{ name: 'A', fillColor: 'red' }] };
    const prev = { series: [{ name: 'A', label: 'Mein A' }] };
    const chart = applyEdits(cfg, prev, editable, new Set());
    assertDeepEqual(chart.series[0].name, 'Mein A');
    const before = pickShown(chart, editable, cfg);
    chart.series[0].fillColor = 'green';
    const { next } = diffEdits(prev, before, pickShown(chart, editable, cfg), editable, new Set());
    assertDeepEqual(next, { series: [{ name: 'A', label: 'Mein A', fillColor: 'green' }] });
  });

  test('applyEdits: label wird der gezeigte Name, leeres label nicht', () => {
    const cfg = { series: [{ name: 'A' }, { name: 'B' }] };
    const out = applyEdits(cfg, { series: [{ name: 'A', label: 'Mein A' }, { name: 'B', label: '' }] }, editable, new Set());
    assertDeepEqual(out.series.map((s) => s.name), ['Mein A', 'B']);
    assertDeepEqual(cfg.series[0].name, 'A');
  });

  test('applyEdits: an item renamed through label keeps its config name as sourceName, others get none', () => {
    const cfg = { series: [{ name: 'A' }, { name: 'B' }] };
    const out = applyEdits(cfg, { series: [{ name: 'A', label: 'Mein A' }, { name: 'B', fillColor: 'red' }] }, editable, new Set());
    assertDeepEqual(out.series.map((s) => [s.name, s.sourceName]), [['Mein A', 'A'], ['B', undefined]]);
    assertDeepEqual('sourceName' in out.series[1], false);
  });

  test('pickShown: nur bearbeitbare Schlüssel und die Reihen', () => {
    assertDeepEqual(pickShown({ title: 'T', values: [1], series: [{ name: 'A', fillColor: 'r', values: [1] }] }, editable),
      { title: 'T', series: [{ name: 'A', fillColor: 'r' }] });
  });
});

suite('Series edits by key', () => {
  test('applyEdits: a key row wins over a same-name row of another series', () => {
    const cfg = { series: [{ key: 'k1', name: 'A' }, { key: 'k2', name: 'A' }] };
    const edits = { series: [{ name: 'A', fillColor: 'red' }, { key: 'k2', name: 'A', fillColor: 'green' }] };
    const out = applyEdits(cfg, edits, editable, new Set());
    assertDeepEqual(out.series.map((s) => s.fillColor), ['red', 'green']);
  });

  test('applyEdits: a name row applies to an item without key and to a keyed item whose key has no row', () => {
    const cfg = { series: [{ name: 'A' }, { key: 'k2', name: 'B' }, { key: 'k3', name: 'C' }] };
    const edits = { series: [{ name: 'A', fillColor: 'red' }, { name: 'B', fillColor: 'blue' }, { key: 'kx', name: 'C', fillColor: 'pink' }] };
    const out = applyEdits(cfg, edits, editable, new Set());
    assertDeepEqual(out.series.map((s) => s.fillColor), ['red', 'blue', undefined]);
  });

  test('pickShown: key from the module config item at the same index', () => {
    const cfg = { series: [{ key: 'k1', name: 'A' }, { name: 'B' }] };
    const chart = { series: [{ key: 'k1', name: 'A', fillColor: 'r' }, { name: 'B' }] };
    assertDeepEqual(pickShown(chart, editable, cfg).series, [{ key: 'k1', name: 'A', fillColor: 'r' }, { name: 'B' }]);
  });

  test('diffEdits: a name row is replaced by a key row in one diff', () => {
    const prev = { series: [{ name: 'Z', visible: false }, { name: 'A', fillColor: 'red', label: 'My A' }] };
    const before = { series: [{ key: 'k1', name: 'A', label: 'My A', fillColor: 'red' }] };
    const after = { series: [{ key: 'k1', name: 'A', label: 'My A', fillColor: 'green' }] };
    assertDeepEqual(diffEdits(prev, before, after, editable, new Set()).next,
      { series: [{ name: 'Z', visible: false }, { key: 'k1', name: 'A', fillColor: 'green', label: 'My A' }] });
  });

  test('diffEdits: a same-name row of another key is left alone', () => {
    const prev = { series: [{ key: 'k2', name: 'A', fillColor: 'blue' }] };
    const before = { series: [{ key: 'k1', name: 'A' }] };
    const after = { series: [{ key: 'k1', name: 'A', fillColor: 'green' }] };
    assertDeepEqual(diffEdits(prev, before, after, editable, new Set()).next,
      { series: [{ key: 'k2', name: 'A', fillColor: 'blue' }, { key: 'k1', name: 'A', fillColor: 'green' }] });
  });

  test('diffEdits: an old name row shared by several same-name items is copied, not moved', () => {
    const prev = { series: [{ name: 'A', fillColor: 'red' }] };
    const before = { series: [{ key: 'k1', name: 'A', fillColor: 'red' }, { key: 'k2', name: 'A', fillColor: 'red' }] };
    const after = { series: [{ key: 'k1', name: 'A', fillColor: 'green' }, { key: 'k2', name: 'A', fillColor: 'red' }] };
    const { next } = diffEdits(prev, before, after, editable, new Set());
    assertDeepEqual(next, { series: [{ name: 'A', fillColor: 'red' }, { key: 'k1', name: 'A', fillColor: 'green' }] });
    const cfg = { series: [{ key: 'k1', name: 'A' }, { key: 'k2', name: 'A' }] };
    assertDeepEqual(applyEdits(cfg, next, editable, new Set()).series.map((s) => s.fillColor), ['green', 'red']);
  });

  test('a keyless item ignores a keyed same-name row and writes its own name row', () => {
    const prev = { series: [{ key: 'k1', name: 'A', fillColor: 'red' }] };
    assertDeepEqual(applyEdits({ series: [{ name: 'A' }] }, prev, editable, new Set()).series[0].fillColor, undefined);
    const before = { series: [{ name: 'A' }] };
    const after = { series: [{ name: 'A', visible: false }] };
    assertDeepEqual(diffEdits(prev, before, after, editable, new Set()).next,
      { series: [{ key: 'k1', name: 'A', fillColor: 'red' }, { name: 'A', visible: false }] });
  });

  test("items 'groups': a stored colour reaches groups[i] by key after the groups were reordered", () => {
    const ed = { base: [], series: ['color'], items: 'groups' };
    const cfg = { groups: [{ key: 'g1', name: 'A', values: [1] }, { key: 'g2', name: 'B', values: [2] }] };
    const chart = applyEdits(cfg, {}, ed, new Set());
    const before = pickShown(chart, ed, cfg);
    chart.groups[1].color = 'green';
    const { next } = diffEdits({}, before, pickShown(chart, ed, cfg), ed, new Set());
    assertDeepEqual(next, { series: [{ key: 'g2', name: 'B', color: 'green' }] });
    const reordered = { groups: [cfg.groups[1], cfg.groups[0]] };
    const out = applyEdits(reordered, next, ed, new Set());
    assertDeepEqual(out.groups.map((g) => g.color), ['green', undefined]);
    assertDeepEqual(reordered.groups[0].color, undefined);
  });
});

suite('visible back on: the module decides again', () => {
  const ed = { base: [], series: ['visible'], items: 'groups' };

  test('the eye switched off and on stores no visible: a placeholder hidden by the module stays hidden', () => {
    const cfg = { groups: [{ key: 'a', name: 'A', values: [1, 2] }, { key: 'b', name: 'B', values: [3, 4] }] };
    const off = diffEdits({}, pickShown(cfg, ed, cfg), pickShown({ groups: [cfg.groups[0], { ...cfg.groups[1], visible: false }] }, ed, cfg), ed, new Set()).next;
    assertDeepEqual(off.series, [{ key: 'b', name: 'B', visible: false }]);
    const shownOff = pickShown(applyEdits(cfg, off, ed, new Set()), ed, cfg);
    const on = diffEdits(off, shownOff, pickShown({ groups: [cfg.groups[0], { ...cfg.groups[1], visible: true }] }, ed, cfg), ed, new Set(), cfg).next;
    assertDeepEqual(on.series, undefined);
    // The data shrink: the module marks B as a placeholder; nothing stored brings it back.
    const shrunk = { groups: [cfg.groups[0], { key: 'b', name: 'B', values: [], visible: false }] };
    assertDeepEqual(applyEdits(shrunk, on, ed, new Set()).groups[1].visible, false);
  });

  test('an item the module hides can still be shown: visible true is stored there', () => {
    const cfg = { groups: [{ key: 'a', name: 'A', values: [1, 2], visible: false }] };
    const next = diffEdits({}, pickShown(cfg, ed, cfg), pickShown({ groups: [{ ...cfg.groups[0], visible: true }] }, ed, cfg), ed, new Set(), cfg).next;
    assertDeepEqual(next.series, [{ key: 'a', name: 'A', visible: true }]);
  });

  test('storedRow: finds the row by key, an old row without key by name, never a row of another key', () => {
    const edits = { series: [{ key: 'k1', name: 'A', color: 'red' }, { name: 'B', color: 'blue' }, { key: 'k9', name: 'C', color: 'green' }] };
    assertDeepEqual(storedRow(edits, { key: 'k1', name: 'Renamed' }).color, 'red');
    assertDeepEqual(storedRow(edits, { name: 'B' }).color, 'blue');
    assertDeepEqual(storedRow(edits, { key: 'k2', name: 'B' }).color, 'blue');
    assertDeepEqual(storedRow(edits, { key: 'k2', name: 'C' }), undefined);
    assertDeepEqual(storedRow(null, { name: 'A' }), undefined);
  });

  test('a colour stored by key stays with its series when an earlier series is deleted', () => {
    const ed2 = { base: [], series: ['color'], items: 'groups' };
    const cfg = { groups: [{ key: 'r1', name: 'A', values: [1] }, { key: 'r2', name: 'B', values: [2] }] };
    const shown = pickShown(cfg, ed2, cfg);
    const after = { series: [shown.series[0], { ...shown.series[1], color: '#123456' }] };
    const { next } = diffEdits(null, shown, after, ed2, new Set(), cfg);
    assertDeepEqual(next.series, [{ key: 'r2', name: 'B', color: '#123456' }]);
    const without = { groups: [cfg.groups[1]] };
    assertDeepEqual(applyEdits(without, next, ed2, new Set()).groups[0].color, '#123456');
  });
});

suite('Series edits: legacy keys', () => {
  test('applyEdits: a row under a legacy key applies when no row has the item key', () => {
    const cfg = { series: [{ key: 'level:A', legacyKeys: ['A'], name: 'A' }, { key: 'level:B', legacyKeys: ['B'], name: 'B' }] };
    const edits = { series: [{ key: 'A', name: 'A', fillColor: 'red' }, { key: 'level:B', name: 'B', fillColor: 'green' }, { key: 'B', name: 'B', fillColor: 'pink' }] };
    assertDeepEqual(applyEdits(cfg, edits, editable, new Set()).series.map((s) => s.fillColor), ['red', 'green']);
  });

  test("applyEdits: a legacy key that is another item's own key is not taken over", () => {
    const cfg = { series: [{ key: 'level:x', legacyKeys: ['x'], name: 'x' }, { key: 'x', name: 'Role' }] };
    const edits = { series: [{ key: 'x', name: 'Role', fillColor: 'blue' }] };
    assertDeepEqual(applyEdits(cfg, edits, editable, new Set()).series.map((s) => s.fillColor), [undefined, 'blue']);
  });

  test('applyEdits: a legacy row is used by one item only', () => {
    const cfg = { series: [{ key: 'k1', legacyKeys: ['old'], name: 'A' }, { key: 'k2', legacyKeys: ['old'], name: 'B' }] };
    const edits = { series: [{ key: 'old', name: 'A', fillColor: 'red' }] };
    assertDeepEqual(applyEdits(cfg, edits, editable, new Set()).series.map((s) => s.fillColor), ['red', undefined]);
  });

  test('diffEdits: the next edit moves a legacy row to the item key', () => {
    const cfg = { series: [{ key: 'level:A', legacyKeys: ['A'], name: 'A' }] };
    const prev = { series: [{ key: 'A', name: 'A', fillColor: 'red' }] };
    const before = pickShown(applyEdits(cfg, prev, editable, new Set()), editable, cfg);
    const after = { series: [{ ...before.series[0], visible: false }] };
    assertDeepEqual(diffEdits(prev, before, after, editable, new Set(), cfg).next,
      { series: [{ key: 'level:A', name: 'A', fillColor: 'red', visible: false }] });
  });
  test('rekeyEdits: name rows, area references and legend entries move to the key of the only item with that name', () => {
    const items = [{ key: 'r1', name: 'Umsatz' }, { key: 'r2', name: 'Kosten' }];
    const edits = {
      title: 'T',
      series: [{ name: 'Umsatz', color: 'red' }, { key: 'r2', name: 'Kosten', color: 'blue' }],
      fills: [{ series: 'Umsatz', to: 'series', toSeries: 'Kosten', color: 'g' }, { series: 'r2', to: 'value', value: 0, color: 'h' }],
      legendOrder: ['s:Kosten', 's:Umsatz', 'l:Y='],
      legendHidden: ['s:Umsatz'],
    };
    assertDeepEqual(rekeyEdits(edits, items), {
      title: 'T',
      series: [{ key: 'r1', name: 'Umsatz', color: 'red' }, { key: 'r2', name: 'Kosten', color: 'blue' }],
      fills: [{ series: 'r1', to: 'series', toSeries: 'r2', color: 'g' }, { series: 'r2', to: 'value', value: 0, color: 'h' }],
      legendOrder: ['s:r2', 's:r1', 'l:Y='],
      legendHidden: ['s:r1'],
    });
    assertDeepEqual(edits.series[0], { name: 'Umsatz', color: 'red' });
  });

  test('rekeyEdits: nothing to move returns the same object', () => {
    const edits = { series: [{ key: 'r1', name: 'A', color: 'red' }], fills: [{ series: 'r1', color: 'g' }] };
    assertDeepEqual(rekeyEdits(edits, [{ key: 'r1', name: 'A' }]) === edits, true);
    assertDeepEqual(rekeyEdits(null, [{ key: 'r1', name: 'A' }]), null);
  });

  test('rekeyEdits: a name shared by several items, a keyless item or a name without item stays a name', () => {
    const items = [{ key: 'r1', name: 'A' }, { key: 'r2', name: 'A' }, { name: 'B' }];
    const edits = { series: [{ name: 'A', color: 'red' }, { name: 'B', color: 'blue' }, { name: 'Gone', color: 'x' }], fills: [{ series: 'A' }, { series: 'B' }, { series: 'Gone' }] };
    assertDeepEqual(rekeyEdits(edits, items) === edits, true);
  });

  test('rekeyEdits: a name row whose item already has a key row is dropped, the key row wins', () => {
    const items = [{ key: 'r1', name: 'A' }];
    const edits = { series: [{ name: 'A', color: 'red' }, { key: 'r1', name: 'A', color: 'blue' }], legendOrder: ['s:A', 's:r1'] };
    assertDeepEqual(rekeyEdits(edits, items), { series: [{ key: 'r1', name: 'A', color: 'blue' }], legendOrder: ['s:r1'] });
  });
});
