/**
 * D.Mike — Einstellungsabschnitt „API" (settings-api.js)
 *
 * Die Einwilligung ist in den Einstellungen sichtbar und
 * widerrufbar. Der Abschnitt lebt in einer eigenen, DOM-freien Datei, damit
 * sein Verhalten — insbesondere die Reaktivität — ohne Alpine testbar bleibt.
 *
 * Reaktivität: `stateManager.set()` emittiert für Pfade unter
 * `settings.` KEIN `data:changed` (core/state-manager.js), und createPage ruft
 * die Alpine-data()-Fabrik nur beim ersten Mount. Ein Schnappschuss beim Mount
 * würde eine spätere Erteilung also nie sehen. Deshalb hört der Abschnitt auf
 * `api:consent-changed`, das `grantConsent`/`revokeConsent` feuern.
 *
 * Importiert über den Barrel `core/api/index.js` — die dokumentierte Regel
 * „einziger erlaubter Einstieg von außerhalb `core/api/`". Der frühere
 * Direktimport aus `api-consent.js` und `api-registry.generated.js` sollte
 * Laufzeit, Ops und Katalog aus einem Settings-Chunk heraushalten; es gibt
 * aber keinen: `js/app.js` importiert `startup/index.js` statisch, das über
 * `startup/api-surface.js` den Barrel ohnehin in den Eager-Graph der Entry
 * zieht, und `js/pages/index.js` zieht `settings.js` ebenfalls statisch. Der
 * Direktimport sparte also null Byte (Review-Befund I5). Die echte
 * Bundle-Frage — API dynamisch nachladen, `API_COVERAGE` in eine
 * eigene kleine generierte Datei — steht in der Roadmap.
 */
import { readConsent, revokeConsent, API_COVERAGE } from '../../core/api/index.js';

/** Das Ereignis, über das sich der Einwilligungsstand ändert. */
export const CONSENT_CHANGED = 'api:consent-changed';

/**
 * Baut die Alpine-Daten des Abschnitts. Das Ergebnis wird in die data()-Fabrik
 * der Einstellungsseite gespreizt; `apiInit()` / `apiDestroy()` ruft deren
 * eigenes `init()` / `destroy()` auf (eine Alpine-Komponente hat nur je einen
 * Lebenszyklus-Haken).
 *
 * @param {object} deps
 * @param {object} deps.stateManager
 * @param {{ t: (key: string, params?: object) => string }} deps.i18n
 * @param {{ on: Function, off: Function }} deps.eventBus
 * @param {(message: string, kind?: string) => void} [deps.notify]
 * @returns {object} Alpine-Daten des Abschnitts
 */
export function apiSettingsData({ stateManager, i18n, eventBus, notify }) {
  return {
    apiTitle: i18n.t('api.settings.title'),
    apiHint: i18n.t('api.settings.hint'),
    apiRevokeLabel: i18n.t('api.settings.revoke'),
    apiCoverage: i18n.t('api.settings.coverage', API_COVERAGE),
    apiGranted: readConsent(stateManager).granted,

    /** @returns {string} Statuszeile passend zum aktuellen Stand */
    apiStatusText() {
      return this.apiGranted
        ? i18n.t('api.settings.statusGranted')
        : i18n.t('api.settings.statusDenied');
    },

    /** Widerruft die Einwilligung für dieses Browser-Profil. */
    revokeApiConsent() {
      revokeConsent(stateManager, eventBus);
      this.apiGranted = false;
      notify?.(i18n.t('api.settings.revoked'), 'success');
    },

    /** @type {Function|null} */
    _onApiConsent: null,

    /** Abonniert `api:consent-changed`; vom `init()` der Seite aufzurufen. */
    apiInit() {
      // Beim Re-Init (Sprachwechsel) kann sich der Stand geändert haben.
      this.apiGranted = readConsent(stateManager).granted;
      this._onApiConsent = (payload) => {
        this.apiGranted = payload?.granted === true;
      };
      eventBus.on(CONSENT_CHANGED, this._onApiConsent);
    },

    /** Meldet das Abonnement ab; vom `destroy()` der Seite aufzurufen. */
    apiDestroy() {
      if (!this._onApiConsent) return;
      eventBus.off(CONSENT_CHANGED, this._onApiConsent);
      this._onApiConsent = null;
    },
  };
}
