/**
 * D.Mike — API, Stufe 1 (api-surface.js)
 *
 * Setzt `window.qprovement = { interact }`. Mehr nicht: kein Objektbaum aus
 * Modulfunktionen — der wäre nicht stapelbar, nicht entdeckbar und ein
 * zweiter Routingweg. Die Moduldetails stehen im Aktionskatalog, nicht im
 * Objektgraph.
 *
 * Dies ist die dokumentierte Ausnahme zur Konvention „keine globalen
 * Variablen": EIN Namensraum-Objekt, eingefroren, ohne DOM-Zugriff, jeder
 * Zugriff über den Kernel. Der Namensraum trägt den Produktnamen; `dmike`
 * ist intern und erscheint hier nicht.
 *
 * EINMALIG UND NICHT REENTRANT: `buildApiConsentDialog` hängt über
 * `core/create-dialog.js` einen `language:changed`-Listener an den eventBus.
 * Ein zweiter Lauf dieser Concern im selben Dokument hinterließe daher einen
 * zweiten Dialog samt zweitem Listener und überschriebe `window.qprovement`.
 * `startupTasks` läuft genau einmal pro Boot — darauf verlässt sich die
 * Datei bewusst, statt eine Wiedereintrittssperre zu bauen.
 *
 * Stufe 2 (App als eigener Harness) ersetzt diese Datei durch einen
 * HTTP-Client am DEMSELBEN Runtime — Aktionskatalog, Prüfer,
 * Referenzauflösung, Fehlerformen und Registry werden unverändert geerbt.
 */
import Alpine from '@alpinejs/csp';
import { createStartup } from '../core/create-startup.js';
import { createApiRuntime, createConsentGate, API_REGISTRY } from '../core/api/index.js';
import { createApiHost } from '../ui/api-host.js';
import { buildApiConsentDialog, openApiConsent } from '../dialogs/api-consent/api-consent.js';
import { exportAllProjects } from '../core/export-all.js';
import { getModuleHelp } from '../core/help-registry.js';
import { VERSION } from '../core/version.js';

export default createStartup({
  id: 'api-surface',

  run({ stateManager, moduleRegistry, eventBus, i18n, dialog, notify, workspace, router, instances, moduleResources, bindLocalApiClient }) {
    const consentDialog = buildApiConsentDialog({ i18n, eventBus });

    const consent = createConsentGate({
      stateManager,
      eventBus,
      t: (key, params) => i18n.t(key, params),
      // Partiell angewandt: das Tor ruft `openDialog()` ohne Argumente auf,
      // `openApiConsent` braucht Dialog-Service, i18n und Dialog.
      openDialog: () => openApiConsent(dialog, i18n, consentDialog, {
        projectName: stateManager.get('projectMeta.name') ?? '',
      }),
      // Beim Erteilen wird der Nutzer zum Projekt-Export aufgefordert. Das
      // ist die Sicherung über einzelne Stapel hinaus; einen gescheiterten
      // Stapel nimmt die Laufzeit selbst zurück (core/api/api-journal.js),
      // einen gelungenen nicht.
      promptExport: () => exportAllProjects({ stateManager, eventBus, i18n, notify }),
    });

    const host = createApiHost({
      stateManager, moduleRegistry, eventBus, router, workspace, notify, i18n, dialog, instances,
      nextTick: (cb) => Alpine.nextTick(cb),
    });

    const runtime = createApiRuntime({
      stateManager,
      moduleRegistry,
      i18n,
      registry: API_REGISTRY,
      getHelp: (id) => getModuleHelp(id, i18n.getLanguage()),
      consent,
      host,
      // Lesen und Schreiben ohne Ansichtswechsel (core/instances.js).
      instances,
      moduleResources,
      appVersion: VERSION,
    });

    // Module schicken Stapel über `ctx.instances.interact` mit gebundenem Aufrufer.
    workspace.setModuleInteract((stack, caller) => runtime.interactAsModule(stack, caller));
    // The example loader's leftover changes get the same toast (`ctx[EXAMPLE_CHANNEL]`).
    workspace.setBackgroundNotifier((ids) => host.notifyBackgroundChange(ids));

    // Eingefroren: `window.qprovement.foo = …` soll kein zweiter Weg werden.
    window.qprovement = Object.freeze({
      interact: (actions) => runtime.interact(actions),
    });
    bindLocalApiClient?.(runtime.createLocalApiClient);
  },
});
