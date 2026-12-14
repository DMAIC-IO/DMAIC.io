/**
 * Correlation course data: reference statistics of the 17 people, presets,
 * unit change and degenerate input. Reference values (exact rational
 * arithmetic, cross-checked with Python statistics.correlation).
 */
import { suite, test, assertEqual, assertClose, assertTrue, assertDeepEqual } from '../../test-utils.js';
import {
  PEOPLE,
  PRESET_IDS,
  PRESETS,
  correlationStats,
  quadrantOf,
  toUnit,
} from '../../../js/pages/training/correlation-data.js';

suite('correlation data', () => {
  test('PEOPLE matches reference statistics', () => {
    const s = correlationStats(PEOPLE.x, PEOPLE.y);
    assertEqual(s.n, 17);
    assertClose(s.meanX, 175.52941176470588, 1e-9);
    assertClose(s.meanY, 41.705882352941174, 1e-9);
    assertClose(s.numerator, 408.6470588235294, 1e-9);
    assertClose(s.ssx, 1508.235294117647, 1e-9);
    assertClose(s.ssy, 133.52941176470588, 1e-9);
    assertClose(s.r, 0.9105952066317987, 1e-9);
    assertClose(s.positiveSum, 420.9757785467128, 1e-9);
    assertClose(s.negativeSum, -12.328719723183392, 1e-9);
    assertClose(s.numerator / (s.n - 1), 25.540441176470587, 1e-9);
  });

  test('red points are 5, 8, 9 and 12 (1-based)', () => {
    const s = correlationStats(PEOPLE.x, PEOPLE.y);
    const red = s.products.map((p, i) => (p < 0 ? i : -1)).filter((i) => i >= 0);
    assertDeepEqual(red, [4, 7, 8, 11]);
  });

  test('13 of 17 points lie in tr or bl', () => {
    const s = correlationStats(PEOPLE.x, PEOPLE.y);
    const count = s.dx.filter((d, i) => ['tr', 'bl'].includes(quadrantOf(d, s.dy[i]))).length;
    assertEqual(count, 13);
  });

  test('quadrantOf on axes and corners', () => {
    assertEqual(quadrantOf(1, 1), 'tr');
    assertEqual(quadrantOf(-1, 1), 'tl');
    assertEqual(quadrantOf(-1, -1), 'bl');
    assertEqual(quadrantOf(1, -1), 'br');
    assertEqual(quadrantOf(0, 1), '');
    assertEqual(quadrantOf(1, 0), '');
  });

  test('mm multiplies numerator by 10 and leaves r', () => {
    const cm = correlationStats(PEOPLE.x, PEOPLE.y);
    const mm = correlationStats(toUnit(PEOPLE.x, 'mm'), PEOPLE.y);
    assertClose(mm.numerator, cm.numerator * 10, 1e-9);
    assertClose(mm.r, cm.r, 1e-12);
    assertDeepEqual(toUnit([1, 2], 'cm'), [1, 2]);
  });

  test('mean of zx·zy·n/(n−1) equals r', () => {
    const s = correlationStats(PEOPLE.x, PEOPLE.y);
    const sum = s.zx.reduce((a, z, i) => a + z * s.zy[i], 0);
    assertClose(sum / (s.n - 1), s.r, 1e-12);
  });

  test('preset r values', () => {
    const r = (id) => correlationStats(PRESETS[id].x, PRESETS[id].y).r;
    assertClose(r('line-steep'), 1, 1e-12);
    assertClose(r('line-flat'), 1, 1e-12);
    assertClose(r('line-falling'), -1, 1e-12);
    assertTrue(Math.abs(r('cloud')) < 0.2, `cloud r=${r('cloud')}`);
    assertTrue(Math.abs(r('u-shape')) < 0.1, `u-shape r=${r('u-shape')}`);
    assertTrue(r('outlier') < 0.7, `outlier r=${r('outlier')}`);
    assertEqual(PRESETS.outlier.x.length, 18);
  });

  test('every preset stays within its ranges', () => {
    assertEqual(PRESET_IDS.length, 9);
    for (const id of PRESET_IDS) {
      const p = PRESETS[id];
      assertEqual(p.x.length, p.y.length, id);
      for (const v of p.x) assertTrue(v >= p.xRange[0] && v <= p.xRange[1], `${id} x ${v}`);
      for (const v of p.y) assertTrue(v >= p.yRange[0] && v <= p.yRange[1], `${id} y ${v}`);
    }
    assertDeepEqual(PRESETS.original.xRange, [150, 200]);
    assertDeepEqual(PRESETS.original.yRange, [35, 49]);
  });

  test('degenerate data gives NaN', () => {
    const one = correlationStats([170], [40]);
    assertTrue(Number.isNaN(one.r) && Number.isNaN(one.sx));
    const flat = correlationStats([1, 2, 3], [5, 5, 5]);
    assertTrue(Number.isNaN(flat.r) && Number.isNaN(flat.sy) && Number.isNaN(flat.zy[0]));
  });
});
