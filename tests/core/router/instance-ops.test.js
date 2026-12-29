// app/dev/tests/core/router/instance-ops.test.js
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { findExistingInstance, findInstancePhase, createInstance, duplicateInstance, instanceWorld,
  isInstanceRefusal, refusalMessage } from '../../../js/core/router/instance-ops.js';

function fakeState(phases = {}) {
  return {
    _p: phases,
    get(key) {
      if (key === 'phases') return this._p;
      const m = /^phases\.(.+)$/.exec(key);
      return m ? this._p[m[1]] : undefined;
    },
    set(key, val) {
      const m = /^phases\.(.+)$/.exec(key);
      if (m) this._p[m[1]] = val;
    },
  };
}

suite('router/instance-ops', () => {
  test('findInstancePhase: locates phase holding instanceId', () => {
    const sm = fakeState({
      define: [{ instanceId: 'aaa', moduleId: 'sipoc' }],
      measure: [{ instanceId: 'bbb', moduleId: 'cpk' }],
    });
    assertEqual(findInstancePhase(sm, 'aaa'), 'define');
    assertEqual(findInstancePhase(sm, 'bbb'), 'measure');
    assertEqual(findInstancePhase(sm, 'zzz'), null);
  });

  test('findExistingInstance: finds first instance of moduleId', () => {
    const sm = fakeState({
      define: [],
      measure: [{ instanceId: 'bbb', moduleId: 'cpk' }],
    });
    const result = findExistingInstance(sm, 'cpk');
    assertEqual(result.instanceId, 'bbb');
    assertEqual(result.phaseId, 'measure');
  });

  test('findExistingInstance: returns null when not found', () => {
    const sm = fakeState({ define: [] });
    assertEqual(findExistingInstance(sm, 'nonexistent'), null);
  });

  test('createInstance wirft bei einer Absage und legt nichts an', () => {
    const def = { id: 'solo', singleton: true, phase: 'define', cycles: { dmaic: { phase: 'define' } } };
    const sm = fakeState({ define: [{ instanceId: 'x', moduleId: 'solo', order: 0, state: {} }] });
    const before = sm.get('phases.define').length;
    const emitted = [];
    let err = null;
    try {
      createInstance(sm, { getActiveCycle: () => 'dmaic' }, { emit: (...a) => emitted.push(a) }, 'solo', def);
    } catch (e) { err = e; }
    assertEqual(err?.reason, 'singleton');
    assertEqual(sm.get('phases.define').length, before);
    assertEqual(emitted.length, 0);
  });

  test('createInstance wirft im abgeschlossenen Projekt mit reason completed', () => {
    const def = { id: 'a', phase: 'define', cycles: { dmaic: { phase: 'define' } } };
    const sm = Object.assign(fakeState({ define: [] }), { isCompleted: () => true });
    let err = null;
    try { createInstance(sm, { getActiveCycle: () => 'dmaic' }, { emit() {} }, 'a', def); } catch (e) { err = e; }
    assertEqual(err?.reason, 'completed');
    assertEqual(sm.get('phases.define').length, 0);
  });

  test('createInstance wirft bei einer Phase außerhalb von allowedPhases', () => {
    const def = { id: 'a', phase: 'define', cycles: { dmaic: { phase: 'define' } } };
    const sm = fakeState({ define: [], measure: [] });
    let err = null;
    try { createInstance(sm, { getActiveCycle: () => 'dmaic' }, { emit() {} }, 'a', def, { phase: 'measure' }); } catch (e) { err = e; }
    assertEqual(err?.reason, 'wrongPhase');
    assertEqual(sm.get('phases.measure').length, 0);
  });

  test('createInstance: ein Arbeitsblatt in der Phase des aufrufenden Moduls nur mit callerPhase', () => {
    const def = { id: 'worksheet', phase: 'data' };
    const sm = fakeState({ data: [], improve: [] });
    let err = null;
    try { createInstance(sm, { getActiveCycle: () => 'dmaic' }, { emit() {} }, 'worksheet', def, { phase: 'improve' }); } catch (e) { err = e; }
    assertEqual(err?.reason, 'wrongPhase');
    createInstance(sm, { getActiveCycle: () => 'dmaic' }, { emit() {} }, 'worksheet', def, { phase: 'improve', callerPhase: 'improve' });
    assertEqual(sm.get('phases.improve').length, 1);
  });

  test('instanceWorld bildet die Instanzen aller Phasen ab', () => {
    const sm = fakeState({ define: [{ instanceId: 'x', moduleId: 'a' }], measure: [{ instanceId: 'y', moduleId: 'b' }] });
    const w = instanceWorld(sm, 'dmaic', false);
    assertEqual(w.instances.get('y').phase, 'measure');
    assertEqual(w.instances.get('x').module, 'a');
    assertEqual(w.activeCycle, 'dmaic');
    assertEqual(w.completed, false);
  });

  test('createInstance: adds instance and emits module:added', () => {
    const sm = fakeState({ measure: [] });
    const emitted = [];
    const eventBus = { emit: (ev, p) => emitted.push({ ev, p }) };
    const moduleRegistry = { getActiveCycle: () => 'dmaic' };
    // Realistische Definition: die Vorgabephase kommt aus der Zyklus-
    // Zuordnung, nicht aus `def.phase` — so steht sie auch im Manifest.
    const def = { phase: 'measure', cycles: { dmaic: { phase: 'measure' } } };

    const id = createInstance(sm, moduleRegistry, eventBus, 'cpk', def);

    assertTrue(typeof id === 'string' && id.length > 0);
    const insts = sm.get('phases.measure');
    assertEqual(insts.length, 1);
    assertEqual(insts[0].moduleId, 'cpk');
    assertEqual(insts[0].instanceId, id);
    assertEqual(emitted.length, 1);
    assertEqual(emitted[0].ev, 'module:added');
    assertEqual(emitted[0].p.instanceId, id);
  });

  test('refuses creation without changing a shared phase array in the conflicted project', () => {
    const sm = fakeState({ measure: [] });
    const original = sm.get('phases.measure');
    const events = [];
    const bus = { emit: name => events.push(name) };
    const registry = { getActiveCycle: () => 'dmaic' };
    const def = { phase: 'measure', cycles: { dmaic: { phase: 'measure' } } };
    let projectId = 'conflicted';
    sm.hasProjectConflict = () => projectId === 'conflicted';
    let error;
    try { createInstance(sm, registry, bus, 'fixture', def); } catch (caught) { error = caught; }
    assertEqual(error?.reason, 'conflict');
    assertDeepEqual(original, []);
    assertDeepEqual(events, []);
    projectId = 'other';
    createInstance(sm, registry, bus, 'fixture', def);
    assertEqual(sm.get('phases.measure').length, 1);
    assertDeepEqual(original, []);
    assertDeepEqual(events, ['module:added']);
  });

  test('createInstance legt ein Modul ohne Zyklus-Zuordnung nach extras, nicht in seine Heimatphase', () => {
    // Das Modul trägt `phase: 'improve'`, hat aber keine `cycles.dmaic`-
    // Zuordnung. Das Anlegemenü bietet es nur unter `extras` an; die alte
    // Ableitung legte es nach `improve` — ein Eimer, den kein Menü kennt.
    const state = fakeState();
    const registry = { getActiveCycle: () => 'dmaic' };
    const events = [];
    const bus = { emit: (name, payload) => events.push([name, payload]) };
    const def = { id: 'only-eightd', phase: 'improve', cycles: undefined };

    createInstance(state, registry, bus, 'only-eightd', def);

    assertEqual((state.get('phases.improve') ?? []).length, 0);
    assertEqual((state.get('phases.extras') ?? []).length, 1);
    assertEqual(events[0][1].phase, 'extras');
  });

  test('createInstance nimmt eine ausdrückliche Phase als Überschreiber', () => {
    const state = fakeState();
    const registry = { getActiveCycle: () => 'dmaic' };
    const bus = { emit: () => {} };
    const def = { id: 'ishikawa', phase: 'analyze',
                  cycles: { dmaic: { phase: 'analyze', allowedPhases: ['analyze', 'measure'] } } };

    createInstance(state, registry, bus, 'ishikawa', def, { phase: 'measure' });

    assertEqual((state.get('phases.measure') ?? []).length, 1);
  });

  test('createInstance: data modules land in data regardless of cycle', () => {
    const sm = fakeState({ data: [] });
    const eventBus = { emit: () => {} };
    const moduleRegistry = { getActiveCycle: () => 'eightd' };

    createInstance(sm, moduleRegistry, eventBus, 'histogram', { phase: 'data' });

    assertEqual(sm.get('phases.data').length, 1);
  });
});

/**
 * Fake state manager with module states and chart-edit copies, for duplicateInstance.
 * @param {object} phases
 * @param {{ states?: object, completed?: boolean }} [opts]
 */
function dupState(phases, { states = {}, completed = false } = {}) {
  const sm = fakeState(phases);
  sm.states = structuredClone(states);
  sm.copied = [];
  sm.isCompleted = () => completed;
  sm.getModuleState = (id) => sm.states[id] ?? null;
  sm.setModuleState = (id, v) => { sm.states[id] = v; };
  sm.copyChartEdits = (from, to) => sm.copied.push([from, to]);
  return sm;
}

const sipocDef = { id: 'sipoc', phase: 'define', cycles: { dmaic: { phase: 'define' } } };
const rec = (instanceId, extra = {}) => ({ instanceId, moduleId: 'sipoc', order: 0, state: {}, ...extra });

/** @param {object} sm @param {string} id @param {object} [opts] */
function dup(sm, id, opts = {}) {
  const events = [];
  const registry = { getActiveCycle: () => 'dmaic', get: () => opts.def ?? sipocDef };
  const newId = duplicateInstance(sm, registry, { emit: (...a) => events.push(a) }, id, {
    copyName: (custom, moduleId) => `${custom ?? moduleId} (copy)`, ...opts,
  });
  return { newId, events };
}

suite('router/instance-ops duplicateInstance', () => {
  test('inserts the copy right after the original', () => {
    const sm = dupState({ define: [rec('a'), rec('b'), rec('c')] });
    const { newId } = dup(sm, 'b');
    assertTrue(typeof newId === 'string' && newId !== 'b', 'new id');
    assertDeepEqual(sm.get('phases.define').map((r) => r.instanceId), ['a', 'b', newId, 'c']);
    assertEqual(sm.get('phases.define')[2].moduleId, 'sipoc');
  });

  test('copies the stored state as a deep copy', () => {
    const sm = dupState({ define: [rec('a')] }, { states: { a: { items: [{ text: 'x' }] } } });
    const { newId } = dup(sm, 'a');
    assertDeepEqual(sm.states[newId], { items: [{ text: 'x' }] });
    sm.states[newId].items[0].text = 'changed';
    assertEqual(sm.states.a.items[0].text, 'x');
  });

  test('live state wins over stored state', () => {
    const sm = dupState({ define: [rec('a')] }, { states: { a: { x: 1 } } });
    const { newId } = dup(sm, 'a', { liveState: { x: 2 } });
    assertDeepEqual(sm.states[newId], { x: 2 });
  });

  test('writes no state when there is none', () => {
    const sm = dupState({ define: [rec('a')] });
    const { newId } = dup(sm, 'a');
    assertEqual(newId in sm.states, false);
  });

  test('copies the chart edits of the original', () => {
    const sm = dupState({ define: [rec('a')] });
    const { newId } = dup(sm, 'a');
    assertDeepEqual(sm.copied, [['a', newId]]);
  });

  test('names the copy from customName, else from the module', () => {
    const sm = dupState({ define: [rec('a', { customName: 'Mein SIPOC' }), rec('b')] });
    const { newId: n1 } = dup(sm, 'a');
    const { newId: n2 } = dup(sm, 'b');
    const byId = Object.fromEntries(sm.get('phases.define').map((r) => [r.instanceId, r]));
    assertEqual(byId[n1].customName, 'Mein SIPOC (copy)');
    assertEqual(byId[n2].customName, 'sipoc (copy)');
  });

  test('emits module:added for the new id', () => {
    const sm = dupState({ define: [rec('a')] });
    const { newId, events } = dup(sm, 'a');
    assertDeepEqual(events, [['module:added', { moduleId: 'sipoc', phase: 'define', instanceId: newId, silent: false }]]);
  });

  test('refuses a singleton and changes nothing', () => {
    const sm = dupState({ define: [rec('a')] }, { states: { a: { x: 1 } } });
    let err = null;
    try { dup(sm, 'a', { def: { ...sipocDef, singleton: true } }); } catch (e) { err = e; }
    assertEqual(err?.reason, 'singleton');
    assertEqual(sm.get('phases.define').length, 1);
    assertDeepEqual(Object.keys(sm.states), ['a']);
  });

  test('refuses in a completed project', () => {
    const sm = dupState({ define: [rec('a')] }, { completed: true });
    let err = null;
    try { dup(sm, 'a'); } catch (e) { err = e; }
    assertEqual(err?.reason, 'completed');
    assertEqual(sm.get('phases.define').length, 1);
  });

  test('renumbers order so the copy also sorts right after the original', () => {
    const sm = dupState({ define: [rec('a', { order: 0 }), rec('b', { order: 1 }), rec('c', { order: 2 })] });
    const { newId } = dup(sm, 'a');
    const items = sm.get('phases.define');
    assertDeepEqual(items.map((r) => r.instanceId), ['a', newId, 'b', 'c']);
    assertDeepEqual(items.map((r) => r.order), [0, 1, 2, 3]);
  });

  test('duplicates an instance in a phase its module is not offered in (e.g. a granted worksheet)', () => {
    const wsDef = { id: 'worksheet', phase: 'data', cycles: { dmaic: { phase: 'data' } } };
    const sm = dupState({ analyze: [{ instanceId: 'ws', moduleId: 'worksheet', order: 0, state: {} }] });
    const { newId } = dup(sm, 'ws', { def: wsDef });
    assertDeepEqual(sm.get('phases.analyze').map((r) => r.instanceId), ['ws', newId]);
  });

  test('refuses an unknown id', () => {
    const sm = dupState({ define: [rec('a')] });
    let err = null;
    try { dup(sm, 'nope'); } catch (e) { err = e; }
    assertEqual(err?.reason, 'unknownInstance');
  });
});

suite('router/instance-ops refusals', () => {
  /** i18n double: key plus its parameters, so the test sees what was asked. */
  const t = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);

  function refusalFrom(phases, def, completed = false) {
    const sm = fakeState(phases);
    sm.isCompleted = () => completed;
    const reg = { getActiveCycle: () => 'dmaic' };
    try {
      createInstance(sm, reg, { emit() {} }, def.id, def);
    } catch (err) {
      return err;
    }
    return null;
  }

  test('isInstanceRefusal: true for what createInstance throws on refusal', () => {
    const err = refusalFrom({ define: [] }, { id: 'sipoc', cycles: { dmaic: { phase: 'define' } } }, true);
    assertTrue(err instanceof Error);
    assertEqual(isInstanceRefusal(err), true);
  });

  test('isInstanceRefusal: false for an unexpected error and for non-errors', () => {
    assertEqual(isInstanceRefusal(new Error('boom')), false);
    assertEqual(isInstanceRefusal(Object.assign(new Error('x'), { reason: 'completed' })), false);
    assertEqual(isInstanceRefusal({ ok: false, reason: 'completed' }), false);
    assertEqual(isInstanceRefusal(null), false);
  });

  test('refusalMessage: completed project → the read-only text', () => {
    const err = refusalFrom({ define: [] }, { id: 'sipoc', cycles: { dmaic: { phase: 'define' } } }, true);
    assertEqual(refusalMessage(err, 'sipoc', t), 'app.projectReadOnly');
  });

  test('refusalMessage: singleton → the tile tooltip text with the module name', () => {
    const def = { id: 'project-charter', singleton: true, cycles: { dmaic: { phase: 'define' } } };
    const err = refusalFrom({ define: [{ instanceId: 'a', moduleId: 'project-charter' }] }, def);
    assertEqual(err.reason, 'singleton');
    assertEqual(refusalMessage(err, 'project-charter', t),
      'phases.singletonExists {"name":"modules.project-charter.name"}');
  });

  test('refusalMessage: wrong phase → names the allowed phases', () => {
    const err = Object.assign(new Error('x'), { ok: false, reason: 'wrongPhase', allowedPhases: ['analyze', 'measure'] });
    assertEqual(refusalMessage(err, 'ishikawa', t),
      'phases.wrongPhase {"name":"modules.ishikawa.name","phases":"phases.analyze, phases.measure"}');
  });

  test('refusalMessage: an unknown reason falls back to the error message', () => {
    const err = Object.assign(new Error('raw text'), { ok: false, reason: 'unknownInstance' });
    assertEqual(refusalMessage(err, 'sipoc', t), 'raw text');
  });
});
