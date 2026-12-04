/**
 * D.Mike — Kachel-Bausteine (tile-kit.js)
 *
 * Wiederkehrende Teile der Dashboard-Kacheln zum Import: Settings-Schemata
 * (`topN`, `showLegend`, `showChart`) und Verteilungsbalken mit Legende
 * (`distribution`). Die Bausteine sind ein Angebot; eine Kachel kann jedes
 * Stück weiter selbst schreiben. Der Kachel-Vertrag (Lebenszyklus in
 * js/pages/dashboard/tile-render.js) bleibt unberührt.
 *
 * Rein: kein DOM.
 */

/**
 * Setting „die ersten N“.
 * @param {{ default?: number, max?: number, label?: string }} [opts]
 * @returns {{ type: 'number', min: number, max: number, step: number, default: number, label: string }}
 */
export function topN({ default: def = 5, max = 10, label = 'dashboard.tileSettings.topN' } = {}) {
  return { type: 'number', min: 1, max, step: 1, default: def, label };
}

/**
 * Setting „Legende anzeigen“.
 * @param {{ default?: boolean }} [opts]
 * @returns {{ type: 'boolean', default: boolean, label: string }}
 */
export function showLegend({ default: def = true } = {}) {
  return { type: 'boolean', default: def, label: 'dashboard.tileSettings.showLegend' };
}

/**
 * Setting „Diagramm anzeigen“.
 * @param {{ default?: boolean }} [opts]
 * @returns {{ type: 'boolean', default: boolean, label: string }}
 */
export function showChart({ default: def = true } = {}) {
  return { type: 'boolean', default: def, label: 'dashboard.tileSettings.showChart' };
}

/**
 * Verteilungsbalken und Legende aus Anteilen. Einträge mit `count` 0
 * fallen weg; `total` 0 ergibt zwei leere Listen.
 * @param {{ key: string, label: string, count: number, color: string }[]} parts
 * @param {{ total?: number }} [opts] Bezugsgröße für die Breite (Vorgabe: Summe der `count`)
 * @returns {{
 *   segments: { key: string, style: string, title: string }[],
 *   legend: { key: string, dot: string, text: string }[],
 * }} `style`: `width:…%;background:…`, `dot`: `background:…`, `text`: `label: count`
 */
export function distribution(parts, { total } = {}) {
  const sum = total ?? parts.reduce((s, p) => s + p.count, 0);
  if (!sum) return { segments: [], legend: [] };
  const present = parts.filter(p => p.count > 0);
  return {
    segments: present.map(p => ({
      key: p.key,
      style: `width:${p.count / sum * 100}%;background:${p.color}`,
      title: `${p.label}: ${p.count}`,
    })),
    legend: present.map(p => ({ key: p.key, dot: `background:${p.color}`, text: `${p.label}: ${p.count}` })),
  };
}
