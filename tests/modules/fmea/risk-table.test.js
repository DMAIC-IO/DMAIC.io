/**
 * FMEA: the risk list (domain/tables.js) — keys, raw values against RPN and
 * action priority worked out by hand, FMEA-MSR without RPN, row names.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/fmea/domain/tables.js';
import { State } from '../../../js/modules/fmea/domain/model.js';
import { derivedReader } from '../../../js/core/derived.js';
import { valueChoices } from '../../../js/core/table-pin/pins.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const SRC = sheetSource({});
const t = (key) => key;
const build = (model) => {
  const table = tables.risks({ model, d: derivedReader(model, SRC, t), src: SRC, t, params: {} });
  return table && checkLinkable('fmea', 'risks', table);
};
const keys = (table) => table.columns.map((c) => c.key);
const ACTION = (over = {}) => ({ id: 'a1', text: 'Add sensor', resp: '', date: '', done: false, deltaS: 0, deltaO: 0, deltaD: 0, ...over });
const RISK = (id, over = {}) => ({ id, step: 'Mix', failureMode: 'Too dry', effect: '', cause: id, prevention: '', control: '',
  specialChar: '', justification: '', sev: null, occ: null, det: null, actions: [], ...over });
const model = (over = {}) => State.fromJSON({ _schema: { name: 'fmea', version: '1.1' }, method: 'ap', fmeaType: 'process', risks: [], scales: {}, collapsed: [], ...over });

// S 8, O 5, D 7: 8 × 5 × 7 = 280, AP H (S 7–8, O 4–5, D 7–10). Minus O 3 (done)
// and D 4 (open): 8 × 2 × 3 = 48, AP L (S 7–8, O 2–3, D 2–4).
const RATED = RISK('No sensor', { effect: 'Crumbles', sev: 8, occ: 5, det: 7, actions: [ACTION({ done: true, deltaO: 3 }), ACTION({ id: 'a2', deltaD: 4 })] });

suite('fmea risk list', () => {
  for (const method of ['ap', 'rpn']) {
    test(`${method}: RPN and AP before and after all actions, incomplete ratings empty`, () => {
      const table = build(model({ method, risks: [RATED, RISK('r2', { step: '', cause: '', sev: 8 })] }));
      assertDeepEqual(keys(table), ['number', 'step', 'failureMode', 'effect', 'cause', 'rpnBefore', 'apBefore', 'rpnAfter', 'apAfter']);
      assertDeepEqual(table.rows, [
        ['R-001', 'Mix', 'Too dry', 'Crumbles', 'No sensor', 280, 'H', 48, 'L'],
        ['R-002', null, 'Too dry', null, null, null, null, null, null]]);
    });
  }
  test('FMEA-MSR: no RPN, also with S/O/D ratings left from before', () => {
    const risk = { ...RATED, freq: 5, mon: 5, actions: [] };
    const m = model({ fmeaType: 'msr', risks: [risk] });
    const table = build(m);
    assertDeepEqual(keys(table), ['number', 'step', 'failureMode', 'effect', 'cause', 'apBefore', 'apAfter']);
    const [{ ap, projAp }] = derivedReader(m, SRC, t)('riskRatings');
    assertDeepEqual(table.rows, [['R-001', 'Mix', 'Too dry', 'Crumbles', 'No sensor', ap, projAp]]);
  });
  test('no table without risks', () => {
    assertEqual(build(model()), null);
  });
  test('a single value is named by step, failure mode, effect and cause, so sorting does not move it', () => {
    const m = model({ risks: [RISK('Low', { sev: 2, occ: 2, det: 2 }), RATED] });
    const names = () => valueChoices(build(m)).rows.map((r) => r.cause);
    assertDeepEqual([names(), build(m).rows[1][0]], [['Low', 'No sensor'], 'R-002']);
    m.sortByPriority({});
    assertDeepEqual([names(), build(m).rows[0].slice(0, 6)], [['No sensor', 'Low'], ['R-001', 'Mix', 'Too dry', 'Crumbles', 'No sensor', 280]]);
  });
  test('one cause with two effects is two rows with a name each; a risk entered twice has none', () => {
    const other = { ...RATED, id: 'r2', effect: 'Burns' };
    const choices = (risks) => valueChoices(build(model({ risks })))?.rows.map((r) => r.effect) ?? null;
    assertDeepEqual(choices([RATED, other]), ['Crumbles', 'Burns']);
    assertDeepEqual(choices([RATED, other, { ...other, id: 'r3' }]), ['Crumbles']);
  });
});
