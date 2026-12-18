/**
 * D.Mike — Einwilligungsdialog der API (api-consent.js)
 *
 * Der erste `interact()`-Aufruf öffnet diesen Dialog, und das
 * Promise des API-Clients löst erst nach der Entscheidung des Nutzers auf.
 * Der Text sagt ausdrücklich, dass es kein Rückgängig gibt und dass beim
 * Erlauben ein Export heruntergeladen wird.
 *
 * Ein eigener „Ablehnen"-Knopf fehlt bewusst: createDialog liefert bei
 * Abbruch `null`, der Abbruch-Knopf IST die Ablehnung.
 */
import { createDialog } from '../../core/create-dialog.js';
import { Model } from './api-consent-model.js';

export { openApiConsent } from './api-consent-port.js';

/**
 * Baut den Einwilligungsdialog.
 * @param {{ i18n: object, eventBus: object }} ctx
 * @returns {{ id: string, prewarm: Function, open: Function }}
 */
export function buildApiConsentDialog(ctx) {
  return createDialog({
    id: 'api-consent',
    i18nKey: 'api.consent',
    titleKey: 'title',
    Model,
    ctx,
  });
}
