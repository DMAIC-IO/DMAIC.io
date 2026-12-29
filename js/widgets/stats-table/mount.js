/**
 * Kennzahlentabelle: zeichnet über renderStatsTable, sprachabhängig, mit
 * Export-Knopf (core/table-export) oben rechts.
 */
import { renderStatsTable } from '../../core/stats-panel.js';
import { attachTableExport } from '../../core/table-export/attach.js';
import { seriesStatsTable, statsTableDescriptor } from '../../core/table-export/stats-descriptor.js';

/**
 * @param {HTMLElement} root
 * @param {{ props: any, services: any, effect: Function }} w
 * @returns {{ destroy: () => void }}
 */
export function mount(root, { props, services, effect }) {
  const { i18n } = services;
  root.classList.add('dmike-stats-panel');
  // renderStatsTable leert seinen Container (replaceChildren) und blendet ihn
  // bei leeren Reihen aus — darum ein eigenes Kind, damit der Knopf bleibt.
  const table = document.createElement('div');
  root.append(table);
  effect(() => {
    renderStatsTable(table, props.rows, { i18n, confLevel: props.confLevel, lang: i18n.getLanguage() });
    root.hidden = !props.rows?.length;
  });
  const exporter = attachTableExport(root, {
    read: () => {
      /** @type {(key: string, params?: object) => string} */
      const t = (k, p) => i18n.t(k, p);
      const d = statsTableDescriptor(props.rows, { t, confLevel: props.confLevel });
      if (!d || !props.table) return d;
      return { ...d, linked: seriesStatsTable(props.rows, t), link: { table: props.table, params: {} } };
    },
    ui: { ...services, services },
    effect: (fn) => effect(fn),
  });
  return {
    destroy: () => {
      exporter.destroy();
      root.replaceChildren();
      root.classList.remove('dmike-stats-panel');
      root.hidden = false;
    },
  };
}
