/**
 * D.Mike — REST API: Darstellung.
 *
 * Uhrzeiten in der App-Sprache, Klassen und Texte der Statusanzeigen und
 * die Namen fehlender Zugangsdaten. Rein, ohne DOM.
 */
import { localeOf } from '../../../core/locale.js';

/**
 * Uhrzeit eines Zeitpunkts mit Sekunden.
 * @param {number} ts ms seit Epoche
 * @param {string} lang App-Sprache
 * @returns {string}
 */
export function formatTime(ts, lang) {
  return new Date(ts).toLocaleTimeString(localeOf(lang), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * Statuszeile einer Antwort: „200 OK“, ohne Statustext (HTTP/2) nur „200“. Status 0
 * heißt, es kam keine HTTP-Antwort; dann steht dort ein Text statt „0 Error“.
 * @param {{ status: number, statusText: string }} res
 * @param {(key: string) => string} t Texte des Moduls
 * @returns {string}
 */
export function statusText(res, t) {
  return res.status === 0 ? t('noResponseStatus') : `${res.status} ${res.statusText}`.trim();
}

/**
 * Die Header-Namen ohne Zugangsdaten eines Endpunkts, ohne Doppel, in
 * Listenreihenfolge.
 * @param {ReadonlyArray<{ endpointId: string, key: string }>} gaps
 * @param {string|null} endpointId
 * @returns {string[]}
 */
export function missingSecretNames(gaps, endpointId) {
  return [...new Set(gaps.filter((g) => g.endpointId === endpointId).map((g) => g.key.trim()))];
}
