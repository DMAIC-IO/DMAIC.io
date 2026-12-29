import { commandErrorText } from '../core/command-directives.js';
import { h } from '../core/dom.js';
import { exportAllProjects } from '../core/export-all.js';
import { holdProjectMergeField } from '../core/field-directive.js';
import { sameContentValue } from '../core/project-merge/validate.js';

/** @typedef {ReturnType<import('../core/project-merge/coordinator.js').createProjectMerge>} Merge */
/** @typedef {NonNullable<ReturnType<Merge['getConflict']>>} Conflict */
/** @typedef {Conflict['entries'] extends ReadonlyMap<string, infer E> ? E : never} Entry */
/** @typedef {import('../core/project-merge/content.js').Choice} Choice */
/** @typedef {(key: string, params?: object) => string} Translate */

const focusable = 'button:not(:disabled), summary, a[href], [tabindex="0"]';
const ref = (name) => `[data-ref="${name}"]`;

function atPath(value, path) {
  return path.reduce((parent, key, index) => {
    if (path[0] === 'sheets' && index === 1 && Array.isArray(parent)) {
      return parent.find(sheet => sheet?.id === key);
    }
    return parent != null && Object.hasOwn(parent, key) ? parent[key] : undefined;
  }, value);
}

/** First differing leaf at the same position in both versions. */
function differingPath(local, remote, path = []) {
  if (local === remote) return null;
  if (!local || !remote || typeof local !== 'object' || typeof remote !== 'object'
      || Array.isArray(local) !== Array.isArray(remote)) return path;
  for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    if (key === 'id') continue;
    const difference = differingPath(local[key], remote[key], [...path, key]);
    if (difference) return difference;
  }
  return null;
}

function firstDifferentIndex(local, remote, differs) {
  for (let index = 0; index < Math.max(local.length, remote.length); index++) {
    if (differs(local[index], remote[index])) return index;
  }
  return -1;
}

function hasSheetData(sheet) {
  return Number.isFinite(sheet?.data?.rowCount) && Array.isArray(sheet.data.columns) && Array.isArray(sheet.columns);
}

function sheetDifference(local, remote) {
  if (!hasSheetData(local)) local = undefined;
  if (!hasSheetData(remote)) remote = undefined;
  const localColumns = local?.data?.columns ?? [];
  const remoteColumns = remote?.data?.columns ?? [];
  let cell = null;
  for (let column = 0; column < Math.max(localColumns.length, remoteColumns.length) && !cell; column++) {
    const own = localColumns[column] ?? [];
    const saved = remoteColumns[column] ?? [];
    for (let row = 0; row < Math.max(own.length, saved.length); row++) {
      if (own[row] !== saved[row]) { cell = { column, row }; break; }
    }
  }
  let formula = null;
  for (const id of new Set([...Object.keys(local?.formulas ?? {}), ...Object.keys(remote?.formulas ?? {})])) {
    const own = local?.formulas?.[id] ?? {};
    const saved = remote?.formulas?.[id] ?? {};
    const row = Object.keys({ ...own, ...saved }).find(key => own[key] !== saved[key]);
    if (row !== undefined) {
      const column = local?.columns.find(head => head?.id === id) ?? remote?.columns.find(head => head?.id === id);
      formula = { id, row: Number(row), name: column?.name };
      break;
    }
  }
  const ownHeaders = local?.columns ?? [];
  const savedHeaders = remote?.columns ?? [];
  const columnIndex = firstDifferentIndex(ownHeaders, savedHeaders, (own, saved) => differingPath(own, saved) !== null);
  const columnLeaf = differingPath(ownHeaders[columnIndex], savedHeaders[columnIndex]);
  const ownType = ownHeaders[columnIndex]?.type;
  const savedType = savedHeaders[columnIndex]?.type;
  const rowIndex = firstDifferentIndex(local?.data?.rowIds ?? [], remote?.data?.rowIds ?? [], (own, saved) => own !== saved);
  return { cell, formula, columnIndex, columnLeaf, showType: ownType !== savedType, rowIndex,
    columns: local?.columns ?? remote?.columns };
}

function comparisonEvidence(local, remote, moduleId, path) {
  if (!moduleId && path[0] === 'structure') {
    const [phase] = differingPath(local?.phaseAchievement ?? {}, remote?.phaseAchievement ?? {}) ?? [];
    return phase === undefined ? null : { phase };
  }
  if (moduleId === 'worksheet' && path[0] === 'sheets') {
    if (Array.isArray(local) && Array.isArray(remote)) {
      const index = Array.from({ length: Math.max(local.length, remote.length) }, (_, i) => i)
        .find(i => !sameContentValue(local[i], remote[i]));
      return index === undefined ? null : { index, ...sheetDifference(local[index], remote[index]) };
    }
    return sheetDifference(local, remote);
  }
  if (local && remote && typeof local === 'object' && typeof remote === 'object') {
    const leaf = differingPath(local, remote);
    return leaf?.length ? { leaf } : null;
  }
  return null;
}

function button(name, label, action, attrs = {}) {
  const node = h('button', { type: 'button', class: 'btn btn--secondary', 'data-ref': name, ...attrs }, label);
  node.addEventListener('click', action);
  return node;
}

function instanceList(structure) {
  return Object.values(structure?.phases ?? {}).flat().filter(item => item?.moduleId);
}

/** Labels and summaries use the active language, never serialized Model state. */
function createPresentation(i18n, stateManager) {
  /** @type {Translate} */
  const t = (key, params) => i18n.t(`app.projectMerge.${key}`, params);
  const number = new Intl.NumberFormat(i18n.getLanguage(), { maximumSignificantDigits: 17 });
  const percent = new Intl.NumberFormat(i18n.getLanguage(), { style: 'percent', maximumFractionDigits: 2 });
  const translated = (key, fallback) => i18n.exists?.(key) ? i18n.t(key) : fallback;
  const moduleName = (moduleId) => translated(`modules.${moduleId}.name`, t('module'));
  const structureName = (item) => item.customName || item.title || moduleName(item.moduleId);

  /** @param {string} id @param {Entry} entry @param {Entry|undefined} structure */
  function groupName(id, entry, structure) {
    if (!entry.moduleId) return t('structure');
    const known = stateManager.listInstances?.(entry.moduleId) ?? [];
    const original = [structure?.intent.local, structure?.intent.base.value, stateManager.getMergeExportStructure?.()]
      .flatMap(instanceList).find(item => item.instanceId === id);
    const module = moduleName(entry.moduleId);
    const actual = known.find(item => item.instanceId === id);
    const name = actual?.title || original?.customName || original?.title;
    if (name && name !== module) return t('instanceName', { module, name });
    const index = known.indexOf(actual);
    return known.length > 1 && index >= 0 ? t('instanceName', { module, name: number.format(index + 1) }) : module;
  }

  function fieldLabel(moduleId, path, values) {
    const [field, member] = path;
    if (field === 'structure' && !moduleId) return t('structure');
    if (moduleId === 'worksheet' && field === 'sheets') {
      return member === undefined ? t('sheets') : values.find(value => value?.name)?.name ?? t('sheet');
    }
    if (moduleId === 'voc-ctx-tree' && field === 'vocs') {
      if (path.length === 1) return t('customerStatements');
      if (member === 'text') return translated('modules.voc-ctx-tree.vocText', t('customerStatements'));
      if (member === 'source') return translated('modules.voc-ctx-tree.vocSource', t('field'));
    }
    const dotted = path.join('.');
    const camel = field + path.slice(1).map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('');
    const label = [`fields.${dotted}.label`, dotted, camel, path.at(-1), field]
      .map(key => translated(`modules.${moduleId}.${key}`, null)).find(Boolean);
    return label || values.find(value => value?.name)?.name || t('field');
  }

  function shortList(items, format) {
    const preview = items.slice(0, 3).map(format).filter(Boolean).join(', ');
    return items.length > 3 ? t('more', { preview, count: number.format(items.length - 3) }) : preview;
  }

  function sheet(value, base, evidence) {
    if (!hasSheetData(value)) return typeof value?.name === 'string' && value.name ? value.name : t('available');
    const { name, columns, data, formulas } = value;
    const dims = t('sheetDimensions', { name, rows: number.format(data.rowCount), columns: number.format(columns.length) });
    const changes = [];
    const exampleAt = (column, row) => t('sheetExample', {
      column: column.name || t('sheetColumn', { index: number.format(column.index + 1) }),
      row: number.format(row + 1), value: summarize(column.value, undefined, null),
    });
    if (evidence?.cell) {
      const { column, row } = evidence.cell;
      changes.push(exampleAt({ index: column, name: columns[column]?.name || evidence.columns?.[column]?.name,
        value: data.columns[column]?.[row] }, row));
    }
    if (evidence?.formula) {
      const { id, row, name } = evidence.formula;
      changes.push(t('sheetFormulaExample', {
        column: columns.find(column => column?.id === id)?.name || name || t('sheetColumnName'),
        row: number.format(row + 1), value: summarize(formulas?.[id]?.[row], undefined, null),
      }));
    }
    if (evidence?.columnIndex >= 0) {
      const index = evidence.columnIndex;
      const column = columns[index];
      const name = column?.name || t('sheetUnnamedColumn');
      const type = column?.type;
      const typeKey = type && `type${type.charAt(0).toUpperCase()}${type.slice(1)}`;
      const label = typeKey && translated(`modules.worksheet.${typeKey}`, t(`sheetType.${type}`));
      let description = evidence.showType && label ? t('sheetTypedColumn', { name, type: label }) : name;
      const leaf = evidence.columnLeaf;
      if (column && leaf?.length && leaf[0] !== 'name' && leaf[0] !== 'type') {
        const key = `app.projectMerge.sheetColumnField.${leaf.join('.')}`;
        const field = translated(key, t('field'));
        const detail = summarize(atPath(column, leaf), undefined, null);
        description += ` · ${t('propertyExample', { field, value: detail })}`;
      }
      changes.push(t('sheetColumnExample', { index: number.format(index + 1), value: column ? description : t('missing') }));
    }
    if (evidence?.rowIndex >= 0) {
      const index = evidence.rowIndex;
      const id = data.rowIds?.[index];
      const from = id === undefined ? -1 : (base?.data?.rowIds ?? []).indexOf(id);
      const row = number.format(index + 1);
      if (from >= 0) changes.push(t('sheetRowPosition', { row, original: number.format(from + 1) }));
      else {
        const status = index >= data.rowCount ? 'missing' : id === undefined ? 'sheetUntrackedRow' : 'sheetNewRow';
        changes.push(t('sheetRowExample', { row, value: t(status) }));
      }
    }
    if (!base || value === base) return changes.length ? `${dims} · ${changes.join(', ')}` : dims;
    if (!(evidence?.columnIndex >= 0) && !sameContentValue(columns, base.columns)) changes.push(t('sheetColumnsChanged'));
    if (!evidence?.formula && !sameContentValue(formulas, base.formulas)) changes.push(t('sheetFormulasChanged'));
    if (!(evidence?.rowIndex >= 0) && !sameContentValue(data.rowIds, base.data?.rowIds)) changes.push(t('sheetRowsChanged'));
    let count = 0;
    let example;
    const previousColumns = base.data?.columns ?? [];
    for (let index = 0; index < Math.max(data.columns.length, previousColumns.length); index++) {
      const column = data.columns[index] ?? [];
      const previous = previousColumns[index] ?? [];
      for (let row = 0; row < Math.max(column.length, previous.length); row++) {
        if (column[row] === previous[row]) continue;
        count++;
        if (!evidence) example ??= exampleAt({
          index, name: columns[index]?.name ?? base.columns?.[index]?.name, value: column[row],
        }, row);
      }
    }
    if (count) changes.push(t('sheetCellsChanged', { count: number.format(count) }) + (example ? ` (${example})` : ''));
    return changes.length ? `${dims} · ${changes.join(', ')}` : dims;
  }

  function summarize(value, base, moduleId, path = [], evidence = null) {
    if (value === undefined) return t('missing');
    if (value === null || value === '') return t('empty');
    if (typeof value === 'boolean') return t(value ? 'enabled' : 'disabled');
    if (typeof value === 'number') return number.format(value);
    if (typeof value === 'string') return value;
    if (!moduleId && path[0] === 'structure') {
      const items = instanceList(value);
      const summary = t('structureSummary', { name: value.projectMeta?.name ?? t('structure'),
        count: number.format(items.length), modules: shortList(items, structureName) || t('empty') });
      const phase = evidence?.phase;
      const progress = value.phaseAchievement?.[phase];
      const phaseExample = phase === undefined ? null : t('propertyExample', {
        field: translated(`phases.${phase}`, t('structureChanged.phaseAchievement')),
        value: typeof progress === 'number' ? percent.format(progress / 100) : summarize(progress, undefined, null),
      });
      const fields = ['projectMeta', 'phases', 'phaseAchievement', 'phaseAchievementHistory', 'chartEdits', 'dashboard'];
      const changes = new Set(fields.filter(key => base && (phase === undefined || key !== 'phaseAchievement')
        && !sameContentValue(value[key], base[key]))
        .map(key => t(`structureChanged.${key}`)));
      if (phaseExample) changes.add(phaseExample);
      return changes.size ? `${summary} · ${[...changes].join(', ')}` : summary;
    }
    if (moduleId === 'worksheet' && path[0] === 'sheets') {
      if (Array.isArray(value)) {
        const sample = value[evidence?.index];
        const shown = sample ? [sample, ...value.filter(item => item !== sample)] : value;
        return t('sheetList', {
          count: number.format(value.length), sheets: shortList(shown, item =>
            sheet(item, Array.isArray(base) ? base.find(stand => stand?.id === item?.id) : undefined,
              item === sample ? evidence : evidence && {})),
        });
      }
      return sheet(value, base, evidence);
    }
    if (evidence?.leaf) {
      const [first, ...rest] = evidence.leaf;
      const label = (parts) => fieldLabel(moduleId, [...path, ...parts], []);
      const detail = summarize(atPath(value, evidence.leaf), undefined, moduleId);
      if (Array.isArray(value)) {
        const item = value[first];
        const name = item?.name || item?.label || item?.title || (rest[0] !== 'text' ? item?.text : null);
        const entry = t('listEntry', { index: number.format(Number(first) + 1), name: name ? ` · ${name}` : '' });
        const example = rest.length ? t('propertyExample', { field: label(rest), value: detail }) : detail;
        return t('list', { count: number.format(value.length), items: `${entry} · ${example}` });
      }
      return t('propertyExample', { field: label(evidence.leaf), value: detail });
    }
    if (Array.isArray(value)) {
      const changed = Array.isArray(base) ? value.filter((item, index) => !sameContentValue(item, base[index])) : value;
      const list = shortList(changed.length ? changed : value, item => item && typeof item === 'object'
        ? item.name || item.label || item.title || item.text || t('item') : summarize(item, undefined, moduleId));
      return t('list', { count: number.format(value.length), items: list || t('empty') });
    }
    return value.name || value.label || value.title || t('record', { count: number.format(Object.keys(value).length) });
  }

  return { t, groupName, fieldLabel, summarize };
}

/** @param {{merge: Merge|null, stateManager: Pick<import('../core/state-manager.js').StateManager, 'getActiveProjectId'> &
 * Partial<Pick<import('../core/state-manager.js').StateManager, 'listInstances'|'getMergeExportStructure'>>,
 * eventBus: import('../core/event-bus.js').EventBus, dialog: Pick<ReturnType<import('./dialog/dialog.js').createDialogService>, 'show'>,
 * i18n: {t: Translate, getLanguage: () => string, exists?: (key: string) => boolean},
 * notify: typeof import('../core/notify.js').notify}} deps
 */
export function connectProjectMergeDialog({ merge, stateManager, eventBus, dialog, i18n, notify }) {
  const paused = new Set();
  let activeId = stateManager.getActiveProjectId();
  let open = null;
  let notice = null;
  /** @type {ReturnType<typeof holdProjectMergeField>} */
  let inputDraft = null;
  let disposed = false;

  /** @param {string} projectId */
  function showNotice(projectId) {
    if (notice) return notice;
    const { t } = createPresentation(i18n, stateManager);
    notice = notify(t('pending'), 'warning', 'status.warning', {
      persistent: true,
      action: { label: t('reopen'), onClick: () => reopen(projectId) },
    });
    notice?.querySelector('button')?.setAttribute('data-ref', 'merge-reopen');
    return notice;
  }

  function clearNotice() {
    notice?.remove();
    notice = null;
  }

  /** @param {string} entryId @param {string} unitId @param {Choice} side */
  function choose(entryId, unitId, side) {
    if (open) merge.choose(open.id, entryId, unitId, side);
  }

  /** @param {'confirm'|'discard'} method */
  async function resolve(method) {
    const view = open;
    if (!view || view.operation) return;
    const draft = inputDraft;
    view.operation = method;
    view.error = null;
    render();
    try {
      await merge[method](view.id);
      if (method === 'discard' && !merge.getConflict(view.id)) {
        draft?.release(true);
        if (inputDraft === draft) inputDraft = null;
      }
    } catch (error) {
      console.error('[project-merge]', error);
      view.error = 'unavailable';
    } finally {
      view.operation = null;
      if (open === view) sync();
    }
  }

  /** @param {Entry} entry @param {string} entryId @param {string} title @param {Conflict} conflict
   * @param {ReturnType<typeof createPresentation>} presentation */
  function renderGroup(entry, entryId, title, conflict, presentation) {
    const { t, fieldLabel, summarize } = presentation;
    const comparison = entry.result;
    const units = comparison?.conflicts ?? [];
    const rows = [];
    for (const unit of units) {
      const { id, paths } = unit;
      const selection = entry.choices.get(id) ?? unit.choice;
      const grouped = Boolean(unit.error) || paths.length > 1;
      const field = (path, side) => {
        if (path[0] === 'structure' && !entry.moduleId) return side === 'result' ? comparison.value : unit[side];
        if (side === 'result') return atPath(comparison.value, path);
        // Intent contains the current user draft, including later edits.
        if (side === 'local' && entry.intent.local !== null) return atPath(entry.intent.local, path);
        return grouped ? atPath(unit[side], path) : unit[side];
      };
      const label = (path) => fieldLabel(entry.moduleId, path,
        ['local', 'remote', 'base'].map(side => field(path, side)));
      const evidence = paths.map(path => comparisonEvidence(field(path, 'local'), field(path, 'remote'), entry.moduleId, path));
      const value = (side) => paths.map((path, index) => h('p', { class: 'project-merge__value' },
        grouped ? h('strong', null, `${label(path)} · `) : null,
        summarize(field(path, side), field(path, 'base'), entry.moduleId, path, evidence[index])));
      const unitTitle = paths.map(label).join(' / ');
      const headingId = `project-merge-unit-${open.heading++}`;
      const pick = (side) => button(`merge-use-${side}`, t(side === 'local' ? 'useLocal' : 'useRemote'),
        () => choose(entryId, id, side),
        { 'aria-pressed': String(selection === side), 'aria-describedby': headingId,
          disabled: conflict.saving || Boolean(open.operation) });
      rows.push(h('tbody', { 'data-merge-entry': entryId, 'data-merge-unit': id },
        h('tr', null, h('th', { colspan: 3, scope: 'rowgroup', id: headingId }, unitTitle)),
        h('tr', null,
          h('td', { 'data-ref': 'merge-local', 'aria-describedby': headingId }, value('local'), pick('local')),
          h('td', { 'data-ref': 'merge-result', 'aria-describedby': headingId }, value('result'),
            h('p', { class: 'project-merge__status' }, t(selection ?? 'undecided'))),
          h('td', { 'data-ref': 'merge-remote', 'aria-describedby': headingId }, value('remote'), pick('remote'))),
        h('tr', null, h('td', { colspan: 3 },
          unit.error ? h('p', { class: 'project-merge__error' },
            commandErrorText({ i18n, moduleId: entry.moduleId }, unit.error, t('invalid'))) : null,
          h('details', { 'data-ref': 'merge-base', open: open.expanded.get(entryId)?.has(id) },
            h('summary', { 'data-ref': 'merge-base-toggle' }, t('base')), value('base'))))));
    }

    for (const change of comparison?.changes ?? []) {
      if (units.some(unit => unit.paths.some(path => path.every((part, index) => change.path[index] === part)))) continue;
      const { path } = change;
      const label = fieldLabel(entry.moduleId, path, [change.local, change.remote, change.base]);
      const values = [atPath(entry.intent.local, path), atPath(comparison.value, path), change.remote];
      rows.push(h('tbody', null,
        h('tr', null, h('th', { scope: 'rowgroup', colspan: 3 }, label)),
        h('tr', null, values.map((value, index) => h('td', { 'data-ref': ['merge-local', 'merge-result', 'merge-remote'][index] },
          summarize(value, change.base, entry.moduleId, path),
          index === 1 ? h('p', { class: 'project-merge__status' }, t('automatic')) : null)))));
    }

    if (!rows.length) {
      const value = (stand) => {
        if (!entry.moduleId) return summarize(stand, entry.intent.base?.value, null, ['structure']);
        if (entry.moduleId === 'worksheet' && Array.isArray(stand?.sheets)) {
          return summarize(stand.sheets, entry.intent.base?.value?.sheets, 'worksheet', ['sheets']);
        }
        return t(stand == null ? 'missing' : 'available');
      };
      rows.push(h('tbody', null, h('tr', null,
        h('td', { 'data-ref': 'merge-local' }, value(entry.intent.local)),
        h('td', { 'data-ref': 'merge-result' }, entry.deleted ? t('exportOnly') : value(comparison?.value)),
        h('td', { 'data-ref': 'merge-remote' }, entry.deleted ? t('removedInstance') : value(entry.remote?.value)))));
    }

    return h('table', { class: 'project-merge__table' },
      h('caption', null, title),
      h('thead', null, h('tr', null, ['localColumn', 'resultColumn', 'remoteColumn']
        .map(key => h('th', { scope: 'col' }, t(key))))),
      rows);
  }

  function render() {
    const view = open;
    const conflict = view && merge.getConflict(view.id);
    if (!conflict) return;
    const { content, handle } = view;
    const focused = document.activeElement;
    const restore = content.contains(focused);
    const group = focused?.closest('[data-merge-unit]');
    const focusRef = focused?.getAttribute('data-ref');
    const scrollTop = content.querySelector('.project-merge__comparison')?.scrollTop ?? 0;
    view.expanded = new Map();
    for (const details of content.querySelectorAll('details[open]')) {
      const row = details.closest('[data-merge-unit]');
      const entryId = row.getAttribute('data-merge-entry');
      if (!view.expanded.has(entryId)) view.expanded.set(entryId, new Set());
      view.expanded.get(entryId).add(row.getAttribute('data-merge-unit'));
    }
    view.heading = 0;
    const presentation = createPresentation(i18n, stateManager);
    const { t } = presentation;
    const message = view.error ?? conflict.error;
    const busy = conflict.saving || Boolean(view.operation);
    handle.setTitle(t('title'));
    const overview = h('p', { class: 'project-merge__overview', tabindex: -1, 'data-ref': 'merge-overview' },
      t(conflict.deleted ? 'removedProject' : 'overview'));
    const groups = h('div', { class: 'project-merge__comparison' },
      [...conflict.entries].map(([id, entry]) => renderGroup(entry, id,
        presentation.groupName(id, entry, conflict.entries.get('structure')), conflict, presentation)));
    const status = h('div', { role: message ? 'alert' : 'status', class: 'project-merge__feedback' },
      message ? h('p', { class: 'project-merge__error' }, t(`errors.${message}`)) : busy ? t('saving') : null);
    const discard = view.askDiscard
      ? h('div', { class: 'project-merge__discard' }, h('p', null, t('discardQuestion')),
        button('merge-cancel-discard', i18n.t('common.cancel'), () => {
          view.askDiscard = false;
          render();
          view.content.querySelector(ref('merge-discard'))?.focus();
        }),
        button('merge-discard-confirm', t('discard'), () => {
          view.askDiscard = false;
          void resolve('discard');
        }, { class: 'btn btn--danger', disabled: busy }))
      : button('merge-discard', t('discard'), () => {
        view.askDiscard = true;
        render();
        view.content.querySelector(ref('merge-cancel-discard'))?.focus();
      }, { disabled: busy });
    content.replaceChildren(overview, groups, status, view.exportStatus, h('footer', { class: 'project-merge__footer' },
      discard,
      button('merge-export', t('export'), () => {
        view.exportStatus.replaceChildren();
        const announce = (text, type, icon, options) => {
          if (open !== view) return notify(text, type, icon, options);
          view.exportStatus.textContent = type === 'success' ? t('exported') : text;
        };
        void exportAllProjects({ stateManager, eventBus, i18n, notify: announce });
      }),
      button('merge-confirm', t(message && conflict.canConfirm ? 'retry' : 'confirm'), () => void resolve('confirm'),
        { class: 'btn btn--primary', disabled: !conflict.canConfirm || busy })));
    groups.scrollTop = scrollTop;
    if (restore) {
      const sameGroup = group && [...groups.querySelectorAll('[data-merge-unit]')].find(row =>
        row.getAttribute('data-merge-entry') === group.getAttribute('data-merge-entry') &&
        row.getAttribute('data-merge-unit') === group.getAttribute('data-merge-unit'));
      const target = focusRef && (group ? sameGroup : content)?.querySelector(ref(focusRef));
      (target && !target.matches(':disabled') ? target : overview).focus({ preventScroll: true });
      if (target === document.activeElement && groups.contains(target)) {
        const viewport = groups.getBoundingClientRect();
        const focusedBox = target.getBoundingClientRect();
        if (focusedBox.top < viewport.top) groups.scrollTop += focusedBox.top - viewport.top;
        else if (focusedBox.bottom > viewport.bottom) groups.scrollTop += focusedBox.bottom - viewport.bottom;
      }
    }
  }

  /** @param {string} projectId */
  function reopen(projectId) {
    if (disposed || projectId !== stateManager.getActiveProjectId() || !merge?.getConflict(projectId)) return;
    if (open?.id === projectId) return;
    open?.handle.close();
    paused.delete(projectId);
    const trigger = document.activeElement;
    const focusedDraft = holdProjectMergeField(trigger, stateManager);
    if (focusedDraft) {
      inputDraft?.release(true);
      inputDraft = focusedDraft;
    } else if (!inputDraft?.hold()) inputDraft = null;
    clearNotice();
    const content = h('section', { class: 'project-merge', 'data-ref': 'project-merge' });
    const { t } = createPresentation(i18n, stateManager);
    const handle = dialog.show({ title: t('title'), content, size: 'wide', onClose: closed });
    const root = content.closest('[role="dialog"]');
    const background = [...document.body.children].filter(element =>
      element instanceof HTMLElement && element !== root && !element.inert);
    for (const element of background) element.inert = true;
    const isTop = () => Array.from(document.querySelectorAll('body > .dialog')).at(-1) === root;
    const focusOverview = () => content.querySelector(ref('merge-overview'))?.focus({ preventScroll: true });

    function keepFocus(event) {
      if (isTop() && !root.contains(event.target)) focusOverview();
    }

    function cycleFocus(event) {
      if (event.key !== 'Tab' || !isTop()) return;
      const candidates = [...root.querySelectorAll(focusable)].filter(node => node.getClientRects().length);
      const current = candidates.indexOf(document.activeElement);
      const next = current === -1
        ? candidates[event.shiftKey ? candidates.length - 1 : 0]
        : candidates[(current + (event.shiftKey ? -1 : 1) + candidates.length) % candidates.length];
      event.preventDefault();
      (next ?? content.querySelector(ref('merge-overview')))?.focus();
    }

    function closed() {
      const ownsFocus = document.activeElement === document.body || root.contains(document.activeElement);
      document.removeEventListener('focusin', keepFocus);
      window.removeEventListener('keydown', cycleFocus, true);
      for (const element of background) element.inert = false;
      const operation = open?.operation;
      open = null;
      if (disposed || projectId !== stateManager.getActiveProjectId()) {
        inputDraft?.release(true);
        inputDraft = null;
        return;
      }
      const pending = merge.getConflict(projectId);
      inputDraft?.release(operation === 'discard' && !pending);
      if (!pending) inputDraft = null;
      if (pending) paused.add(projectId);
      const pendingButton = pending && showNotice(projectId)?.querySelector(ref('merge-reopen'));
      const fallback = document.querySelector('.app-header__project-btn');
      if (ownsFocus) (pendingButton || (trigger?.isConnected ? trigger : fallback))?.focus();
    }

    const exportStatus = h('div', { role: 'status', 'aria-atomic': 'true', 'data-ref': 'merge-export-status',
      class: 'project-merge__export-status' });
    open = { id: projectId, content, handle, operation: null, error: null, askDiscard: false,
      expanded: new Map(), heading: 0, exportStatus };
    document.addEventListener('focusin', keepFocus);
    window.addEventListener('keydown', cycleFocus, true);
    render();
    focusOverview();
  }

  function sync() {
    const id = stateManager.getActiveProjectId();
    if (activeId !== id) {
      activeId = id;
      clearNotice();
      open?.handle.close();
      inputDraft?.release(true);
      inputDraft = null;
      paused.delete(id);
    }
    const conflict = id && merge?.getConflict(id);
    if (!conflict) {
      paused.delete(id);
      clearNotice();
      open?.handle.close();
    } else if (open) render();
    else if (paused.has(id)) showNotice(id);
    else reopen(id);
  }

  function changedLanguage() {
    const focusWasNotice = notice?.contains(document.activeElement);
    clearNotice();
    sync();
    if (focusWasNotice) notice?.querySelector(ref('merge-reopen'))?.focus();
  }

  const events = ['project:conflict', 'project:active-changed', 'project:switched', 'project:reopened', 'project:imported'];
  if (merge) {
    for (const event of events) eventBus.on(event, sync);
    eventBus.on('language:changed', changedLanguage);
    sync();
  }
  return {
    reopen,
    dispose() {
      disposed = true;
      for (const event of events) eventBus.off(event, sync);
      eventBus.off('language:changed', changedLanguage);
      clearNotice();
      open?.handle.close();
      inputDraft?.release(true);
      inputDraft = null;
    },
  };
}
