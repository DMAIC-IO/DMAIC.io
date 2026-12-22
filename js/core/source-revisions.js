/**
 * D.Mike — Revision counters of the reader `Source` (source-revisions.js)
 *
 * The Alpine-free half of `core/source.js`: one counter per instance, `'*'`
 * for events that concern every reader and `'#list'` for any change (column
 * lists). `touch(key)` reads a counter, the bump functions raise it. The
 * counters are a plain object until `useReactivity` wraps them; `source.js`
 * does that on import with `Alpine.reactive`, so in the app every `computed`
 * that reads through `touch` recomputes when a counter moves. Without that
 * import (node unit tests) the counters still count, nothing is reactive.
 */

/**
 * Zähler je Arbeitsblatt-Instanz; `'*'` zählt Ereignisse, die alle betreffen, `'#list'` jede Änderung (Spaltenlisten).
 * @type {Record<string, number>}
 */
let rev = { '*': 0, '#list': 0 };
const installed = new WeakSet();

/**
 * Make the counters reactive (only `source.js`, on import). The current
 * values carry over: `reactive` wraps the same object.
 * @param {(target: object) => object} reactive  e.g. `Alpine.reactive`
 * @returns {void}
 */
export function useReactivity(reactive) { rev = /** @type {Record<string, number>} */ (reactive(rev)); }

/**
 * Den Zähler `key` (und `'*'`) lesen: im Effekt eines `computed` hängt der
 * Aufrufer damit an dessen Änderungen.
 * @param {string} key  Instanz-Id oder `'#list'`
 * @returns {void}
 */
export function touch(key) { void rev['*']; void rev[key]; }

/** @param {string} key */
function bump(key) { rev[key] = (rev[key] ?? 0) + 1; if (key !== '#list') rev['#list'] += 1; }

/** Arbeitsblatt-Instanzen: ihren Zähler erhöhen Kommando und Ereignis, nicht das Speichern. */
const worksheetIds = new Set();

/**
 * Worksheets whose command has raised the counter and whose event is still to
 * come: `true` if readers have seen everything the event reports.
 * @type {Map<string, boolean>}
 */
const announced = new Map();

/**
 * Nur den Zähler einer Instanz erhöhen: Leser genau dieser Instanz lesen neu,
 * Spaltenlisten (`'#list'`) bleiben.
 * @param {string} id
 */
export function bumpInstance(id) { rev[id] = (rev[id] ?? 0) + 1; }

/**
 * Alle Leser neu rechnen lassen (`rev['*']`). Für das Vorladen: liefert der
 * Leser bis zum Laden des Arbeitsblatt-Moduls `null`, rechnen danach alle
 * `computed` neu.
 * @returns {void}
 */
export function bumpWorksheetRevisions() { bump('*'); }

/**
 * Den Zähler einer Arbeitsblatt-Instanz sofort erhöhen (und `'#list'`): Leser
 * dieser Instanz sind ab jetzt veraltet und lesen beim nächsten Zugriff neu.
 * Das Arbeitsblatt ruft das synchron nach jedem Kommando; sein Ereignis
 * `worksheet:dataChanged` bleibt je Frame zusammengefasst. It raises the
 * counter again only if readers may have seen an older state in between:
 * after `again`, or if the saved state was written after the command.
 * @param {string} instanceId
 * @param {{ again?: boolean }} [opts] `again`: a whole state was loaded, the
 *   worksheet may not show it yet
 * @returns {void}
 */
export function bumpWorksheetRevision(instanceId, { again = false } = {}) {
  if (!instanceId) return;
  worksheetIds.add(instanceId);
  announced.set(instanceId, !again && announced.get(instanceId) !== false);
  bump(instanceId);
}

/**
 * Den Zähler an den Bus hängen; je Bus nur einmal wirksam.
 * @param {{ on: (event: string, fn: Function) => void }} eventBus
 * @param {{ isWorksheet?: (instanceId: string) => boolean }} [opts]
 *   `isWorksheet` erkennt ein Arbeitsblatt auch vor seinem ersten Ereignis
 *   (nach dem Neuladen): sein Speichern (etwa nach einem Ansichtskommando)
 *   lässt die Leser dann nicht neu rechnen.
 * @returns {void}
 */
export function installWorksheetRevisions(eventBus, { isWorksheet } = {}) {
  if (installed.has(eventBus)) return;
  installed.add(eventBus);
  const sheet = (/** @type {string} */ id) => worksheetIds.has(id) || isWorksheet?.(id) === true;
  eventBus.on('worksheet:dataChanged', (p) => {
    if (!p?.instanceId) return;
    worksheetIds.add(p.instanceId);
    const seen = announced.get(p.instanceId) === true;
    announced.delete(p.instanceId);
    if (!seen) bump(p.instanceId);
  });
  // Gespeicherter Stand einer anderen Instanz (Speichern, Schreiben ohne Mount): ihre Leser lesen neu.
  eventBus.on('data:changed', (path) => {
    const id = typeof path === 'string' && /^module:[^:]+$/.test(path) ? path.slice(7) : null;
    if (id && announced.has(id)) announced.set(id, false);
    if (id && !sheet(id)) bumpInstance(id);
  });
  eventBus.on('module:removed', (p) => {
    if (p?.instanceId) bump(p.instanceId);
    if (p?.moduleId) bumpInstance(`#module:${p.moduleId}`);
  });
  eventBus.on('state:remote-changed', (p) => { for (const id of p?.instanceIds ?? []) bump(id); });
  eventBus.on('module:added', (p) => {
    // Leser von `list({ modules })`; Spaltenlisten (`'#list'`) bleiben bei anderen Modulen stehen.
    if (p?.moduleId) bumpInstance(`#module:${p.moduleId}`);
    if (p?.moduleId === 'worksheet') { if (p.instanceId) worksheetIds.add(p.instanceId); bump('#list'); }
  });
  for (const ev of ['project:imported', 'project:switched', 'project:rehydrated']) eventBus.on(ev, () => bump('*'));
}
