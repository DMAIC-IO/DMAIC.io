import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/attribute-capability/domain/model.js';
import { setFields } from '../../../js/core/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { model, sheet } from './fixture.js';

const T = (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key);

suite('attribute-capability: model', () => {
  test('defaults: defectives from columns, confidence from the app setting', () => {
    const m = new State({ cycle: 'dmaic', confidenceLevel: 90, power: 80 });
    assertDeepEqual([m.kind, m.source, m.sizeMode, m.confidence], ['defectives', 'columns', 'column', 90]);
    assertDeepEqual({ ...m.target }, { defectives: null, defects: null });
  });

  test('switching the kind and back keeps the entries of both', () => {
    const m = new State();
    setFields(m, { constantSize: { defectives: 50, defects: 2.5 }, totals: { defectives: { count: 1, units: 9 }, defects: { count: 7, units: 1.5 } } });
    const before = JSON.stringify(m.toJSON());
    setFields(m, { kind: 'defects' });
    setFields(m, { kind: 'defectives' });
    assertEqual(JSON.stringify(m.toJSON()), before);
  });

  test('rejects impossible entries', () => {
    const totals = (defectives) => ({ totals: { defectives, defects: { count: null, units: null } } });
    assertThrows(() => setFields(new State(), totals({ count: -1, units: 5 })));
    assertThrows(() => setFields(new State(), totals({ count: 6, units: 5 })), /defectivesWithinUnits/);
    assertThrows(() => setFields(new State(), { confidence: 100 }));
    assertThrows(() => setFields(new State(), { constantSize: { defectives: 2.5, defects: null } }));
  });

  test('more defects than units is a valid total', () => {
    const m = new State();
    setFields(m, { totals: { defectives: { count: null, units: null }, defects: { count: 60, units: 20 } } });
    assertEqual(m.totals.defects.count, 60);
  });
});

suite('attribute-capability: derived fields', () => {
  test('the analysis translates its hint and leaves the points to their own field', () => {
    const d = evaluateDerived(model(), sheet([1, -2], [10, 10]), undefined, T);
    assertEqual(d.analysis.hint, 'badNegative:{"row":2,"count":1}');
    assertTrue(!('points' in d.analysis));
    assertDeepEqual(d.points, []);
  });
  test('one point per usable row', () => {
    assertEqual(evaluateDerived(model(), sheet([1, 2], [10, 10]), undefined, T).points.length, 2);
  });
  test('activeParams names what counts in the current state', () => {
    const active = (over) => evaluateDerived(model(over), sheet([1], [10]), undefined, T).activeParams;
    assertDeepEqual(active({}), ['kind', 'source', 'name', 'unitName', 'confidence', 'target.defectives', 'countRef', 'sizeMode', 'sizeRef']);
    assertDeepEqual(active({ kind: 'defects', sizeMode: 'constant' }).slice(-4), ['target.defects', 'countRef', 'sizeMode', 'constantSize.defects']);
    assertDeepEqual(active({ source: 'totals' }).slice(-2), ['target.defectives', 'totals.defectives']);
  });
});
