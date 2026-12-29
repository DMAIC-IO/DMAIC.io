/**
 * Tests for core/parser/column-types.js
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { detectColumnType } from '../../js/core/parser/column-types.js';

suite('parser/column-types — detectColumnType', () => {
  test('Ganzzahlen als Text werden numeric', () => {
    const r = detectColumnType(['1', '2', '3']);
    assertEqual(r.type, 'numeric');
    assertDeepEqual(r.values, [1, 2, 3]);
  });

  test('Dezimalkomma wird gelesen', () => {
    const r = detectColumnType(['1,5', '2,5']);
    assertEqual(r.type, 'numeric');
    assertDeepEqual(r.values, [1.5, 2.5]);
  });

  test('7 von 10 Zahlen: numeric, Wörter werden null', () => {
    const r = detectColumnType(['1', '2', '3', '4', '5', '6', '7', 'a', 'b', 'c']);
    assertEqual(r.type, 'numeric');
    assertDeepEqual(r.values, [1, 2, 3, 4, 5, 6, 7, null, null, null]);
  });

  test('6 von 10 Zahlen: text, alle Werte als String', () => {
    const input = ['1', '2', '3', '4', '5', '6', 'a', 'b', 'c', 'd'];
    const r = detectColumnType(input);
    assertEqual(r.type, 'text');
    assertDeepEqual(r.values, input);
  });

  test('Währung mit 2 Nachkommastellen', () => {
    const r = detectColumnType(['3 €', '4 €', '5 €']);
    assertEqual(r.type, 'currency');
    assertDeepEqual(r.values, [3, 4, 5]);
    assertEqual(r.format.decimals, 2);
  });

  test('Prozent mit 1 Nachkommastelle', () => {
    const r = detectColumnType(['10%', '20%']);
    assertEqual(r.type, 'percent');
    assertEqual(r.format.decimals, 1);
  });

  test('Datum wird ISO', () => {
    const r = detectColumnType(['24.12.2026', '01.01.2027']);
    assertEqual(r.type, 'date');
    assertDeepEqual(r.values, ['2026-12-24', '2027-01-01']);
  });

  test('Uhrzeit', () => {
    assertEqual(detectColumnType(['8:30', '9:15']).type, 'time');
  });

  test('numbers are detected like their text', () => {
    const numbers = [0, -0, 1.5, -2, 1e21, 1e-7, 1234.567, Infinity];
    assertDeepEqual(detectColumnType(numbers), detectColumnType(numbers.map(String)));
    assertEqual(Object.is(detectColumnType([-0]).values[0], 0), true);
    assertDeepEqual(detectColumnType([1, 2, 3, NaN]).values, [1, 2, 3, null]);
  });

  test('a text column with dates, amounts and numbers stays text', () => {
    const input = ['a', '1.2.2026', '3 €', '4', 5, '12:30', ' 7 ', '10 %'];
    const r = detectColumnType(input);
    assertEqual(r.type, 'text');
    assertDeepEqual(r.values, input.map(String));
  });

  test('nur null: Ergebnis null', () => {
    assertEqual(detectColumnType([null, null]), null);
    assertEqual(detectColumnType([]), null);
  });

  test('echte Zahlen mit einem Wort: numeric', () => {
    const r = detectColumnType([1, 2, 3, 4, 5, 6, 7, 'x', 'y', 'z']);
    assertEqual(r.type, 'numeric');
    assertDeepEqual(r.values, [1, 2, 3, 4, 5, 6, 7, null, null, null]);
  });

  test('2 von 3 echten Zahlen liegt unter der Schwelle: text', () => {
    assertEqual(detectColumnType([1, 2, 'x']).type, 'text');
  });

  test('vorgegebene Nachkommastellen bleiben', () => {
    const r = detectColumnType(['3 €', '4 €'], { format: { decimals: 3 } });
    assertEqual(r.format.decimals, 3);
  });

  test('Eingaben bleiben unverändert', () => {
    const values = ['3 €', null, '4 €'];
    const format = { unit: 'x' };
    detectColumnType(values, { format });
    assertDeepEqual(values, ['3 €', null, '4 €']);
    assertDeepEqual(format, { unit: 'x' });
  });

  test('null-Werte bleiben null', () => {
    assertDeepEqual(detectColumnType(['1', null, '3']).values, [1, null, 3]);
  });

  test('Textspalte: Zahlen werden zu String', () => {
    const r = detectColumnType(['a', 'b', 1]);
    assertEqual(r.type, 'text');
    assertDeepEqual(r.values, ['a', 'b', '1']);
  });
});

suite('parser/column-types — texts that do not fit the type', () => {
  /** Ten fitting cells and the given ones. @param {(n: number) => string} cell @param {any[]} odd */
  const mostly = (cell, odd) => [...Array.from({ length: 10 }, (_, i) => cell(i + 1)), ...odd];
  const TYPES = /** @type {Array<[string, (n: number) => string]>} */ ([
    ['numeric', (n) => `${n}`], ['currency', (n) => `${n} €`], ['percent', (n) => `${n} %`],
  ]);

  for (const [type, cell] of TYPES) {
    test(`${type}: texts that become empty are counted, the most frequent first`, () => {
      const r = detectColumnType(mostly(cell, ['n/a', 'keine Angabe', 'keine Angabe', null, ' ']));
      assertEqual(r.type, type);
      assertDeepEqual(r.lost, { count: 3, texts: [{ text: 'keine Angabe', count: 2 }, { text: 'n/a', count: 1 }], more: 0 });
      assertEqual('changed' in r, false);
    });
  }

  test('nothing to report: no key at all', () => {
    for (const [, cell] of TYPES) assertDeepEqual(Object.keys(detectColumnType(mostly(cell, ['7', 8, null]))), ['type', 'values', 'format']);
    assertDeepEqual(Object.keys(detectColumnType(['a', 'b', '1'])), ['type', 'values', 'format']);
    assertDeepEqual(Object.keys(detectColumnType(['2026-01-01', '1.2.2026', '2026/03/04', '2026/03/05', '2026-01-02', '2026-01-03', '2026-01-04'])), ['type', 'values', 'format']);
  });

  test('another unit that is dropped is a changed value', () => {
    const r = detectColumnType(mostly((n) => `${n}`, ['50 %', '3 €']));
    assertDeepEqual(r.values.slice(-2), [50, 3]);
    assertDeepEqual(r.changed, { count: 2, texts: [{ text: '50 %', value: '50', count: 1 }, { text: '3 €', value: '3', count: 1 }], more: 0 });
    assertEqual('lost' in r, false);
  });

  test('leading zeros and digits beyond the precision of a number are a changed value', () => {
    const r = detectColumnType(['00123', '12345678901234567890', '5', '1.50', '1,5']);
    assertEqual(r.type, 'numeric');
    assertDeepEqual(r.changed.texts.map((x) => x.text), ['00123', '12345678901234567890']);
    assertEqual(r.changed.texts[0].value, '123');
  });

  test('date: a text read as some date is a changed value, one that stays is not', () => {
    const r = detectColumnType(mostly((n) => `2026-01-${String(n).padStart(2, '0')}`, ['Messung 5', 'offen']));
    assertEqual(r.type, 'date');
    assertEqual(r.values.at(-1), 'offen');
    assertDeepEqual(r.changed.texts, [{ text: 'Messung 5', value: r.values.at(-2), count: 1 }]);
    assertEqual('lost' in r, false);
  });

  test('time: likewise', () => {
    const r = detectColumnType(mostly((n) => `8:${n + 10}`, ['#DIV/0!', 'offen']));
    assertEqual(r.type, 'time');
    assertDeepEqual(r.changed.texts, [{ text: '#DIV/0!', value: r.values.at(-2), count: 1 }]);
  });

  test('at most 20 different texts are listed, the others counted', () => {
    const odd = Array.from({ length: 25 }, (_, i) => `text ${String.fromCharCode(97 + i)}`);
    const r = detectColumnType([...Array.from({ length: 100 }, (_, i) => i), ...odd]);
    assertEqual(r.lost.count, 25);
    assertEqual(r.lost.texts.length, 20);
    assertEqual(r.lost.more, 5);
  });

  test('asText: every cell as text, with the type and what it would have cost', () => {
    const input = mostly((n) => `${n}`, ['00123', 'n/a', null]);
    const r = detectColumnType(input, { asText: true });
    assertEqual(r.type, 'text');
    assertDeepEqual(r.values, input);
    assertDeepEqual(r.format, {});
    assertEqual(r.detected, 'numeric');
    assertEqual(r.lost.count, 1);
    assertEqual(r.changed.count, 1);
  });
});
