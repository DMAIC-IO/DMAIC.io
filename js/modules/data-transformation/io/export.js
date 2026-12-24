/**
 * D.Mike — Datentransformation, Export: die Paare aus Original und
 * transformiertem Wert (für `exports.table()`, CSV und XLSX), der Text des
 * Exportkastens (Zwischenablage) und der Dateiname wie in der Altform.
 */

/** Dateiname ohne Endung, wie in der Altform. */
export const FILE_NAME = 'transformation';

/**
 * Kopf mit den übersetzten Spaltennamen, je Zeile der Spalte eine Zeile mit den
 * rohen Zahlen, ohne Zahl leer. Ohne Werte `null`.
 * @param {ReadonlyArray<number|null>} original @param {ReadonlyArray<number|null>} transformed
 * @param {[string, string]} header übersetzt: Original, Transformiert
 * @returns {(string|number|null)[][]|null}
 */
export function toRows(original, transformed, header) {
  if (!transformed.length) return null;
  return [[...header], ...transformed.map((v, i) => [original[i], v])];
}

/**
 * Der Text des Exportkastens und der Zwischenablage: je Wert eine Zeile mit
 * Punkt und voller Genauigkeit wie im CSV-Export (ein fremdes Programm liest
 * ihn beim Einfügen).
 * A row without a value is an empty line.
 * @param {ReadonlyArray<number|null>} transformed @returns {string}
 */
export function exportText(transformed) {
  return transformed.map((v) => (v === null ? '' : String(v))).join('\n');
}
