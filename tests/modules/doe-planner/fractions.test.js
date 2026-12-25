/**
 * DoE planner: the resolution of every fraction against its runs and the
 * catalogue of FrF2.
 */
import { suite, test, assertEqual } from '../../test-utils.js';
import { FRAC } from '../../../js/modules/doe-planner/domain/tables.js';
import { fractionalFactorial } from '../../../js/engines/doe-planner-engine.js';

const json = async (path) => (await fetch(new URL(path, import.meta.url))).json();
const { test_cases: CATALOGUE } = await json('../../fixtures/doe/fraction-catalogue.fixtures.json');
const ROMAN = ['', '', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

/** Shortest set of factors whose product is constant over the runs, by trying them all. */
function shortestWord(coded) {
  const k = coded[0].length;
  const constant = (from, left, product) => {
    if (left === 0) return product.every((v) => v === product[0]);
    for (let f = from; f <= k - left; f++) if (constant(f + 1, left - 1, product.map((v, i) => v * coded[i][f]))) return true;
    return false;
  };
  for (let length = 1; length <= k; length++) if (constant(0, length, coded.map(() => 1))) return length;
  return 0;
}

/** Correct plans that keep their runs although the catalogue has a higher resolution. */
const BELOW_CATALOGUE = ['8/128', '9/128', '10/128', '11/128'];

/** Fractions whose stated resolution is still higher than that of their runs. */
const OVERSTATED = ['8/64', '8/16', '9/32', '10/64', '10/32', '11/64', '12/128', '12/64', '13/128', '13/64', '14/128'];

suite('doe-planner fractions — resolution', () => {
  for (const { k, runs, p, res } of FRAC.filter((f) => f.p > 0)) {
    test(`${k} factors in ${runs} runs: ${res}`, () => {
      const id = `${k}/${runs}`;
      const coded = fractionalFactorial(k, p);
      assertEqual(coded.length, runs);
      assertEqual(ROMAN[shortestWord(coded)] !== res, OVERSTATED.includes(id), 'stated against the runs');
      const best = ROMAN[CATALOGUE.find((c) => c.inputs.k === k && c.inputs.runs === runs).expected.resolution];
      assertEqual(res !== best, BELOW_CATALOGUE.includes(id), `catalogue: ${best}`);
    });
  }
});
