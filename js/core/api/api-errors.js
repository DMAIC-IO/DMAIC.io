/**
 * D.Mike — AXI-Fehler (api-errors.js)
 *
 * Ein Fehler der API sagt, WAS das Problem ist, und nennt die
 * gültigen Möglichkeiten (`available`). Er gibt KEINEN Lösungsvorschlag —
 * das erfordert Interpretation und gehört zum API-Client.
 *
 * Fehlertexte stehen in der UI-Sprache, wie alles andere; der Aufrufer
 * übergibt eine gebundene `t`-Funktion.
 */

/**
 * @param {string} code  Wert aus ERRORS (api-contract.js)
 * @param {string} message  fertiger, übersetzter Text
 * @param {object} [extra]  z. B. `{ available: [...] }`
 * @returns {{ ok: false, error: string, message: string }}
 */
export function axiError(code, message, extra = {}) {
  return { ok: false, error: code, message, ...extra };
}
