/**
 * Tests for core/api/api-validate.js — the five validation stages.
 * The contract under test: a failing stage executes NOTHING, and the
 * error names the offending entry plus the valid alternatives.
 *
 * A `phase` is checked twice — first against the active cycle's
 * known phase ids (`world.phases`), then (only if the cycle knows it) against
 * the target module's `allowedPhases`. Both failures report
 * `ERRORS.UNKNOWN_PHASE` (the contract has only one phase-related code), but
 * with different messages and a different `available` list — see the two
 * phase tests below.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { validateBatch, isWritingAction, WRITE_OPS, CONDITIONAL_WRITE_OPS, READ_OPS } from '../../../js/core/api/api-validate.js';
import { OPS } from '../../../js/core/api/api-contract.js';

/** `t` stand-in: returns "key|param=value,…" so assertions stay language-free. */
function t(key, params) {
  const tail = params ? Object.entries(params).map(([k, v]) => `${k}=${v}`).join(',') : '';
  return tail ? `${key}|${tail}` : key;
}

function makeWorld(overrides = {}) {
  return {
    t,
    // "nowhere" is part of the active cycle but not allowed for any module
    // below — it exists so Stufe 5's module-level phase test (not the
    // cycle-level one) can exercise the "known to the cycle but not allowed
    // for this module" branch.
    phases: ['data', 'define', 'measure', 'analyze', 'improve', 'control', 'extras', 'nowhere'],
    modules: new Map([
      ['worksheet',  { available: true,  methods: ['read', 'importCsv', 'setCell'], allowedPhases: ['data'] }],
      ['five-why',   { available: true,  methods: ['read', 'setProblem', 'addWhy'], allowedPhases: ['define'] }],
      ['regression', { available: true,  methods: ['read', 'setSource', 'run'],     allowedPhases: ['analyze', 'measure'] }],
      ['sipoc',      { available: false, methods: null,                             allowedPhases: ['define'] }],
    ]),
    instances: new Map([
      ['fw-1', { module: 'five-why', phase: 'define' }],
    ]),
    ...overrides,
  };
}

suite('api validate — Stufe 1: Form', () => {
  test('a single action object is accepted and normalised to a one-entry array', () => {
    const r = validateBatch({ op: 'project.read' }, makeWorld());
    assertTrue(r.ok, JSON.stringify(r));
    assertEqual(r.actions.length, 1);
  });

  test('a non-object entry is rejected', () => {
    const r = validateBatch(['project.read'], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'bad_shape');
    assertEqual(r.index, 0);
  });

  test('a missing op is rejected', () => {
    const r = validateBatch([{ module: 'worksheet' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'missing_op');
    assertEqual(r.index, 0);
  });

  test('duplicate ids are rejected', () => {
    const r = validateBatch(
      [{ id: 'a1', op: 'project.read' }, { id: 'a1', op: 'catalog.read' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'duplicate_id');
    assertEqual(r.index, 1);
    assertEqual(r.id, 'a1');
  });
});

suite('api validate — Stufe 2: op existiert', () => {
  test('an unknown op lists every valid op', () => {
    const r = validateBatch([{ op: 'worksheet.import' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_op');
    assertTrue(r.cause.available.includes('instance.call'));
    assertEqual(r.cause.available.length, Object.keys(OPS).length);
  });

  test('nothing in the batch validates once one op is unknown — the LAST entry counts too', () => {
    const r = validateBatch([
      { id: 'a1', op: 'module.add', module: 'worksheet' },
      { id: 'a2', op: 'module.add', module: 'five-why' },
      { id: 'a3', op: 'nope.nope' },
    ], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.index, 2);
    assertEqual(r.cause.error, 'unknown_op');
  });
});

suite('api validate — Stufe 3: Parameter', () => {
  test('a missing required param is rejected', () => {
    const r = validateBatch([{ op: 'module.add' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'missing_param');
  });

  test('an unknown field is an error, not silently ignored', () => {
    const r = validateBatch([{ op: 'module.add', module: 'worksheet', phaseId: 'data' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_param');
    assertTrue(r.cause.available.includes('phase'));
  });

  test('id and op are never reported as unknown fields', () => {
    const r = validateBatch([{ id: 'a1', op: 'module.add', module: 'worksheet' }], makeWorld());
    assertTrue(r.ok, JSON.stringify(r));
  });

  test('a wrong param type is rejected', () => {
    const r = validateBatch([{ op: 'module.add', module: 7 }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'wrong_type');
  });

  test('an array param accepts an array and rejects a string', () => {
    assertTrue(validateBatch(
      [{ op: 'module.describe', module: 'five-why', sections: ['overview'] }], makeWorld()).ok);
    assertEqual(validateBatch(
      [{ op: 'module.describe', module: 'five-why', sections: 'overview' }], makeWorld()).ok, false);
  });

  test('a reference satisfies a typed param without a type complaint', () => {
    const r = validateBatch([
      { id: 'a1', op: 'module.add', module: 'five-why' },
      { id: 'a2', op: 'instance.open', instance: { $from: 'a1', path: 'instanceId' } },
    ], makeWorld());
    assertTrue(r.ok, JSON.stringify(r));
  });
});

suite('api validate — Stufe 4: Referenzgraph', () => {
  test('a forward reference is rejected', () => {
    const r = validateBatch([
      { id: 'a1', op: 'instance.open', instance: { $from: 'a2', path: 'instanceId' } },
      { id: 'a2', op: 'module.add', module: 'five-why' },
    ], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'forward_ref');
  });

  test('a self reference is rejected', () => {
    const r = validateBatch([
      { id: 'a1', op: 'instance.open', instance: { $from: 'a1', path: 'instanceId' } },
    ], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'forward_ref');
  });

  test('a reference to an unknown id is rejected', () => {
    const r = validateBatch([
      { id: 'a1', op: 'module.add', module: 'five-why' },
      { id: 'a2', op: 'instance.open', instance: { $from: 'zz', path: 'instanceId' } },
    ], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unresolved_ref');
    assertDeepEqual(r.cause.available, ['a1']);
  });

  test('a path missing from the declared result shape is rejected at validation time', () => {
    const r = validateBatch([
      { id: 'a1', op: 'module.add', module: 'five-why' },
      { id: 'a2', op: 'instance.open', instance: { $from: 'a1', path: 'instanceID' } },
    ], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'bad_shape');
    assertTrue(r.cause.available.includes('instanceId'));
  });

  test('a path into a read result validates against project.read’s shape', () => {
    const r = validateBatch([
      { id: 'r1', op: 'project.read' },
      { id: 'r2', op: 'instance.open', instance: { $from: 'r1', path: 'instances.0.id' } },
    ], makeWorld());
    assertTrue(r.ok, JSON.stringify(r));
  });

  test('eine Referenz IN view hinein wird vom Prüfer abgelehnt, nicht erst zur Laufzeit', () => {
    const r = validateBatch([
      { id: 'r1', op: 'project.read' },
      { op: 'instance.open', instance: { $from: 'r1', path: 'view.instanceId' } },
    ], makeWorld());

    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'bad_shape');
    // Die Meldung MUSS eine andere sein als bei einem unbekannten Segment:
    // das Segment ist hier richtig, nur der Abstieg ist es nicht (sage das
    // Problem und den gültigen Weg).
    // Nur die Platzhalter, die der Text auch nennt: `{segment}` wäre hier
    // `instanceId` — der Schlüssel INNERHALB der Nullable-Hülle, nicht das
    // Feld, das null sein kann. Ihn mitzugeben fror einen ungenutzten
    // Parameter ein und hätte den API-Client auf das falsche Feld gezeigt;
    // `available` nennt die inneren Schlüssel ohnehin.
    assertEqual(r.cause.message,
      'api.errors.nullableRef|path=view.instanceId,id=r1');
    assertDeepEqual(r.cause.available, ['instanceId', 'module', 'phase']);
  });
});

suite('api validate — Stufe 5: literale Bezeichner', () => {
  test('an unknown module lists the known module ids', () => {
    const r = validateBatch([{ op: 'module.add', module: 'five-whys' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_module');
    assertTrue(r.cause.available.includes('five-why'));
  });

  test('an unknown phase lists the valid phases for that module', () => {
    const r = validateBatch([{ op: 'module.add', module: 'five-why', phase: 'nowhere' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_phase');
    assertDeepEqual(r.cause.available, ['define']);
  });

  // Stufe 5 prüft `phase` zusätzlich gegen `world.phases` (die
  // Phasen des aktiven Zyklus), bevor überhaupt gegen das Modul geprüft wird.
  test('a phase unknown to the active cycle is rejected, listing the cycle’s phases', () => {
    const r = validateBatch([{ op: 'module.add', module: 'five-why', phase: 'phantom' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_phase');
    assertDeepEqual(r.cause.available, ['data', 'define', 'measure', 'analyze', 'improve', 'control', 'extras', 'nowhere']);
  });

  test('a phase known to the cycle but not allowed for the module is rejected, listing the module’s phases', () => {
    const r = validateBatch([{ op: 'module.add', module: 'worksheet', phase: 'nowhere' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_phase');
    assertDeepEqual(r.cause.available, ['data']);
  });

  test('an unknown instance lists the existing instance ids', () => {
    const r = validateBatch([{ op: 'instance.open', instance: 'nope' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_instance');
    assertDeepEqual(r.cause.available, ['fw-1']);
  });

  test('an unknown method on an existing instance lists the available methods', () => {
    const r = validateBatch([{ op: 'instance.call', instance: 'fw-1', method: 'setProblemText' }], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_method');
    assertDeepEqual(r.cause.available, ['read', 'setProblem', 'addWhy']);
  });

  test('method is checked statically through a module.add with a literal module', () => {
    const r = validateBatch([
      { id: 'a1', op: 'module.add', module: 'regression' },
      { id: 'a2', op: 'instance.call', instance: { $from: 'a1', path: 'instanceId' }, method: 'strt' },
    ], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_method');
    assertDeepEqual(r.cause.available, ['read', 'setSource', 'run']);
  });

  test('a dotted method of a sub-viewmodel passes Stufe 5 when the catalog lists it', () => {
    const base = makeWorld();
    const world = makeWorld({
      modules: new Map([...base.modules,
        ['survey-builder', { available: true, methods: ['read', 'draft.addQuestion'], allowedPhases: ['define'] }]]),
      instances: new Map([...base.instances, ['sb-1', { module: 'survey-builder', phase: 'define' }]]),
    });
    const ok = validateBatch([{ op: 'instance.call', instance: 'sb-1', method: 'draft.addQuestion', args: ['x'] }], world);
    assertTrue(ok.ok, JSON.stringify(ok));
    const r = validateBatch([{ op: 'instance.call', instance: 'sb-1', method: 'draft.nope' }], world);
    assertEqual(r.cause.error, 'unknown_method');
    assertDeepEqual(r.cause.available, ['read', 'draft.addQuestion']);
  });

  test('instance.call with matching module validates', () => {
    const world = makeWorld({ instances: new Map([['ws1', { module: 'worksheet', phase: 'data' }]]) });
    const r = validateBatch([{ op: 'instance.call', module: 'worksheet', instance: 'ws1', method: 'read' }], world);
    assertTrue(r.ok, JSON.stringify(r));
  });

  test('instance.call with wrong module fails', () => {
    const base = makeWorld();
    const world = makeWorld({
      modules: new Map([...base.modules, ['histogram', { available: true, methods: ['read'], allowedPhases: ['analyze'] }]]),
      instances: new Map([['ws1', { module: 'worksheet', phase: 'data' }]]),
    });
    const r = validateBatch([{ op: 'instance.call', module: 'histogram', instance: 'ws1', method: 'read' }], world);
    assertEqual(r.ok, false);
    assertEqual(r.error, 'validation_failed');
    assertEqual(r.index, 0);
    assertEqual(r.cause.error, 'instance_module_mismatch');
  });

  test('instance.set accepts module', () => {
    const r = validateBatch([{ op: 'instance.set', module: 'five-why', instance: 'fw-1', values: {} }], makeWorld());
    assertTrue(r.ok, JSON.stringify(r));
    const bad = validateBatch([{ op: 'instance.set', module: 'worksheet', instance: 'fw-1', values: {} }], makeWorld());
    assertEqual(bad.cause.error, 'instance_module_mismatch');
  });

  test('method is NOT checked when the module identity only exists at runtime', () => {
    const r = validateBatch([
      { id: 'r1', op: 'project.read' },
      { id: 'r2', op: 'instance.call', instance: { $from: 'r1', path: 'instances.0.id' }, method: 'whatever' },
    ], makeWorld());
    assertTrue(r.ok, 'runtime-only module identity must pass validation');
  });

  test('a call on a module without the api release is rejected', () => {
    const r = validateBatch([
      { id: 'a1', op: 'module.add', module: 'sipoc' },
      { id: 'a2', op: 'instance.call', instance: { $from: 'a1', path: 'instanceId' }, method: 'read' },
    ], makeWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'module_not_api_ready');
  });

  test('module.add on a not-yet-released module is allowed (only calls are blocked)', () => {
    assertTrue(validateBatch([{ op: 'module.add', module: 'sipoc' }], makeWorld()).ok);
  });

  test('the full example batch validates', () => {
    const r = validateBatch([
      { id: 'a1', op: 'module.add', module: 'worksheet', phase: 'data' },
      { id: 'a2', op: 'instance.call', instance: { $from: 'a1', path: 'instanceId' },
                  method: 'importCsv', args: ['a,b\n1,2'] },
      { id: 'a3', op: 'module.add', module: 'regression', phase: 'analyze' },
      { id: 'a4', op: 'instance.call', instance: { $from: 'a3', path: 'instanceId' },
                  method: 'setSource', args: [{ $from: 'a1', path: 'instanceId' }] },
    ], makeWorld());
    assertTrue(r.ok, JSON.stringify(r));
    assertEqual(r.actions.length, 4);
  });
});

// ── Review-Befund I1 ───────────────────────────────────────────────
// Die Singleton-Regel lebte nur in `ui/dmaic-tiles.js:_canAdd`. Hier im
// Prüfer kostet sie keinen Seiteneffekt; `def.singleton` wird dabei an
// genau EINER Stelle gelesen (`isSingleton` in api-catalog.js, über
// `buildWorld`).
suite('api validate — Stufe 5: die Singleton-Regel', () => {
  /** A world with one singleton module, optionally already instantiated. */
  function singletonWorld({ instantiated = true } = {}) {
    const world = makeWorld();
    world.modules.set('project-charter',
      { available: false, methods: null, allowedPhases: ['define'], singleton: true });
    if (instantiated) world.instances.set('pc-1', { module: 'project-charter', phase: 'define' });
    return world;
  }

  test('a second instance of a singleton module is rejected and names the existing one', () => {
    const r = validateBatch([{ op: 'module.add', module: 'project-charter' }], singletonWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'module_singleton');
    assertEqual(r.cause.message, 'api.errors.moduleSingleton|module=project-charter,instance=pc-1');
  });

  test('the first instance of a singleton module passes', () => {
    const r = validateBatch([{ op: 'module.add', module: 'project-charter' }],
      singletonWorld({ instantiated: false }));
    assertTrue(r.ok, JSON.stringify(r));
  });

  test('a non-singleton module may be added even though an instance exists', () => {
    const r = validateBatch([{ op: 'module.add', module: 'five-why', phase: 'define' }], singletonWorld());
    assertTrue(r.ok, JSON.stringify(r));
  });

  test('duplicating a singleton instance is rejected and names it', () => {
    const r = validateBatch([{ op: 'module.duplicate', instance: 'pc-1' }], singletonWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'module_singleton');
    assertEqual(r.cause.message, 'api.errors.moduleSingleton|module=project-charter,instance=pc-1');
  });

  test('duplicating a non-singleton instance passes', () => {
    const r = validateBatch([{ op: 'module.duplicate', instance: 'fw-1' }], singletonWorld());
    assertTrue(r.ok, JSON.stringify(r));
  });

  test('duplicating an unknown instance is rejected with unknown_instance', () => {
    const r = validateBatch([{ op: 'module.duplicate', instance: 'nope' }], singletonWorld());
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_instance');
  });

  test('the rule applies to module.add only — describing a singleton stays allowed', () => {
    const r = validateBatch([{ op: 'module.describe', module: 'project-charter' }], singletonWorld());
    assertTrue(r.ok, JSON.stringify(r));
  });
});

suite('api validate — Stufe 6: abgeschlossenes Projekt', () => {
  // Im abgeschlossenen Projekt gewinnt `project_completed` vor
  // Phasen- und Singleton-Prüfung; nur eine dem Zyklus unbekannte Phase
  // meldet weiter zuerst `unknown_phase`.
  test('a wrong phase for the module in a completed project reports project_completed', () => {
    const r = validateBatch([{ op: 'module.add', module: 'five-why', phase: 'measure' }],
      makeWorld({ completed: true }));
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'project_completed');
  });

  test('an existing singleton in a completed project reports project_completed', () => {
    const world = makeWorld({ completed: true });
    world.modules.set('project-charter',
      { available: false, methods: null, allowedPhases: ['define'], singleton: true });
    world.instances.set('pc-1', { module: 'project-charter', phase: 'define' });
    const r = validateBatch([{ op: 'module.add', module: 'project-charter' }], world);
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'project_completed');
  });

  test('a phase outside the cycle in a completed project still reports unknown_phase', () => {
    const r = validateBatch([{ op: 'module.add', module: 'five-why', phase: 'bogus' }],
      makeWorld({ completed: true }));
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'unknown_phase');
  });

  test('a write op is rejected before anything runs', () => {
    const r = validateBatch(
      [{ op: 'module.add', module: 'five-why', phase: 'define' }],
      makeWorld({ completed: true }),
    );
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'project_completed');
    assertEqual(r.index, 0);
  });

  // Controller ruling (review item 1): `instance.call` is a write only when
  // the called method is not `read` — `read` is the only path to field
  // VALUES (project.read/module.describe return ids/metadata/schema, never
  // field values), so blocking it wholesale would remove all field-level
  // reading from exactly the projects an api most plausibly summarises.
  test('instance.call with a genuinely writing method counts as a write op', () => {
    const r = validateBatch(
      [{ op: 'instance.call', instance: 'fw-1', method: 'setProblem', args: ['x'] }],
      makeWorld({ completed: true }),
    );
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'project_completed');
  });

  test('instance.call with method "read" stays allowed in a completed project', () => {
    const r = validateBatch(
      [{ op: 'instance.call', instance: 'fw-1', method: 'read' }],
      makeWorld({ completed: true }),
    );
    assertTrue(r.ok, JSON.stringify(r));
  });

  // An async run declared `readOnly` writes nothing (async-task.js); the
  // catalog names it, not a module id.
  const surveyWorld = (completed) => makeWorld({
    completed,
    modules: new Map([['survey', {
      available: true, methods: ['read', 'buildReport', 'buildReport.cancel', 'buildFile'], readOnlyMethods: ['buildReport'], allowedPhases: ['define'],
    }]]),
    instances: new Map([['s-1', { module: 'survey', phase: 'define' }]]),
  });

  test('a run declared read-only stays allowed in a completed project', () => {
    const r = validateBatch([{ op: 'instance.call', instance: 's-1', method: 'buildReport', args: [{}] }], surveyWorld(true));
    assertTrue(r.ok, JSON.stringify(r));
  });

  test('every other method, instance.set and a mixed batch are refused beside it', () => {
    const report = { op: 'instance.call', instance: 's-1', method: 'buildReport', args: [{}] };
    for (const action of [
      { op: 'instance.call', instance: 's-1', method: 'buildFile', args: [{}] },
      { op: 'instance.call', instance: 's-1', method: 'buildReport.cancel' },
      { op: 'instance.set', instance: 's-1', values: { title: 'x' } },
      { op: 'module.remove', instance: 's-1' },
    ]) {
      const r = validateBatch([report, action], surveyWorld(true));
      assertEqual(r.ok, false, JSON.stringify(action));
      assertEqual(r.index, 1);
      assertEqual(r.cause.error, 'project_completed');
      assertTrue(validateBatch([report, action], surveyWorld(false)).ok, JSON.stringify(action));
    }
  });

  test('a run on an instance known only at run time stays refused in a completed project', () => {
    const r = validateBatch([
      { id: 'o', op: 'instance.open', instance: 's-1' },
      { op: 'instance.call', instance: { $from: 'o', path: 'instanceId' }, method: 'buildReport', args: [{}] },
    ], surveyWorld(true));
    assertEqual(r.ok, false);
    assertEqual(r.cause.error, 'project_completed');
  });

  test('reading ops stay allowed in a completed project', () => {
    const r = validateBatch(
      [{ op: 'project.read' }, { op: 'catalog.read' },
       { op: 'module.describe', module: 'five-why' }],
      makeWorld({ completed: true }),
    );
    assertTrue(r.ok, JSON.stringify(r));
  });

  // Pairs the test above: the SAME write batch must stay ok when the
  // project is NOT completed — otherwise the "reading ops stay allowed"
  // test above would pass against an implementation that rejects nothing.
  test('the same write batch stays ok in a project that is not completed', () => {
    const r = validateBatch(
      [{ op: 'module.add', module: 'five-why', phase: 'define' },
       { op: 'module.remove', instance: 'fw-1' },
       { op: 'instance.call', instance: 'fw-1', method: 'setProblem', args: ['x'] }],
      makeWorld({ completed: false }),
    );
    assertTrue(r.ok, JSON.stringify(r));
  });

  test('the write op of a LATER entry blocks the whole batch', () => {
    const r = validateBatch(
      [{ op: 'project.read' }, { op: 'module.remove', instance: 'fw-1' }],
      makeWorld({ completed: true }),
    );
    assertEqual(r.ok, false);
    assertEqual(r.index, 1);
    assertEqual(r.cause.error, 'project_completed');
  });

  // Review item 3: WRITE_OPS/CONDITIONAL_WRITE_OPS/READ_OPS are three
  // hand-written lists with no structural link to OPS. An eighth op added to
  // the contract without updating one of these three sets must make this
  // test fail — not slip through unclassified and silently keep working in
  // a completed project.
  test('every op in the contract is classified as write, conditional-write, or read', () => {
    const classified = new Set([...WRITE_OPS, ...CONDITIONAL_WRITE_OPS, ...READ_OPS]);
    assertDeepEqual([...classified].sort(), Object.keys(OPS).sort());
  });

  test('instance.set schreibt immer', () => {
    assertEqual(isWritingAction({ op: 'instance.set', instance: 'i1', values: {} }), true);
    assertTrue(WRITE_OPS.has('instance.set'));
  });

  test('isWritingAction kennt die vier Fälle', () => {
    assertEqual(isWritingAction({ op: 'module.add', module: 'five-why' }), true);
    assertEqual(isWritingAction({ op: 'module.remove', instance: 'i1' }), true);
    assertEqual(isWritingAction({ op: 'instance.call', instance: 'i1', method: 'read' }), false);
    assertEqual(isWritingAction({ op: 'instance.call', instance: 'i1', method: 'setProblem' }), true);
    assertEqual(isWritingAction({ op: 'project.read' }), false);
    assertEqual(isWritingAction({ op: 'catalog.read' }), false);
  });
});
