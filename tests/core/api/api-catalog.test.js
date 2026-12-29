/**
 * Tests for core/api/api-catalog.js — the catalog, the validator's world
 * snapshot, and module.describe.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import {
  buildCatalog, buildInstanceList, buildWorld, allowedPhasesFor, describeModule, isSingleton,
} from '../../../js/core/api/api-catalog.js';
import { OPS } from '../../../js/core/api/api-contract.js';
import { pathExistsInShape } from '../../../js/core/api/api-shape.js';
import { getAllPhaseIds, getPhaseIds } from '../../../js/core/cycles/cycles.js';

const DEFS = [
  { id: 'worksheet', phase: 'data', group: 'collect' },
  { id: 'five-why',  phase: 'define', cycles: { dmaic: { phase: 'define' } } },
  { id: 'regression', phase: 'analyze', cycles: { dmaic: { phase: 'analyze', allowedPhases: ['measure'] } } },
  { id: 'kano', phase: 'define', cycles: { dmadv: { phase: 'define' } } },   // keine dmaic-Zuordnung
];

// Das Test-`t` liefert für unbekannte Schlüssel `undefined`, nie den
// Schlüssel selbst — ein fehlender i18n-Schlüssel in der Implementierung
// muss den Test rot machen, nicht lautlos "bestehen".
const I18N_TABLE = {
  'modules.worksheet.name': 'Datensammlung',
  'modules.worksheet.description': 'Tabellarische Datenerfassung',
  'modules.five-why.name': '5-Why Analyse',
  'modules.five-why.description': 'Ursachenanalyse mit verzweigten Fragepfaden',
  'modules.five-why.whenToUse': 'Wenn ein Einzelvorfall bis zur Wurzel verfolgt werden soll.',
  'modules.regression.name': 'Regression',
  'modules.regression.description': 'Zusammenhang zweier Größen',
  'modules.kano.name': 'Kano',
  'modules.kano.description': 'Kundenanforderungen klassifizieren',
  'api.errors.unknownSection': 'Modul "{module}" hat keinen Handbuchabschnitt "{section}".',
  'api.errors.unknownModule': 'Modul "{module}" gibt es nicht.',
  'modules.worksheet.actions.importCsv.help': 'Ersetzt den Inhalt des aktiven Blatts durch die übergebenen CSV-Daten.',
  'modules.worksheet.actions.importCsv.params.csv': 'Der vollständige CSV-Text, inklusive Kopfzeile, falls vorhanden.',
  'modules.worksheet.fields.rows.help': 'Die Datenzeilen des aktiven Blatts, in Spaltenreihenfolge.',
  // Die geteilten Schlüssel des `read()`-Mixins: der Code ist zentral, der
  // Text war es nicht — ohne diesen Rückfall müsste jedes Modul dieselben
  // zwei Strings in beide Sprachdateien kopieren.
  'modules.board.asyncTasks.compute.help': 'Rechnet.',
  'modules.board.asyncTasks.compute.cancel.help': 'Bricht die Rechnung ab.',
  'modules.shared.actions.read.help': 'Liefert den vollständigen Lesezustand dieser Instanz.',
  'modules.shared.actions.read.params.options': 'Optionale Auswahl der Massenfelder und Zeilenbereiche.',
};

const I18N = {
  getLanguage: () => 'de',
  // `exists` muss dieselbe Tabelle spiegeln wie `t` — eine Aufzählung der
  // Schlüsselformen würde die neuen Hilfeschlüssel nie erfassen und die
  // Fälle unten lautlos nichts prüfen lassen.
  exists: (key) => key === 'modules.five-why.whenToUse'
    || (key.startsWith('modules.shared.')
      && Object.prototype.hasOwnProperty.call(I18N_TABLE, key))
    || /^modules\.(worksheet|five-why|regression|kano)\.(name|description)$/.test(key)
    || (/^modules\.[a-z0-9-]+\./.test(key)
      && Object.prototype.hasOwnProperty.call(I18N_TABLE, key)),
  t: (key, params) => {
    if (!Object.prototype.hasOwnProperty.call(I18N_TABLE, key)) return undefined;
    let out = I18N_TABLE[key];
    if (params) for (const [k, v] of Object.entries(params)) out = out.replace(`{${k}}`, String(v));
    return out;
  },
};

const REGISTRY = {
  'worksheet':  { available: true, actions: { read: { params: [{ name: 'options', type: 'object', optional: true, help: 'JSDoc-Prosa zu options' }], returns: 'object', help: 'Liest alles' }, importCsv: { params: [{ name: 'csv', type: 'string', optional: false, help: 'CSV-Text' }], returns: 'boolean', help: '' } }, fields: { rows: { type: 'any[][]', help: 'Zeilen', bulk: true, derived: true } } },
  'five-why':   { available: false, actions: {}, fields: { problem: { type: 'string', help: 'Problemstellung', bulk: false } } },
  'regression': { available: false, actions: {}, fields: {} },
  'board':      { available: true, actions: { compute: { target: 'asyncTask', task: 'compute', op: 'start', params: [], returns: 'any', help: '', helpKey: 'asyncTasks.compute.help' }, 'compute.cancel': { target: 'asyncTask', task: 'compute', op: 'cancel', params: [], returns: '{ cancelled: boolean }', help: '', helpKey: 'asyncTasks.compute.cancel.help' } }, fields: {}, asyncTasks: [{ name: 'compute', auto: false, params: [] }] },
  'hist':       { available: true, actions: {}, fields: { datasets: { type: 'any[]', help: '', bulk: false, rules: ['datasets', 'multi'], slots: { valueRef: ['columnRef', 'required'] } } } },
  'kano':       { available: false, actions: {}, fields: {} },
};

function makeRegistry() {
  return {
    getAll: () => DEFS,
    get: (id) => DEFS.find(d => d.id === id),
    getActiveCycle: () => 'dmaic',
  };
}

function makeStateManager(phases) {
  return { get: (path) => (path === 'phases' ? phases : path.startsWith('phases.') ? phases[path.slice(7)] : undefined) };
}

const PHASES = {
  data:   [{ instanceId: 'ws-1', moduleId: 'worksheet', order: 0, state: {} }],
  define: [{ instanceId: 'fw-1', moduleId: 'five-why', order: 0, state: {}, customName: 'Lagerausfall' }],
  analyze: [],
  extras: [],
};

suite('api catalog — allowed phases', () => {
  test('a data module is only allowed in the data area', () => {
    assertDeepEqual(allowedPhasesFor(DEFS[0], 'dmaic'), ['data']);
  });

  test('a cycle-mapped module allows its primary phase first', () => {
    assertDeepEqual(allowedPhasesFor(DEFS[1], 'dmaic'), ['define']);
  });

  test('allowedPhases are appended after the primary phase', () => {
    assertDeepEqual(allowedPhasesFor(DEFS[2], 'dmaic'), ['analyze', 'measure']);
  });

  test('a module without a mapping for the active cycle lands in extras', () => {
    assertDeepEqual(allowedPhasesFor(DEFS[3], 'dmaic'), ['extras']);
  });
});

suite('api catalog — module catalog', () => {
  test('lists ALL modules, not just released ones', () => {
    const catalog = buildCatalog({ moduleRegistry: makeRegistry(), i18n: I18N, registry: REGISTRY });
    assertDeepEqual(catalog.map(m => m.id), ['worksheet', 'five-why', 'regression', 'kano']);
  });

  test('available mirrors the generated registry', () => {
    const catalog = buildCatalog({ moduleRegistry: makeRegistry(), i18n: I18N, registry: REGISTRY });
    assertEqual(catalog.find(m => m.id === 'worksheet').available, true);
    assertEqual(catalog.find(m => m.id === 'five-why').available, false);
  });

  test('whenToUse prefers the dedicated key', () => {
    const catalog = buildCatalog({ moduleRegistry: makeRegistry(), i18n: I18N, registry: REGISTRY });
    assertEqual(catalog.find(m => m.id === 'five-why').whenToUse,
      'Wenn ein Einzelvorfall bis zur Wurzel verfolgt werden soll.');
  });

  test('whenToUse falls back to the existing description', () => {
    const catalog = buildCatalog({ moduleRegistry: makeRegistry(), i18n: I18N, registry: REGISTRY });
    assertEqual(catalog.find(m => m.id === 'worksheet').whenToUse, 'Tabellarische Datenerfassung');
  });

  test('a module missing from the registry is listed as unavailable, not dropped', () => {
    const catalog = buildCatalog({ moduleRegistry: makeRegistry(), i18n: I18N, registry: {} });
    assertEqual(catalog.length, 4);
    assertTrue(catalog.every(m => m.available === false));
  });
});

suite('api catalog — instance list', () => {
  test('is flat across all phases and carries type, name and phase', () => {
    const list = buildInstanceList({ stateManager: makeStateManager(PHASES), i18n: I18N });
    assertDeepEqual(list, [
      { id: 'ws-1', module: 'worksheet', name: 'Datensammlung', phase: 'data' },
      { id: 'fw-1', module: 'five-why', name: 'Lagerausfall', phase: 'define' },
    ]);
  });

  test('an empty project yields an empty list, not null', () => {
    assertDeepEqual(buildInstanceList({ stateManager: makeStateManager({}), i18n: I18N }), []);
  });
});

suite('api catalog — validator world', () => {
  test('the world has exactly the shape validateBatch consumes', () => {
    const world = buildWorld({ moduleRegistry: makeRegistry(), stateManager: makeStateManager(PHASES), i18n: I18N, registry: REGISTRY });
    assertEqual(typeof world.t, 'function');
    assertDeepEqual(world.phases, getAllPhaseIds('dmaic'));
    assertDeepEqual(world.modules.get('regression').allowedPhases, ['analyze', 'measure']);
    assertDeepEqual(world.instances.get('fw-1'), { module: 'five-why', phase: 'define' });
  });

  test('methods is null for a module without the release and a list for a released one', () => {
    const world = buildWorld({ moduleRegistry: makeRegistry(), stateManager: makeStateManager(PHASES), i18n: I18N, registry: REGISTRY });
    assertEqual(world.modules.get('five-why').methods, null);
    assertDeepEqual(world.modules.get('worksheet').methods.sort(), ['importCsv', 'read']);
  });

  // Review-Befund I1: die Singleton-Regel wird aus `def.singleton` an GENAU
  // dieser einen Stelle gelesen (`isSingleton`) und von Prüfer und
  // Ops-Verteidigung gemeinsam benutzt — nicht ein zweites Mal buchstabiert.
  test('the world carries the singleton flag of each module', () => {
    const world = buildWorld({ moduleRegistry: makeRegistry(), stateManager: makeStateManager(PHASES), i18n: I18N, registry: REGISTRY });
    assertEqual(world.modules.get('five-why').singleton, false);
    assertEqual(world.modules.get('worksheet').singleton, false);
  });

  // world.phases muss die Phasen-IDs des AKTIVEN
  // ZYKLUS tragen, nicht die bislang im Projektzustand befüllten Schlüssel —
  // sonst lehnt validateBatch jede Aktion mit `phase` fälschlich ab, sobald
  // eine Phase noch keine Instanz hat (z. B. ein frisches Projekt).
  test('phases come from the active cycle, not from already-touched state', () => {
    const world = buildWorld({ moduleRegistry: makeRegistry(), stateManager: makeStateManager({}), i18n: I18N, registry: REGISTRY });
    assertDeepEqual(world.phases, getAllPhaseIds('dmaic'));
    assertTrue(world.phases.length > 0);
  });

  test('buildWorld names the runs declared read-only', () => {
    const worldOf = (mark) => buildWorld({
      moduleRegistry: makeRegistry(), stateManager: makeStateManager(PHASES), i18n: I18N,
      registry: { ...REGISTRY, worksheet: { ...REGISTRY.worksheet, actions: { ...REGISTRY.worksheet.actions, ...REGISTRY.board.actions, compute: { ...REGISTRY.board.actions.compute, ...mark } } } },
    });
    assertDeepEqual(worldOf({ readOnly: true }).modules.get('worksheet').readOnlyMethods, ['compute']);
    assertDeepEqual(worldOf({}).modules.get('worksheet').readOnlyMethods, []);
  });

  test('buildWorld carries the completed flag of the project', () => {
    const world = buildWorld({
      moduleRegistry: makeRegistry(), stateManager: makeStateManager(PHASES), i18n: I18N,
      registry: REGISTRY, completed: true,
    });
    assertEqual(world.completed, true);
  });

  test('buildWorld defaults the completed flag to false when omitted', () => {
    const world = buildWorld({
      moduleRegistry: makeRegistry(), stateManager: makeStateManager(PHASES), i18n: I18N, registry: REGISTRY,
    });
    assertEqual(world.completed, false);
  });
});

suite('api catalog — module.describe', () => {
  const HELP = {
    moduleId: 'five-why',
    sections: {
      overview: { de: { title: 'Überblick', blocks: [{ type: 'paragraph', content: 'Die 5-Why-Methode …' }] },
                  en: { title: 'Overview', blocks: [] } },
      practice: { de: { title: 'Praxis', blocks: [] }, en: { title: 'Practice', blocks: [] } },
    },
  };
  const deps = { moduleRegistry: makeRegistry(), i18n: I18N, registry: REGISTRY, getHelp: async () => HELP };

  test('lists the handbook sections without their prose by default', async () => {
    const out = await describeModule(deps, 'five-why');
    assertDeepEqual(out.sections, [{ id: 'overview', title: 'Überblick' }, { id: 'practice', title: 'Praxis' }]);
    assertEqual(out.prose, null);
  });

  test('sections: [id] adds exactly that section’s blocks', async () => {
    const out = await describeModule(deps, 'five-why', ['overview']);
    assertDeepEqual(Object.keys(out.prose), ['overview']);
    assertEqual(out.prose.overview.blocks[0].content, 'Die 5-Why-Methode …');
  });

  test('describe nennt die asynchronen Abläufe mit Hilfe; ohne Tasks leer', async () => {
    const reg = { ...makeRegistry(), get: (id) => (id === 'board' ? { id: 'board', phase: 'analyze' } : DEFS.find(d => d.id === id)) };
    const out = await describeModule({ ...deps, moduleRegistry: reg }, 'board');
    assertEqual(out.actions[0].help, 'Rechnet.');
    assertDeepEqual(out.asyncTasks, [{ name: 'compute', auto: false, help: 'Rechnet.', params: [], keys: [] }]);
    const task = { ...REGISTRY.board.asyncTasks[0], keysOf: 'R', keys: { n: { type: 'number', help: 'Anzahl' } } };
    const keyed = await describeModule({ ...deps, moduleRegistry: reg, registry: { board: { ...REGISTRY.board, asyncTasks: [task] } } }, 'board');
    assertDeepEqual(keyed.asyncTasks[0].keys, [{ name: 'n', type: 'number', help: 'Anzahl', optional: false, keys: [] }]);
    assertDeepEqual((await describeModule(deps, 'five-why')).asyncTasks, []);
  });

  test('describe nennt die Hilfe der Abbruch-Aktion eines Tasks', async () => {
    const reg = { ...makeRegistry(), get: (id) => (id === 'board' ? { id: 'board', phase: 'analyze' } : DEFS.find(d => d.id === id)) };
    const out = await describeModule({ ...deps, moduleRegistry: reg }, 'board');
    const cancel = out.actions.find((a) => a.name === 'compute.cancel');
    assertEqual(cancel.help, 'Bricht die Rechnung ab.');
  });

  test('describe reicht die Spaltenslots einer Datensatzliste durch', async () => {
    const reg = { ...makeRegistry(), get: (id) => (id === 'hist' ? { id: 'hist', phase: 'analyze' } : DEFS.find(d => d.id === id)) };
    const out = await describeModule({ ...deps, moduleRegistry: reg }, 'hist');
    assertDeepEqual(out.fields[0].slots, { valueRef: ['columnRef', 'required'] });
  });

  test('describe: Phasenfeld und Phasenparameter nennen die Phasen des aktiven Zyklus', async () => {
    const registry = {
      ...REGISTRY,
      'cal': { available: true, actions: { addEvent: { params: [], returns: 'string', help: '', keysOf: 'Cmd', keysHelp: 'actions.addEvent.params', keys: { phase: { type: 'string', help: '', rules: ['phase'] } } } }, fields: { focus: { type: 'string', help: '', bulk: false, rules: ['phase'] } } },
    };
    const reg = (cycle) => ({ ...makeRegistry(), getActiveCycle: () => cycle, get: (id) => (id === 'cal' ? { id: 'cal', phase: 'define' } : DEFS.find(d => d.id === id)) });
    const dmaic = await describeModule({ ...deps, registry, moduleRegistry: reg('dmaic') }, 'cal');
    assertDeepEqual(dmaic.fields[0].rules, ['phase', 'phases:define,measure,analyze,improve,control']);
    assertDeepEqual(dmaic.actions[0].keys[0].rules, ['phase', 'phases:define,measure,analyze,improve,control']);
    const eightd = await describeModule({ ...deps, registry, moduleRegistry: reg('eightd') }, 'cal');
    assertDeepEqual(eightd.fields[0].rules, ['phase', 'phases:' + getPhaseIds('eightd').join(',')]);
  });

  test('describe reicht bulkKind eines Massenfelds durch', async () => {
    const registry = { ...REGISTRY, 'tree': { available: true, actions: {}, fields: { nodes: { type: 'object', help: '', bulk: true, bulkKind: 'tree' }, rows: { type: 'any[]', help: '', bulk: true, bulkKind: 'table' }, plain: { type: 'string', help: '', bulk: false } } } };
    const reg = { ...makeRegistry(), get: (id) => (id === 'tree' ? { id: 'tree', phase: 'define' } : DEFS.find(d => d.id === id)) };
    const out = await describeModule({ ...deps, registry, moduleRegistry: reg }, 'tree');
    assertEqual(out.fields[0].bulkKind, 'tree');
    assertEqual(out.fields[1].bulkKind, 'table');
    assertEqual('bulkKind' in out.fields[2], false);
  });

  test('module.describe mit unbekanntem Modul meldet unknown_module statt einer Leerbeschreibung', async () => {
    // Ein Name, den die Modulregistry nicht kennt, bekam eine leere
    // Pseudo-Beschreibung mit `phase: 'extras'` — eine Antwort ohne Fehler für
    // ein Modul, das es nicht gibt. Erreichbar nur über eine Referenz, weil
    // Prüfstufe 5 einen wörtlichen Modulnamen abfängt.
    const out = await describeModule(deps, 'gibt-es-nicht');
    assertEqual(out.ok, false);
    assertEqual(out.error, 'unknown_module');
    assertDeepEqual(out.available, ['worksheet', 'five-why', 'regression', 'kano']);
  });

  test('ein bekanntes, aber nicht freigegebenes Modul bleibt eine Beschreibung', async () => {
    // `available: false` heißt beschrieben, nicht steuerbar — das ist KEIN
    // Fehler und muss weiter durchkommen.
    const out = await describeModule(deps, 'regression');
    assertEqual(out.ok, undefined, 'eine Beschreibung trägt kein ok-Feld');
    assertEqual(out.available, false);
    assertEqual(out.module, 'regression');
    assertEqual(out.phase, 'analyze');
  });

  test('an unknown section id is reported with the valid ids', async () => {
    const out = await describeModule(deps, 'five-why', ['nope']);
    assertEqual(out.ok, false);
    assertEqual(out.error, 'unknown_section');
    assertDeepEqual(out.available, ['overview', 'practice']);
  });

  test('actions and fields come from the generated registry', async () => {
    const out = await describeModule(deps, 'worksheet');
    assertDeepEqual(out.actions.map(a => a.name).sort(), ['importCsv', 'read']);
    assertEqual(out.actions.find(a => a.name === 'importCsv').params[0].type, 'string');
    assertEqual(out.fields.find(f => f.name === 'rows').bulk, true);
  });

  test('i18n context help wins over the JSDoc prose, for actions and their params', async () => {
    const out = await describeModule(deps, 'worksheet');
    const action = out.actions.find(a => a.name === 'importCsv');
    assertEqual(action.help, 'Ersetzt den Inhalt des aktiven Blatts durch die übergebenen CSV-Daten.');
    assertEqual(action.params[0].help, 'Der vollständige CSV-Text, inklusive Kopfzeile, falls vorhanden.');
  });

  test('a declared read surface is marked derived, a Model-derived one is not', async () => {
    // Der Extraktor erzeugt `derived: true` an jedem Feld, das aus einem
    // `@typedef {object} ApiRead` stammt. Ohne dieses Durchreichen kann ein
    // API-Client eine erklärte Lesefläche nicht von der persistierten Model-Form
    // unterscheiden — und die Marke wäre erzeugt, aber von niemandem gelesen.
    const declared = await describeModule(deps, 'worksheet');
    assertEqual(declared.fields.find(f => f.name === 'rows').derived, true);
    const modelDerived = await describeModule(deps, 'five-why');
    assertEqual(modelDerived.fields.find(f => f.name === 'problem').derived, false);
  });

  test('ein generischer Setter beschreibt jeden Schlüssel einzeln — i18n vor JSDoc', async () => {
    // `setParam(key, value)` bündelt viele Eingaben. Die Registry trägt die
    // erklärte Schlüsselfläche (`keys`), und describe gibt je Schlüssel Typ
    // und Satz heraus — derselbe Satz, den die Oberfläche am Label zeigt.
    const registry = { ...REGISTRY, worksheet: { ...REGISTRY.worksheet, actions: {
      ...REGISTRY.worksheet.actions,
      setParam: {
        params: [{ name: 'key', type: "'alpha'|'k1'", optional: false, help: 'welcher' },
                 { name: 'value', type: 'string', optional: false, help: 'der Wert' }],
        returns: 'void', help: 'Setzt einen Parameter.',
        keysOf: 'Params',
        keys: { alpha: { type: 'string', help: 'JSDoc alpha' }, k1: { type: "'0.2'|'0.1'", help: 'JSDoc k1' } },
      },
    } } };
    const table = { ...I18N_TABLE, 'modules.worksheet.types.Params.alpha': 'Das Signifikanzniveau.' };
    const i18n = { ...I18N,
      exists: (key) => I18N.exists(key) || key === 'modules.worksheet.types.Params.alpha',
      t: (key, params) => (key in table ? table[key] : I18N.t(key, params)) };
    const out = await describeModule({ ...deps, registry, i18n }, 'worksheet');
    const action = out.actions.find(a => a.name === 'setParam');
    assertDeepEqual(action.keys, [
      { name: 'alpha', type: 'string', help: 'Das Signifikanzniveau.', optional: false, keys: [] },
      { name: 'k1', type: "'0.2'|'0.1'", help: 'JSDoc k1', optional: false, keys: [] },
    ]);
    // Eine verlässliche Form statt „mal da, mal nicht": die Vertragsform
    // (`OPS['module.describe'].result`) nennt `keys` an jeder Aktion.
    assertDeepEqual(out.actions.find(a => a.name === 'importCsv').keys, [],
      'eine Aktion ohne Schlüsselfläche trägt eine leere keys-Liste');
  });

  test('ein Ergebnisfeld beschreibt jede Kennzahl, verschachtelte Typedefs eingeschlossen', async () => {
    // Derselbe Satz je Typedef-Property (`types.<Typedef>.<property>`), egal
    // ob die Typedef an einem Setter oder an einem Lesefeld hängt.
    const registry = { ...REGISTRY, worksheet: { ...REGISTRY.worksheet, fields: {
      ...REGISTRY.worksheet.fields,
      result: {
        type: 'Result|null', help: 'das Ergebnis', bulk: false, derived: true, keysOf: 'Result',
        keys: {
          Cg: { type: 'number|null', help: 'JSDoc Cg' },
          biasTest: { type: 'BiasTest', help: 'JSDoc Test', keysOf: 'BiasTest',
            keys: { p: { type: 'number|null', help: 'JSDoc p' } } },
        },
      },
    } } };
    const table = { ...I18N_TABLE,
      'modules.worksheet.types.Result.Cg': 'Die Fähigkeit des Messsystems.',
      'modules.worksheet.types.BiasTest.p': 'Der p-Wert des Bias-Tests.' };
    const i18n = { ...I18N,
      exists: (key) => I18N.exists(key) || key.startsWith('modules.worksheet.types.') && key in table,
      t: (key, params) => (key in table ? table[key] : I18N.t(key, params)) };
    const out = await describeModule({ ...deps, registry, i18n }, 'worksheet');
    const result = out.fields.find(f => f.name === 'result');
    assertDeepEqual(result.keys, [
      { name: 'Cg', type: 'number|null', help: 'Die Fähigkeit des Messsystems.', optional: false, keys: [] },
      { name: 'biasTest', type: 'BiasTest', help: 'JSDoc Test', optional: false,
        keys: [{ name: 'p', type: 'number|null', help: 'Der p-Wert des Bias-Tests.', optional: false, keys: [] }] },
    ]);
    assertDeepEqual(out.fields.find(f => f.name === 'rows').keys, []);
  });

  test('eine optionale Kennzahl trägt optional: true, alle anderen optional: false', async () => {
    const registry = { ...REGISTRY, worksheet: { ...REGISTRY.worksheet, fields: {
      ...REGISTRY.worksheet.fields,
      result: {
        type: 'Result|null', help: 'das Ergebnis', bulk: false, derived: true, keysOf: 'Result',
        keys: {
          Cg: { type: 'number', help: 'JSDoc Cg' },
          Cgk: { type: 'number', help: 'JSDoc Cgk', optional: true },
        },
      },
    } } };
    const out = await describeModule({ ...deps, registry }, 'worksheet');
    const keys = out.fields.find(f => f.name === 'result').keys;
    assertDeepEqual(keys.map(k => [k.name, k.optional]), [['Cg', false], ['Cgk', true]]);
  });

  test('die Vertragsform von module.describe nennt keys an Aktionen, Feldern und Schlüsseln', () => {
    // Der API-Client liest diese Form beim ersten interact() — und der Prüfer
    // lässt eine Referenz nur durch, wenn ihr Pfad in ihr steht.
    const shape = OPS['module.describe'].result;
    for (const path of ['actions.0.keys.0.help', 'fields.0.keys.0.type', 'fields.0.keys.0.keys', 'fields.0.keys.0.optional']) {
      assertEqual(pathExistsInShape(shape, path).ok, true, `${path} fehlt in der Vertragsform`);
    }
  });

  test('i18n context help wins over the JSDoc prose for fields', async () => {
    const out = await describeModule(deps, 'worksheet');
    assertEqual(out.fields.find(f => f.name === 'rows').help,
      'Die Datenzeilen des aktiven Blatts, in Spaltenreihenfolge.');
  });

  test('the shared read key covers a module that carries no read key of its own', async () => {
    // `worksheet` hat keinen eigenen `actions.read.*`-Schlüssel. Ohne diesen
    // Rückfall bekäme der API-Client die englische JSDoc-Prosa („Liest alles") —
    // und jedes der 72 Module müsste denselben Text kopieren.
    const out = await describeModule(deps, 'worksheet');
    const read = out.actions.find(a => a.name === 'read');
    assertEqual(read.help, 'Liefert den vollständigen Lesezustand dieser Instanz.');
    assertEqual(read.params[0].help, 'Optionale Auswahl der Massenfelder und Zeilenbereiche.');
  });

  test('a module-specific read key still wins over the shared one', async () => {
    const own = 'modules.worksheet.actions.read.help';
    const i18n = {
      ...I18N,
      exists: (key) => key === own || I18N.exists(key),
      t: (key, params) => (key === own ? 'Liest Blätter, Zeilen und die aktive Auswahl.' : I18N.t(key, params)),
    };
    const out = await describeModule({ ...deps, i18n }, 'worksheet');
    assertEqual(out.actions.find(a => a.name === 'read').help,
      'Liest Blätter, Zeilen und die aktive Auswahl.');
  });

  test('without any key the JSDoc prose is still the last resort', async () => {
    const i18n = {
      ...I18N,
      exists: (key) => (key.startsWith('modules.shared.') ? false : I18N.exists(key)),
    };
    const out = await describeModule({ ...deps, i18n }, 'worksheet');
    assertEqual(out.actions.find(a => a.name === 'read').help, 'Liest alles');
  });

  test('a module without a handbook describes with an empty section list', async () => {
    const out = await describeModule({ ...deps, getHelp: async () => null }, 'worksheet');
    assertDeepEqual(out.sections, []);
    assertEqual(out.prose, null);
  });
});

suite('api catalog — module.describe nennt die Invarianten als notes', () => {
  const TEXTS = {
    de: { 'modules.five-why.invariants.limitsOrder': 'USG muss kleiner als OSG sein' },
    en: { 'modules.five-why.invariants.limitsOrder': 'LSL must be less than USL' },
  };
  function i18nIn(lang) {
    return { ...I18N,
      getLanguage: () => lang,
      exists: (key) => key in TEXTS[lang] || I18N.exists(key),
      t: (key, params) => (key in TEXTS[lang] ? TEXTS[lang][key] : I18N.t(key, params)) };
  }
  const registry = { ...REGISTRY, 'five-why': { ...REGISTRY['five-why'], invariants: ['limitsOrder', 'ohneText'] } };
  const deps = { moduleRegistry: makeRegistry(), registry, getHelp: async () => null };

  test('notes trägt den Text je Invariante; ein Name ohne Text fällt weg', async () => {
    const out = await describeModule({ ...deps, i18n: i18nIn('de') }, 'five-why');
    assertDeepEqual(out.notes, ['USG muss kleiner als OSG sein']);
  });

  test('notes folgt der Sprache', async () => {
    const out = await describeModule({ ...deps, i18n: i18nIn('en') }, 'five-why');
    assertDeepEqual(out.notes, ['LSL must be less than USL']);
  });

  test('ohne Invarianten ist notes leer', async () => {
    const out = await describeModule({ ...deps, i18n: I18N }, 'worksheet');
    assertDeepEqual(out.notes, []);
  });
});

suite('api catalog — isSingleton', () => {
  test('true only for an explicit singleton flag', () => {
    assertEqual(isSingleton({ id: 'project-charter', singleton: true }), true);
    assertEqual(isSingleton({ id: 'five-why' }), false);
    assertEqual(isSingleton({ id: 'five-why', singleton: false }), false);
  });

  test('a missing definition is not a singleton', () => {
    assertEqual(isSingleton(null), false);
    assertEqual(isSingleton(undefined), false);
  });
});
