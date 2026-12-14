/**
 * D.Mike — Control plan: the live link to the FMEA.
 *
 * The risks belong to the FMEA (`fmea`). This part reads them through the
 * instances service into the UI state `fmeaReads` — on mount, when a module is
 * added or removed and when the state of an FMEA instance changes — and shows
 * the risk a row is linked to (step / failure mode / cause). A link to an
 * instance or risk that is gone shows "not found" and stays until cleared
 * (ADR architecture/data-at-owner). Nothing of it is stored in the plan. A
 * read that finishes after a newer one was started is dropped (`readSeq`).
 */

/** The module whose risks a row can link. */
export const FMEA_MODULE = 'fmea';

/**
 * Only the fields of a read risk the plan shows.
 * @param {unknown} risks @returns {Array<{ id: string, step: string, failureMode: string, cause: string }>}
 */
function pickRisks(risks) {
  const str = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : '');
  return (Array.isArray(risks) ? risks : [])
    .filter((r) => r && typeof r === 'object' && typeof r.id === 'string' && r.id !== '')
    .map((r) => ({ id: r.id, step: str(r.step), failureMode: str(r.failureMode), cause: str(r.cause) }));
}

/** @type {import('./state.types.js').ControlPlanViewFn} */
export function fmeaView(ctx) {
  /** Counter of the reads: an older one never overwrites a newer one. */
  let readSeq = 0;
  /** @type {((e: { moduleId?: string }) => void)|null} */
  let onModules = null;
  /** @type {((path: unknown) => void)|null} */
  let onData = null;
  const isFmea = (/** @type {unknown} */ id) => (ctx.instances?.list({ modules: [FMEA_MODULE] }) ?? []).some((i) => i.instanceId === id);
  return {
    init() {
      this.reloadFmeas();
      onModules = (e) => { if (!e || e.moduleId === FMEA_MODULE) this.reloadFmeas(); };
      onData = (path) => {
        const m = typeof path === 'string' ? /^module:([^:]+)$/.exec(path) : null;
        if (m && isFmea(m[1])) this.reloadFmeas();
      };
      ctx.eventBus.on('module:added', onModules);
      ctx.eventBus.on('module:removed', onModules);
      ctx.eventBus.on('data:changed', onData);
    },
    destroy() {
      if (onModules) {
        ctx.eventBus.off('module:added', onModules);
        ctx.eventBus.off('module:removed', onModules);
      }
      if (onData) ctx.eventBus.off('data:changed', onData);
      onModules = null;
      onData = null;
      readSeq += 1;
    },

    /** Reads the risks of all FMEA instances again and refreshes the pick list. */
    reloadFmeas() {
      const seq = ++readSeq;
      const instances = ctx.instances;
      if (!instances) return;
      const infos = instances.list({ modules: [FMEA_MODULE] });
      Promise.all(infos.map((inst) => instances.read(inst.instanceId, { fields: ['risks'] })
        .then((r) => ({ instanceId: inst.instanceId, ok: Array.isArray(/** @type {any} */ (r)?.risks), risks: pickRisks(/** @type {any} */ (r)?.risks) }))
        .catch((err) => {
          console.warn('[control-plan] reading FMEA failed', inst.instanceId, err);
          return { instanceId: inst.instanceId, ok: false, risks: [] };
        })))
        .then((reads) => {
          if (seq !== readSeq) return;
          this.state.fmeas = infos.map((i) => ({ instanceId: i.instanceId, title: i.title ?? '' }));
          this.state.fmeaReads = reads;
          this.state.fmeaLoaded = true;
        });
    },

    /**
     * The state of the risk a row links to.
     * @param {{ fmea: { instanceId: string, riskId: string }|null }} row
     * @returns {{ state: 'unlinked'|'unknown'|'missing'|'ok', text: string }}
     *   `unknown` while the FMEAs are not read yet
     */
    riskView(row) {
      const link = row.fmea;
      if (!link) return { state: 'unlinked', text: '' };
      if (!this.state.fmeaLoaded) return { state: 'unknown', text: '' };
      const read = this.state.fmeaReads.find((r) => r.instanceId === link.instanceId);
      const risk = read?.risks.find((r) => r.id === link.riskId);
      if (!read || !read.ok || !risk) return { state: 'missing', text: '' };
      return { state: 'ok', text: [risk.step, risk.failureMode, risk.cause].filter((p) => p !== '').join(' / ') };
    },
    /** @param {{ fmea: object|null }} row @returns {boolean} the row links a risk */
    hasRisk(row) { return row.fmea !== null; },
    /** @param {{ fmea: object|null }} row @returns {boolean} the linked risk or its FMEA is gone */
    riskMissing(row) { return this.riskView(/** @type {any} */ (row)).state === 'missing'; },
    /** @param {{ fmea: object|null }} row @returns {string} step / failure mode / cause of the linked risk, '' otherwise */
    riskText(row) { return this.riskView(/** @type {any} */ (row)).text; },
    /** @returns {boolean} there is an FMEA to import from */
    get hasFmeas() { return this.state.fmeas.length > 0; },
    /** The FMEA instances of the pick list. @returns {Array<{ instanceId: string, label: string }>} */
    get fmeaOptions() {
      return this.state.fmeas.map((f) => ({ instanceId: f.instanceId, label: f.title !== '' ? f.title : this.t('fmeaDefaultName') }));
    },
    /**
     * Every risk of every FMEA as a pick entry: `FMEA: step / failure mode / cause`.
     * @returns {Array<{ key: string, instanceId: string, riskId: string, label: string }>}
     */
    get riskOptions() {
      return this.state.fmeaReads.flatMap((read) => {
        const info = this.state.fmeas.find((f) => f.instanceId === read.instanceId);
        const name = info && info.title !== '' ? info.title : this.t('fmeaDefaultName');
        return read.risks.map((r) => ({
          key: `${read.instanceId}:${r.id}`, instanceId: read.instanceId, riskId: r.id,
          label: `${name}: ${[r.step, r.failureMode, r.cause].filter((p) => p !== '').join(' / ') || r.id}`,
        }));
      });
    },
    /** @returns {boolean} there is a risk to link */
    get hasRiskOptions() { return this.riskOptions.length > 0; },
    /** @param {number} count rows imported @returns {void} tells the user how many rows came in */
    notifyImported(count) {
      ctx.notify(this.t(count === 0 ? 'importNone' : 'importDone', { count }), count === 0 ? 'info' : 'success');
    },
  };
}
