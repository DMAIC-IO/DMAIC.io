/**
 * D.Mike — Pinned table host tiles (tiles/pinned-table.tile.js)
 *
 * A result table of a module, or a single value of it, that the user put on
 * the dashboard from the table menu (core/table-pin/). Evaluated at every
 * drawing the way a linked table is; loaded only while the project has pins.
 * Tile contract: the lifecycle in js/pages/dashboard/tile-render.js.
 */
import { formatNumber } from '../../../core/number-format.js';
import { evaluateTable } from '../../../core/table-link/evaluate.js';
import { findValue, pinsOf, rowName } from '../../../core/table-pin/pins.js';

/**
 * @typedef {import('../../../core/table-pin/pins.js').Pin} Pin
 * @typedef {import('../../../core/table-pin/pins.js').PinnedValue} PinnedValue
 * @typedef {import('../../../core/table-link/evaluate.js').TableResult} TableResult
 * @typedef {{ tileId: string, settings: any, i18n: any, stateManager: any,
 *   tableServices: import('../../../core/table-link/evaluate.js').TableServices }} TileArgs
 */

const NUMBER_CLASS = 'dashboard-pinned__num';

/**
 * A number with up to four significant digits; the integer part is always complete.
 * @param {number} v
 * @param {string} lang
 * @returns {string}
 */
export function shortNumber(v, lang) {
  return formatNumber(Math.abs(v) >= 1000 ? Math.round(v) : Number(v.toPrecision(4)), lang);
}

/**
 * @param {string} lang
 * @param {[string, string]} yesNo
 * @returns {(v: import('../../../core/table-export/descriptor.js').TableCell) => string}
 */
const cellText = (lang, yesNo) => (v) => {
  if (v === null) return '–';
  if (typeof v === 'boolean') return yesNo[v ? 0 : 1];
  return typeof v === 'number' ? shortNumber(v, lang) : v;
};

/** @param {string} text @returns {object} view model that only shows a text */
const message = (text) => ({ empty: text, caption: '', table: null, single: null });

/** @param {Pin} pin @param {TableResult} out @returns {string} */
const captionOf = (pin, out) => [out.descriptor?.title, pin.suffix].filter(Boolean).join(' – ');

/** @param {TileArgs} args @returns {Pin} */
const pinOf = ({ tileId, stateManager }) => pinsOf(stateManager)[tileId];

/** @param {TileArgs} args @returns {boolean} */
const sourceGone = (args) => !args.tableServices.instances.list().some((/** @type {any} */ e) => e.instanceId === pinOf(args).source);

/** @param {TileArgs} args @param {string} lang @returns {Promise<TableResult>} */
const evaluate = (args, lang) => {
  const { source, table, params } = pinOf(args);
  return evaluateTable(args.tableServices, { id: args.tileId, source, table, params, lang });
};

/**
 * The pins of one form as tiles. A pin whose source was deleted stays: only
 * the user removes it.
 * @param {(pin: Pin) => boolean} fits
 * @returns {(ctx: any) => { tileId: string, instanceId: null, title: string }[]}
 */
const enumeratePins = (fits) => ({ stateManager, instances, i18n }) => {
  const sources = new Map(instances.list().map((/** @type {any} */ e) => [e.instanceId, e]));
  return Object.entries(pinsOf(stateManager)).filter(([, pin]) => fits(pin)).map(([tileId, pin]) => {
    const source = sources.get(pin.source);
    return { tileId, instanceId: null, title: source ? source.title || i18n.t(`modules.${source.moduleId}.name`) : pin.title };
  });
};

const shared = {
  isPin: true,
  refreshOn: ['state:saved', 'worksheet:dataChanged'],
  template: 'js/pages/dashboard/tiles/pinned-table.tile.html',
};

/** The whole table, cut after a number of rows. */
const wholeTable = {
  ...shared,
  kind: 'pinned-table',
  size: { defaultW: 6, defaultH: 8, minW: 3, minH: 4 },
  settings: {
    maxRows: {
      type: 'number', min: 1, max: 50, step: 1, default: 10,
      label: 'dashboard.pinned.maxRows.label', helpKey: 'dashboard.pinned.maxRows.help',
    },
  },
  enumerate: enumeratePins((pin) => !pin.value),

  /** @param {TileArgs} args @returns {Promise<object>} */
  async viewModel(args) {
    const { i18n, settings } = args;
    if (sourceGone(args)) return message(i18n.t('dashboard.pinned.deleted'));
    const out = await evaluate(args, i18n.getLanguage());
    const d = out.descriptor;
    if (!d || d.rows.length === 0) return message(i18n.t('dashboard.pinned.noResult'));
    const text = cellText(i18n.getLanguage(), out.yesNo);
    const modifier = (/** @type {number} */ i) => (d.columns[i].type === 'text' ? '' : NUMBER_CLASS);
    const n = d.rows.length - settings.maxRows;
    return {
      empty: null,
      caption: captionOf(pinOf(args), out),
      table: {
        columns: d.columns.map((c, id) => ({ id, text: c.label, modifier: modifier(id) })),
        rows: d.rows.slice(0, settings.maxRows).map((row, id) => ({
          id, cells: row.map((v, i) => ({ id: i, text: text(v), modifier: modifier(i) })),
        })),
        more: n > 0 ? i18n.t(n === 1 ? 'dashboard.pinned.moreOne' : 'dashboard.pinned.more', { n: formatNumber(n, i18n.getLanguage()) }) : null,
      },
      single: null,
    };
  },
};

/**
 * Text for a value that cannot be found again.
 * @param {PinnedValue} value
 * @param {'row'|'ambiguous'|'column'} problem
 * @param {any} i18n
 * @returns {string}
 */
function problemText(value, problem, i18n) {
  const name = problem === 'column' ? value.label : rowName(value.row, cellText(i18n.getLanguage(), ['', '']));
  // The only row of a table has no name.
  return i18n.t(`dashboard.pinned.${problem !== 'column' && name === '' ? 'onlyRow' : problem}`, { name });
}

/** One number of the table. */
const singleValue = {
  ...shared,
  kind: 'pinned-value',
  size: { defaultW: 3, defaultH: 4, minW: 2, minH: 3 },
  enumerate: enumeratePins((pin) => !!pin.value),

  /**
   * Row and column are always looked up in the language of the pin; only the
   * texts come from the table in the language of the interface.
   * @param {TileArgs} args
   * @returns {Promise<object>}
   */
  async viewModel(args) {
    const { i18n } = args;
    const pin = pinOf(args);
    const value = /** @type {PinnedValue} */ (pin.value);
    if (sourceGone(args)) return message(i18n.t('dashboard.pinned.deleted'));
    const lang = i18n.getLanguage();
    const own = await evaluate(args, pin.lang);
    const d = own.descriptor;
    if (!d || d.rows.length === 0) return message(i18n.t('dashboard.pinned.noResult'));
    const at = findValue(d, value);
    if ('problem' in at) return message(problemText(value, at.problem, i18n));

    const number = d.rows[at.row][at.column];
    let shown = own;
    if (lang !== pin.lang) {
      const other = await evaluate(args, lang);
      const t = other.descriptor;
      // Texts only from the same place of the same table; it may have changed or be sorted by name.
      const same = t && t.rows.length === d.rows.length && t.columns[at.column]?.key === value.column
        && t.rows.every((row, r) => row.every((v, c) => typeof v !== 'number' || v === d.rows[r][c]));
      if (same) shown = other;
    }
    const s = /** @type {import('../../../core/table-export/descriptor.js').TableDescriptor} */ (shown.descriptor);
    const text = cellText(lang, shown.yesNo);
    const row = Object.fromEntries(Object.keys(value.row).map((k) => [k, s.rows[at.row][s.columns.findIndex((c) => c.key === k)]]));
    return {
      empty: null,
      caption: captionOf(pin, shown),
      table: null,
      single: { value: text(number), name: [rowName(row, text), s.columns[at.column].label].filter(Boolean).join(' · ') },
    };
  },
};

export default [wholeTable, singleValue];
