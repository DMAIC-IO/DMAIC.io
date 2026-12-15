/**
 * D.Mike — Control plan: the live link to the control charts.
 *
 * The signals belong to the charts (`control-chart`, `attribute-control-chart`).
 * This part reads them through the instances service into the UI state
 * `chartReads` — on mount, when a chart is added or removed and when the state
 * of a chart changes — and shows each row's open signals and its log
 * (`domain/rows.js`). Nothing of it is stored in the plan. Rows linked to the
 * same chart show the same state. A read that finishes after a newer one was
 * started is dropped (`readSeq`).
 *
 * Acknowledging writes into the chart (`sendAnnotate`): one `annotate` call,
 * sent without waiting (a dialog cannot start a task, ADR
 * architecture/write-path-as-task) after re-reading the chart (the point must
 * still be an open signal; its worksheet row, when the chart reports one, goes
 * along), then read again; a refusal is reported
 * translated. Nothing is written to the plan's own model afterwards.
 */
import { rowStatus, pickSignalLog as pickLog } from '../domain/rows.js';
import { dateLabel } from '../../../core/local-date.js';

/** The chart modules a row can link. */
export const CHART_MODULES = Object.freeze(/** @type {const} */ (['control-chart', 'attribute-control-chart']));

/**
 * Type guard: is `id` one of the chart modules the plan can write to?
 * @param {string} id @returns {id is 'control-chart'|'attribute-control-chart'}
 */
const isChartModule = (id) => /** @type {readonly string[]} */ (CHART_MODULES).includes(id);

/** @typedef {import('./state.types.js').UiState['chartReads'][number]} ChartRead */
/** @typedef {import('../domain/rows.js').SignalLogEntry} SignalLogEntry */

/** @type {import('./state.types.js').ControlPlanViewFn} */
export function chartsView(ctx) {
  /** Counter of the reads: an older one never overwrites a newer one. */
  let readSeq = 0;
  /** @type {((e: { moduleId?: string }) => void)|null} */
  let onModules = null;
  /** @type {((path: unknown) => void)|null} */
  let onData = null;
  /** @type {(() => void)|null} */
  let onWorksheet = null;
  const isChart = (/** @type {unknown} */ id) => (ctx.instances?.list({ modules: [...CHART_MODULES] }) ?? []).some((i) => i.instanceId === id);
  return {
    init() {
      this.reloadCharts();
      onModules = (e) => { if (!e || isChartModule(e.moduleId ?? '')) this.reloadCharts(); };
      onData = (path) => {
        const m = typeof path === 'string' ? /^module:([^:]+)$/.exec(path) : null;
        if (m && isChart(m[1])) this.reloadCharts();
      };
      ctx.eventBus.on('module:added', onModules);
      ctx.eventBus.on('module:removed', onModules);
      ctx.eventBus.on('data:changed', onData);
      // Measurements change the worksheet, not the chart state: read again then too.
      onWorksheet = () => this.reloadCharts();
      ctx.eventBus.on('worksheet:dataChanged', onWorksheet);
    },
    destroy() {
      if (onModules) {
        ctx.eventBus.off('module:added', onModules);
        ctx.eventBus.off('module:removed', onModules);
      }
      if (onData) ctx.eventBus.off('data:changed', onData);
      onModules = null;
      if (onWorksheet) ctx.eventBus.off('worksheet:dataChanged', onWorksheet);
      onWorksheet = null;
      onData = null;
      readSeq += 1;
    },

    /** Reads the signal logs of all charts again and refreshes the pick list. */
    reloadCharts() {
      const seq = ++readSeq;
      const instances = ctx.instances;
      if (!instances) return;
      const infos = instances.list({ modules: [...CHART_MODULES] });
      Promise.all(infos.map((inst) => instances.read(inst.instanceId, { fields: ['result', 'signalLog'] })
        .then((r) => {
          const read = /** @type {any} */ (r);
          return {
            instanceId: inst.instanceId,
            ok: read?.result !== null && read?.result !== undefined && Array.isArray(read?.signalLog),
            signalLog: pickLog(read?.signalLog),
          };
        })
        .catch((err) => {
          console.warn('[control-plan] reading chart failed', inst.instanceId, err);
          return { instanceId: inst.instanceId, ok: false, signalLog: [] };
        })))
        .then((reads) => {
          if (seq !== readSeq) return;
          this.state.charts = infos.map((i) => ({ instanceId: i.instanceId, moduleId: i.moduleId, title: i.title ?? '' }));
          this.state.chartReads = reads;
          this.state.loaded = true;
        });
    },

    /**
     * The live state of a row: its status, the open signals and the log.
     * @param {{ chartInstanceId: string|null }} row
     * @returns {{ status: import('../domain/rows.js').RowStatus, openCount: number, log: SignalLogEntry[] }}
     */
    rowView(row) {
      const id = row.chartInstanceId;
      const info = this.state.charts.find((c) => c.instanceId === id);
      const read = this.state.chartReads.find((r) => r.instanceId === id);
      const status = rowStatus(row, read && read.ok ? { result: true, signalLog: read.signalLog } : read ? { result: null } : null,
        info ? { instanceId: info.instanceId } : undefined);
      return { status, openCount: status.open.length, log: [...status.open, ...status.acknowledged] };
    },

    /**
     * Writes an acknowledgement into the chart as an annotation, without
     * waiting; reads the charts again afterwards and reports a refusal.
     * @param {string} instanceId the chart instance @param {string} moduleId its module
     * @param {{ index: number, comment: string, date: string, user: string }} args
     */
    sendAnnotate(instanceId, moduleId, args) {
      if (!ctx.instances || !isChartModule(moduleId)) return;
      const failed = (/** @type {unknown} */ why) => {
        console.warn('[control-plan] acknowledging failed', why);
        ctx.notify(this.t('acknowledgeFailed'), 'error');
      };
      const instances = ctx.instances;
      // The list may be stale (worksheet changed): read the chart again and send
      // only while the point is still an open signal.
      instances.read(instanceId, { fields: ['result', 'signalLog'] })
        .then((r) => {
          const log = pickLog(/** @type {any} */ (r)?.signalLog);
          const open = log.find((e) => e.index === args.index && !e.acknowledged);
          if (!open) {
            ctx.notify(this.t('signalNotOpenAnymore'), 'error');
            return null;
          }
          // The chart's annotations follow worksheet rows: name the row of the point as just read.
          const call = open.row ? { ...args, row: open.row } : args;
          return instances.interact([{ op: 'instance.call', module: moduleId, instance: instanceId, method: 'annotate', args: [call] }], { quiet: true })
            .then((res) => { if (/** @type {any} */ (res)?.ok !== true) failed(res); });
        })
        .catch(failed)
        .finally(() => this.reloadCharts());
    },

    /** @param {{ chartInstanceId: string|null }} row @returns {boolean} the plan has read the charts and the link points nowhere */
    chartMissing(row) { return this.state.loaded && this.rowView(row).status.state === 'missing'; },
    /** @param {{ chartInstanceId: string|null }} row @returns {boolean} the chart has no analysis */
    chartNoData(row) { return this.rowView(row).status.state === 'noData'; },
    /** @param {{ chartInstanceId: string|null }} row @returns {boolean} signals can be shown */
    chartOk(row) { return this.rowView(row).status.state === 'ok'; },
    /** @param {{ chartInstanceId: string|null }} row @returns {boolean} the chart has signals */
    hasLog(row) { return this.rowView(row).log.length > 0; },
    /** @param {{ chartInstanceId: string|null }} row @returns {string} the number of open signals */
    openText(row) { return this.t('openSignals', { count: this.rowView(row).openCount }); },
    /** @param {{ chartInstanceId: string|null }} row @returns {string} badge modifier: red with open signals, green without */
    badgeClass(row) { return this.rowView(row).openCount > 0 ? 'badge--error' : 'badge--success'; },
    /**
     * The name of the linked chart or '' without a link or while it is unknown.
     * @param {{ chartInstanceId: string|null }} row @returns {string}
     */
    chartName(row) {
      const info = this.state.charts.find((c) => c.instanceId === row.chartInstanceId);
      return info ? this.chartLabel(info) : '';
    },
    /**
     * The label of a chart in the pick list: its title or its module name.
     * @param {{ moduleId: string, title: string }} info @returns {string}
     */
    chartLabel(info) {
      return info.title !== '' ? info.title : this.t(info.moduleId === 'attribute-control-chart' ? 'chartAttribute' : 'chartVariables');
    },
    /** The charts of the pick list. @returns {Array<{ instanceId: string, label: string }>} */
    get chartOptions() {
      return this.state.charts.map((c) => ({ instanceId: c.instanceId, label: this.chartLabel(c) }));
    },
    /** @returns {boolean} there is a chart to link */
    get hasCharts() { return this.state.charts.length > 0; },
    /**
     * The log of a row as lines: open signals first, then the acknowledged
     * ones (newest first).
     * @param {{ chartInstanceId: string|null }} row
     * @returns {Array<{ key: string, point: string, rules: string, date: string, user: string, comment: string, open: boolean }>}
     */
    logLines(row) {
      const lang = ctx.i18n.getLanguage();
      return this.rowView(row).log.map((e) => ({
        key: String(e.index),
        point: String(e.index + 1),
        rules: e.rules.join(', '),
        date: e.date === '' ? '' : dateLabel(e.date, lang),
        user: e.user,
        comment: e.comment,
        open: !e.acknowledged,
      }));
    },
    /** @param {{ chartInstanceId: string|null }} row @returns {string} the chart module id or '' */
    chartModuleOf(row) { return this.state.charts.find((c) => c.instanceId === row.chartInstanceId)?.moduleId ?? ''; },
    /** @param {{ point: string }} line @returns {string} the title of the acknowledge dialog */
    ackTitle(line) { return this.t('ackTitle', { point: line.point }); },
    /** @param {boolean} open @returns {string} status text of a log line */
    lineState(open) { return this.t(open ? 'signalOpen' : 'signalAcknowledged'); },
  };
}
