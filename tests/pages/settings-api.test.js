/**
 * Tests für den Einstellungsabschnitt „API" (pages/settings/settings-api.js).
 *
 * Kern ist die Reaktivität: Schreibzugriffe unter `settings.`
 * emittieren kein `data:changed`, und die Alpine-data()-Fabrik läuft nur beim
 * ersten Mount. Der Abschnitt muss deshalb auf `api:consent-changed` hören.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { apiSettingsData } from '../../js/pages/settings/settings-api.js';
import { CONSENT_PATH, grantConsent, readConsent } from '../../js/core/api/api-consent.js';
import { API_COVERAGE } from '../../js/core/api/api-registry.generated.js';

/** Minimaler stateManager: nur get/set auf flachen Pfaden. */
function fakeState(initial = {}) {
  const store = { ...initial };
  return {
    store,
    get(path) { return store[path]; },
    set(path, value) { store[path] = value; },
  };
}

/** Minimaler eventBus mit on/off/emit (Set-Semantik wie core/event-bus.js). */
function fakeBus() {
  const map = new Map();
  return {
    map,
    on(ev, cb) { if (!map.has(ev)) map.set(ev, new Set()); map.get(ev).add(cb); },
    off(ev, cb) { map.get(ev)?.delete(cb); },
    emit(ev, ...args) { map.get(ev)?.forEach(cb => cb(...args)); },
    count(ev) { return map.get(ev)?.size ?? 0; },
  };
}

const i18n = { t: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key) };

/** @param {object} [opts] */
function build(opts = {}) {
  const stateManager = opts.stateManager ?? fakeState();
  const eventBus = opts.eventBus ?? fakeBus();
  const notified = [];
  const data = apiSettingsData({
    stateManager,
    i18n,
    eventBus,
    notify: (msg, kind) => notified.push([msg, kind]),
  });
  return { data, stateManager, eventBus, notified };
}

suite('settings api section', () => {
  test('ohne Einwilligung ist apiGranted false und der Status "nicht erteilt"', () => {
    const { data } = build();
    assertEqual(data.apiGranted, false);
    assertEqual(data.apiStatusText(), 'api.settings.statusDenied');
  });

  test('mit gespeicherter Einwilligung startet der Abschnitt auf "erlaubt"', () => {
    const stateManager = fakeState({ [CONSENT_PATH]: { granted: true, at: 'x', contract: 1 } });
    const { data } = build({ stateManager });
    assertEqual(data.apiGranted, true);
    assertEqual(data.apiStatusText(), 'api.settings.statusGranted');
  });

  test('die Abdeckung nennt freigegebene Module und Gesamtzahl aus der Registry', () => {
    const { data } = build();
    assertEqual(data.apiCoverage, `api.settings.coverage:${JSON.stringify(API_COVERAGE)}`);
  });

  test('die Beschriftungen kommen aus dem api.settings-Teilbaum', () => {
    const { data } = build();
    assertEqual(data.apiTitle, 'api.settings.title');
    assertEqual(data.apiHint, 'api.settings.hint');
    assertEqual(data.apiRevokeLabel, 'api.settings.revoke');
  });

  test('Widerruf löscht die Einwilligung, blendet den Knopf aus und meldet es', () => {
    const stateManager = fakeState({ [CONSENT_PATH]: { granted: true, at: 'x', contract: 1 } });
    const { data, notified } = build({ stateManager });
    data.revokeApiConsent();
    assertEqual(readConsent(stateManager).granted, false);
    assertEqual(data.apiGranted, false);
    assertDeepEqual(notified, [['api.settings.revoked', 'success']]);
  });

  // ── Reaktivität ───────────────────────────────────────────
  test('eine Erteilung nach dem Mount aktualisiert den Abschnitt', () => {
    const { data, stateManager, eventBus } = build();
    data.apiInit();
    assertEqual(data.apiGranted, false);
    grantConsent(stateManager, eventBus);        // feuert api:consent-changed
    assertEqual(data.apiGranted, true);
    assertEqual(data.apiStatusText(), 'api.settings.statusGranted');
  });

  test('ein Widerruf von außen aktualisiert den Abschnitt ebenfalls', () => {
    const stateManager = fakeState({ [CONSENT_PATH]: { granted: true, at: 'x', contract: 1 } });
    const { data, eventBus } = build({ stateManager });
    data.apiInit();
    eventBus.emit('api:consent-changed', { granted: false });
    assertEqual(data.apiGranted, false);
  });

  test('apiInit liest den Stand neu ein (Re-Init nach Sprachwechsel)', () => {
    const stateManager = fakeState();
    const { data } = build({ stateManager });
    stateManager.set(CONSENT_PATH, { granted: true, at: 'x', contract: 1 });
    data.apiInit();
    assertEqual(data.apiGranted, true);
  });

  test('der Abschnitt bietet kein Briefing mehr an — der API-Briefing lebt nur in interact()', () => {
    const { data } = build();
    assertEqual('openApiBriefing' in data, false);
    assertEqual('apiBriefingLabel' in data, false);
  });

  test('apiDestroy meldet das Abonnement ab — kein doppelter Listener nach Re-Mount', () => {
    const { data, eventBus } = build();
    data.apiInit();
    assertEqual(eventBus.count('api:consent-changed'), 1);
    data.apiDestroy();
    assertEqual(eventBus.count('api:consent-changed'), 0);
    eventBus.emit('api:consent-changed', { granted: true });
    assertEqual(data.apiGranted, false);
  });
});
