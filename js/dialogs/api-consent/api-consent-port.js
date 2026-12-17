/**
 * D.Mike — openDialog-Port des Einwilligungsdialogs (api-consent-port.js)
 *
 * Eigene Datei, weil sie DOM-frei bleiben muss: `api-consent.js` zieht über
 * `core/create-dialog.js` Alpine CSP herein (fasst beim Import
 * MutationObserver an) und wäre im Node-Runner nicht importierbar. Hier liegt
 * nur die Übersetzung „Abbruch/Fehler heißt Ablehnung" — genau die
 * `openDialog`-Signatur, die das Einwilligungstor erwartet.
 * `api-consent.js` re-exportiert diese Funktion.
 */

/**
 * Öffnet den Einwilligungsdialog und übersetzt jeden Nicht-Erfolg in eine
 * Ablehnung.
 *
 * Ein Abbruch liefert `null` (createDialog-Vertrag), ein kaputter Dialog wirft
 * — beides heißt „nicht zugestimmt". Die vorsichtige Richtung ist hier die
 * einzige vertretbare: niemals aus einem Fehler eine Zustimmung ableiten.
 *
 * @param {object} dialogService  Dialog-Service (ui/dialog/dialog.js)
 * @param {{ t: (key: string) => string }} i18n
 * @param {{ open: Function }} dialog  Rückgabe von buildApiConsentDialog
 * @param {{ projectName?: string }} [init]
 * @returns {Promise<boolean>}
 */
export async function openApiConsent(dialogService, i18n, dialog, init) {
  try {
    const result = await dialog.open(dialogService, init, {
      confirmLabel: i18n.t('api.consent.grant'),
      cancelLabel: i18n.t('api.consent.deny'),
    });
    return result === true;
  } catch {
    return false;
  }
}
