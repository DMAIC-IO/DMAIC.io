/**
 * Tests for js/core/zip-write.js: archives are read back with the reader of
 * the core (core/parser/zip.js) and checked against the ZIP field layout.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../test-utils.js';
import { buildZip, uniqueFileNames } from '../../js/core/zip-write.js';
import { readZip, bytesToText } from '../../js/core/parser/zip.js';

suite('zip-write', () => {
  test('round trip: names with umlauts and contents come back unchanged', async () => {
    const zip = buildZip([
      { name: 'Fragebogen_Müller.html', content: '<p>Grüße – 100 €</p>' },
      { name: 'leer.txt', content: '' },
    ]);
    const back = await readZip(zip.buffer);
    assertDeepEqual([...back.keys()], ['Fragebogen_Müller.html', 'leer.txt']);
    assertEqual(bytesToText(back.get('Fragebogen_Müller.html')), '<p>Grüße – 100 €</p>');
    assertEqual(back.get('leer.txt').length, 0);
  });

  test('CRC-32 check value of "123456789", UTF-8 flag, stored method, both headers', () => {
    const zip = buildZip([{ name: 'a', content: '123456789' }]);
    const v = new DataView(zip.buffer);
    assertEqual(v.getUint32(0, true), 0x04034b50);
    assertEqual(v.getUint16(6, true), 0x0800);
    assertEqual(v.getUint16(8, true), 0);
    assertEqual(v.getUint32(14, true), 0xCBF43926);
    const central = 30 + 1 + 9;
    assertEqual(v.getUint32(central, true), 0x02014b50);
    assertEqual(v.getUint16(central + 8, true), 0x0800);
    assertEqual(v.getUint32(central + 16, true), 0xCBF43926);
  });

  test('the time stamp is the local date and time in DOS form', () => {
    const v = new DataView(buildZip([{ name: 'a', content: '' }], new Date(2026, 11, 23, 14, 30, 10)).buffer);
    assertEqual(v.getUint16(10, true), (14 << 11) | (30 << 5) | 5);
    assertEqual(v.getUint16(12, true), ((2026 - 1980) << 9) | (12 << 5) | 23);
  });

  test('an empty archive is valid; a doubled name and too many entries are refused', async () => {
    assertEqual((await readZip(buildZip([]).buffer)).size, 0);
    assertThrows(() => buildZip([{ name: 'a', content: '' }, { name: 'a', content: '' }]));
    assertThrows(() => buildZip(Array.from({ length: 65535 }, (_, i) => ({ name: String(i), content: '' }))));
  });

  test('uniqueFileNames numbers repeats before the extension, without regard to case', () => {
    assertDeepEqual(uniqueFileNames(['A.html', 'a.html', 'B.html', 'A.html']), ['A.html', 'a_2.html', 'B.html', 'A_3.html']);
    const tricky = uniqueFileNames(['A.html', 'A.html', 'A_2.html', 'ohne', 'ohne']);
    assertDeepEqual(tricky, ['A.html', 'A_2.html', 'A_2_2.html', 'ohne', 'ohne_2']);
    assertTrue(new Set(tricky).size === tricky.length);
  });
});
