/**
 * D.Mike — `DmaicTiles._canAdd` ist nur noch ein Durchreicher auf
 * `canAddInstance` (`js/core/router/instance-ops.js`). Diese Zusicherungen
 * halten fest, dass die Kachel keine eigene Phasenregel mehr mitbringt:
 * dasselbe `def`/`phase`-Paar bekommt dieselbe Antwort wie die API.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { DmaicTiles } from '../../js/ui/dmaic-tiles.js';
import { DEFAULT_CYCLE, getAllPhaseIds } from '../../js/core/cycles/cycles.js';

/**
 * Eine Kachelleiste mit einem Zustands-Double, das echte Phaseninhalte führt.
 * @param {object} [options]
 * @param {string} [options.cycleId]
 * @param {Record<string, object[]>} [options.phases]
 * @param {boolean} [options.completed]
 * @param {object[]} [options.modules]  Definitionen, die das Anlegemenü anbietet
 * @returns {{ tiles: DmaicTiles, container: HTMLElement }}
 */
function makeTiles({ cycleId = 'dmaic', phases = {}, completed = false, modules = [] } = {}) {
  const stateManager = {
    get: (key) => {
      if (key === 'projectMeta.cycle') return cycleId;
      if (key === 'phases') return phases;
      const m = /^phases\.(.+)$/.exec(key);
      return m ? phases[m[1]] : null;
    },
    getProjectCycle: () => cycleId,
    isCompleted: () => completed,
  };
  const container = document.createElement('div');
  const tiles = new DmaicTiles(container, {
    eventBus: { on: () => {}, emit: () => {} },
    stateManager,
    i18n: { t: (k) => k, getLanguage: () => 'de' },
    moduleRegistry: {
      getAll: () => modules,
      setActiveCycle: () => {},
      get: (id) => modules.find(m => m.id === id) ?? null,
      getByCycleAndPhase: (_cycle, phaseId) => modules.filter(m => m.menuPhase === phaseId),
    },
  });
  return { tiles, container };
}

suite('DmaicTiles._canAdd', () => {
  test('ein Modul ohne Zyklus-Zuordnung darf nicht in eine Methodik-Phase', () => {
    // Das Modul trägt `phase: 'improve'`, hat aber keine `cycles.dmaic`-
    // Zuordnung: das Anlegemenü führt es nur unter `extras`. Die alte Fassung
    // ließ ohne `allowedPhases` jede Phase durch und sagte hier `ok`.
    const { tiles } = makeTiles();
    const def = { id: 'only-eightd', phase: 'improve', cycles: { eightd: { phase: 'corrective' } } };

    const check = tiles._canAdd(def, 'improve');

    assertEqual(check.ok, false);
    assertEqual(check.reason, 'wrongPhase');
    assertDeepEqual(check.allowedPhases, ['extras']);
  });

  test('dasselbe Modul darf in die Extras-Kachel', () => {
    const { tiles } = makeTiles();
    const def = { id: 'only-eightd', phase: 'improve', cycles: { eightd: { phase: 'corrective' } } };

    assertEqual(tiles._canAdd(def, 'extras').ok, true);
  });

  test('die Zusatzphasen der Zuordnung bleiben erlaubt', () => {
    const { tiles } = makeTiles();
    const def = { id: 'ishikawa', phase: 'analyze',
                  cycles: { dmaic: { phase: 'analyze', allowedPhases: ['measure'] } } };

    assertEqual(tiles._canAdd(def, 'analyze').ok, true);
    assertEqual(tiles._canAdd(def, 'measure').ok, true);
    assertEqual(tiles._canAdd(def, 'control').reason, 'wrongPhase');
  });

  test('ein Singleton wird abgewiesen, sobald es irgendwo im Projekt liegt', () => {
    const { tiles } = makeTiles({ phases: { define: [{ instanceId: 'a1', moduleId: 'project-charter' }] } });
    const def = { id: 'project-charter', phase: 'define', singleton: true,
                  cycles: { dmaic: { phase: 'define' } } };

    assertEqual(tiles._canAdd(def, 'define').reason, 'singleton');
  });

  test('im abgeschlossenen Projekt wird gar nichts mehr angelegt', () => {
    const { tiles } = makeTiles({ completed: true });
    const def = { id: 'sipoc', phase: 'define', cycles: { dmaic: { phase: 'define' } } };

    const check = tiles._canAdd(def, 'define');

    assertEqual(check.ok, false);
    assertEqual(check.reason, 'completed');
  });

  test('eine unbekannte Zyklus-Kennung nimmt den Vorgabezyklus, statt das Menü zu sprengen', () => {
    // `projectMeta.cycle` kommt aus gespeicherten oder eingelesenen Projekt-
    // daten und kann einen Zyklus nennen, den es nicht gibt. `canAddInstance`
    // wirft bei einer unbekannten Kennung — gerufen wird es aber in der
    // Schleife, die das Anlegemenü baut. Also degradiert diese Oberfläche wie
    // `getCycle()`: Vorgabezyklus, Menü steht.
    const def = { id: 'sipoc', phase: 'define', menuPhase: 'define',
                  cycles: { dmaic: { phase: 'define' } } };
    const { tiles, container } = makeTiles({ cycleId: 'nicht-existent', modules: [def] });

    tiles.render();

    const rendered = [...container.querySelectorAll('.dmaic-tile')].map(t => t.dataset.phase);
    assertDeepEqual(rendered, getAllPhaseIds(DEFAULT_CYCLE), 'Kacheln des Vorgabezyklus');

    const tile = container.querySelector('.dmaic-tile[data-phase="define"]');
    tiles._showMenu('define', tile);
    const items = [...tile.querySelectorAll('.dmaic-tile__dropdown-item')];
    assertEqual(items.length, 1, 'das Menü ist gebaut worden');
    assertEqual(items[0].disabled, false, 'der Eintrag ist anklickbar');
    tiles._closeMenu();
  });
});

/**
 * Tiles whose state double records writes and whose bus records events —
 * for the fallback creation path `_addModule` (no router wired).
 * @param {object} [options]
 * @param {Record<string, object[]>} [options.phases]
 * @param {boolean} [options.completed]
 * @param {object[]} [options.modules]
 */
function makeWritableTiles({ phases = {}, completed = false, modules = [] } = {}) {
  const emitted = [];
  const stateManager = {
    get: (key) => {
      if (key === 'projectMeta.cycle') return 'dmaic';
      if (key === 'phases') return phases;
      const m = /^phases\.(.+)$/.exec(key);
      return m ? phases[m[1]] : null;
    },
    set: (key, val) => {
      const m = /^phases\.(.+)$/.exec(key);
      if (m) phases[m[1]] = val;
    },
    getProjectCycle: () => 'dmaic',
    isCompleted: () => completed,
  };
  const tiles = new DmaicTiles(document.createElement('div'), {
    eventBus: { on: () => {}, emit: (name, payload) => emitted.push({ name, payload }) },
    stateManager,
    i18n: { t: (k) => k, getLanguage: () => 'de' },
    moduleRegistry: {
      getAll: () => modules,
      setActiveCycle: () => {},
      getActiveCycle: () => 'dmaic',
      get: (id) => modules.find(m => m.id === id) ?? null,
      getByCycleAndPhase: () => [],
    },
  });
  return { tiles, emitted, phases, stateManager };
}

suite('DmaicTiles._addModule', () => {
  const ishikawa = { id: 'ishikawa', phase: 'analyze',
                     cycles: { dmaic: { phase: 'analyze', allowedPhases: ['measure'] } } };
  const charter = { id: 'project-charter', phase: 'define', singleton: true,
                    cycles: { dmaic: { phase: 'define' } } };

  test('creates the instance in the given phase and announces it', () => {
    const { tiles, emitted, phases } = makeWritableTiles({ modules: [ishikawa] });

    tiles._addModule('ishikawa', 'measure');

    assertEqual(phases.measure.length, 1, 'the menu phase, not the default phase');
    const added = emitted.filter(e => e.name === 'module:added');
    assertEqual(added.length, 1);
    assertEqual(added[0].payload.phase, 'measure');
    assertEqual(added[0].payload.instanceId, phases.measure[0].instanceId);
  });

  test('completed project: nothing written, nothing announced, no throw', () => {
    const { tiles, emitted, phases } = makeWritableTiles({ modules: [ishikawa], completed: true });

    tiles._addModule('ishikawa', 'analyze');

    assertEqual(phases.analyze, undefined);
    assertEqual(emitted.length, 0);
  });

  test('existing singleton: no second instance', () => {
    const { tiles, emitted, phases } = makeWritableTiles({
      modules: [charter], phases: { define: [{ instanceId: 'c1', moduleId: 'project-charter' }] },
    });

    tiles._addModule('project-charter', 'define');

    assertEqual(phases.define.length, 1);
    assertEqual(emitted.length, 0);
  });

  test('unknown module: nothing written', () => {
    const { tiles, emitted, phases } = makeWritableTiles();

    tiles._addModule('does-not-exist', 'define');

    assertEqual(phases.define, undefined);
    assertEqual(emitted.length, 0);
  });

  test('an unexpected error is no refusal and is not swallowed', () => {
    const { tiles, stateManager } = makeWritableTiles({ modules: [ishikawa] });
    stateManager.set = () => { throw new Error('storage broke'); };

    let thrown = null;
    try { tiles._addModule('ishikawa', 'analyze'); } catch (err) { thrown = err; }

    assertEqual(thrown?.message, 'storage broke');
  });
});

suite('DmaicTiles phase menu', () => {
  const mod = (id, group, main, allowed) => ({ id, group, phase: main, cycles: { dmaic: { phase: main, ...(allowed ? { allowedPhases: allowed } : {}) } } });

  test('groups of the phase\'s own modules come first, then additional ones; own before additional inside a group', () => {
    const { tiles } = makeTiles();
    const list = [
      mod('todo', 'team', 'define', ['define', 'improve']),
      mod('chart', 'charts', 'control', ['improve']),
      mod('extra-plan', 'plan', 'measure', ['improve']),
      mod('doe', 'plan', 'improve'),
      mod('regression', 'evaluate', 'improve'),
      mod('loose', undefined, 'improve'),
    ];
    const out = tiles._groupModules(list, 'improve').map((e) => (e.divider ? `[${e.divider}]` : e.id));
    assertDeepEqual(out, ['[plan]', 'doe', 'extra-plan', '[evaluate]', 'regression', '[team]', 'todo', '[charts]', 'chart', '[other]', 'loose']);
  });

  test('a click creates in the phase the menu was opened in', () => {
    const def = { ...mod('todo', 'team', 'define', ['define', 'improve']), menuPhase: 'improve' };
    const { tiles, container } = makeTiles({ modules: [def] });
    const routes = [];
    tiles._router = { navigate: (r) => routes.push(r) };
    tiles._stateManager.getActiveProjectId = () => 'p1';
    tiles.render();
    const tile = container.querySelector('.dmaic-tile[data-phase="improve"]');
    tiles._showMenu('improve', tile);
    /** @type {HTMLElement} */ (tile.querySelector('.dmaic-tile__dropdown-item')).click();
    assertDeepEqual(routes, [{ kind: 'module-new', projectId: 'p1', moduleType: 'todo', phaseId: 'improve' }]);
  });
});
