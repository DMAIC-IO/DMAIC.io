/**
 * D.Mike — Einhänger der Diagramm-Widgets (chart-mount.js)
 *
 * Hüllt chartManager.create/update/destroy ein; gezeichnet wird weiter vom
 * SVG-Chart-Framework. Gespeicherte Editor-Einstellungen (`value`) liegen
 * über der Konfiguration des Moduls; Editor-Änderungen gehen über
 * `value.set` zurück. Ohne Wertbindung entscheidet der chartManager des
 * Hosts (Modul: nichts speichern, Kachel: Kachelbindung).
 */
import { isReadOnlyError } from '../core/write-guard.js';
import { checkValue } from '../core/model.js';
import { applyEdits, diffEdits, ownedKeys, pickShown, rekeyEdits } from './chart-edits.js';
import { LABEL_EDIT_KEYS } from '../core/chart/edit-bound-chart-manager.js';

/**
 * Titel und Achsentitel der Modulkonfiguration: die automatischen Werte, die der
 * Editor als Platzhalter zeigt und bei einem geleerten Feld wieder einsetzt.
 * @param {any} chart @param {any} cfg Konfiguration des Moduls ohne Einstellungen
 */
function setAutoLabels(chart, cfg) {
  /** @type {Record<string, any>} */
  const auto = {};
  for (const k of LABEL_EDIT_KEYS) if (cfg && k in cfg) auto[k] = cfg[k];
  chart._autoLabels = auto;
}

/** Bearbeitbare Elemente, deren Fokus einen Verlaufsschritt offen hält (wie in template-module.js). */
const EDITABLE = 'input, textarea, select, [contenteditable]';

/**
 * Bedienung des Diagramms beendet die Eingabe in einem Feld außerhalb, wie ein
 * Klick daneben: Typen, die beim Drücken den Standard unterdrücken (gegen
 * Textauswahl beim Ziehen), lassen den Fokus sonst im Feld, und dessen offener
 * Verlaufsschritt nähme das Kommando mit auf.
 * @param {HTMLElement} root Wirtselement des Widgets
 */
function leaveField(root) {
  const el = root.ownerDocument?.activeElement;
  if (el instanceof HTMLElement && !root.contains(el) && el.matches(EDITABLE)) el.blur();
}

/**
 * Did an item that had no key get one (a user write gave its datasets row an id)?
 * Compared by index: the write that assigns ids does not reorder the items.
 * @param {any} before items the chart showed @param {any} now items of the new config
 * @returns {boolean}
 */
function keysAppeared(before, now) {
  return Array.isArray(before) && Array.isArray(now)
    && now.some((/** @type {any} */ it, /** @type {number} */ i) => it?.key != null && before[i] != null && before[i].key == null);
}

/**
 * The items to move stored names to keys by: the new items, and for an item that
 * just got its key also its name before (a column renamed in the same change).
 * Matched by index only when the number of items stayed the same.
 * @param {any[]} before @param {any[]} now @returns {any[]}
 */
function rekeyItems(before, now) {
  if (!Array.isArray(before) || before.length !== now.length) return now;
  const extra = now
    .map((/** @type {any} */ it, /** @type {number} */ i) => (it?.key != null && before[i]?.key == null && before[i]?.name !== it.name
      ? { key: it.key, name: before[i]?.name } : null))
    .filter(Boolean);
  return [...now, ...extra];
}

/**
 * @param {any} widget Beschreibung aus chartWidget
 * @param {(config: any, services?: any) => any} [toChart] geprüfte Konfiguration → Form des Typs (mit den Diensten des Widgets)
 * @returns {(root: HTMLElement, w: { props: any, value: any, services: any, effect: Function, command?: (name: string, args: object) => Promise<any> }) => { destroy: () => void }}
 */
export function chartMount(widget, toChart = (c) => c) {
  const { editable } = widget;
  const roles = widget.roles ?? [];
  return function mount(root, { props, value, services, effect, command }) {
    const cm = services.chartManager;
    /** @type {{ chart: any, token: object|null, pending: any }} */
    let slot = { chart: null, token: null, pending: null };
    let alive = true;
    /** @type {any} */
    let shown = null;
    /** @type {string|null} */
    let written = null;
    /** @type {string|null} */
    let lastCfg = null;
    /** Modulkonfiguration, die das Diagramm gerade zeigt. @type {any} */
    let applied = null;
    /** Ein Neuzeichnen wartet, bis der Druck auf ein Editorelement vorbei ist. */
    let held = false;
    /** Zuletzt angewandte Einstellungen: entfallene Schlüssel müssen beim Aktualisieren zurückgesetzt werden. */
    let appliedEdits = {};

    const release = () => {
      const { chart } = slot;
      slot = { chart: null, token: null, pending: null };
      shown = null;
      if (chart) cm?.destroy(chart);
    };

    // Die Übernahme ist keine Bedienung: mit Verlauf läuft sie über `amend` und wird
    // nie ein eigener Schritt, auch wenn das Widget erst nach einer Bedienung einhängt.
    // Ohne Alteintrag kein `amend`: es zeichnete sonst eine offene Änderung vorzeitig auf.
    const old = legacyEntry(props, value, services, editable);
    const amend = services.history?.amend;
    // `everyStep`: der Alteintrag ist danach weg, Rückgängig muss die Einstellungen behalten.
    if (old && amend) amend(() => adoptLegacy(props, value, services, editable, old), { everyStep: true });
    // Without history the adoption still is no user action: it assigns no datasets row ids.
    else if (old) (value.asAuto ?? ((/** @type {() => void} */ f) => f()))(() => adoptLegacy(props, value, services, editable, old));

    /** Konfiguration ohne die Rollenzuordnung (sie gehört nicht zum Diagrammtyp). @returns {any} */
    const plainConfig = () => {
      const c = props.config;
      if (!c || !roles.length) return c;
      const { commands: _commands, commandArgs: _commandArgs, ...rest } = c;
      return rest;
    };

    /** Belegte Rollen der Konfiguration; unbekannte Rollen werfen. @param {any} c @returns {string[]} */
    const boundRoles = (c) => {
      const given = Object.keys(c?.commands ?? {});
      const bad = given.find((r) => !roles.includes(r));
      if (bad !== undefined) throw new Error(`invalid role "${bad}" in config.commands of ${widget.name}; allowed: ${roles.join(', ')}`);
      return given.filter((r) => c.commands[r]);
    };

    /** Rückfrage nach einem abgelehnten Kommando: Diagramm zeigt wieder, was das Modell hält. */
    const redraw = () => {
      const cfg = plainConfig();
      if (!cfg || !cm) return;
      const config = build(cfg, value ? (value.get() ?? {}) : {});
      if (slot.chart) { cm.update(slot.chart, config); slot.chart.refreshEditor?.(); shown = pickShown(slot.chart.config, editable, cfg); } else if (slot.token) slot.pending = config;
    };

    /**
     * Bedienung des Diagramms meldet eine Rolle: Kommando des Moduls, Fehler übersetzt über notify.
     * @param {string} role @param {object} args @returns {Promise<void>}
     */
    const onCommand = async (role, args) => {
      const c = props.config;
      const name = c?.commands?.[role];
      if (!name) return;
      leaveField(root);
      const r = await command(name, { ...(c.commandArgs ?? {}), ...args });
      if (!alive || !r || r.ok !== false) return;
      if (!r.cancelled) {
        console.warn(`${widget.name}: command ${name} failed`, r.error);
        if (isReadOnlyError(r.error)) services.notify?.(r.error.message, 'info');
        else services.notify?.(services.i18n.t('common.widget.commandRejected'), 'error');
      }
      redraw();
    };

    /**
     * Konfiguration in der Form des Typs, mit den Rückmeldungen des Widgets.
     * @param {any} cfg ohne Rollenzuordnung @param {Record<string, any>} edits
     * @returns {any}
     */
    const build = (cfg, edits) => {
      const config = toChart(applyEdits(cfg, edits, editable, ownedKeys(cfg)), services);
      if (value) config.onEditorChange = onEditorChange;
      const bound = roles.length ? boundRoles(props.config) : [];
      if (bound.length) { config.commandRoles = bound; config.onCommand = onCommand; }
      return config;
    };

    /** @param {any} chart */
    const onEditorChange = (chart) => {
      // Wartet ein Neuzeichnen, zeigt das Diagramm noch die vorige Konfiguration: ihr gilt die Änderung.
      const cfg = held ? applied : plainConfig();
      if (!cfg || !shown || !value) return;
      // Closed project: the chart shows the change (zoom, axis), nothing is stored.
      if (services.stateManager?.isCompleted?.() === true) return;
      const after = pickShown(chart.config, editable, cfg);
      const diff = diffEdits(value.get(), shown, after, editable, ownedKeys(cfg), cfg);
      const { cleared } = diff;
      // Settings never stay on a series name: a renamed column would lose them.
      const next = rekeyEdits(diff.next, cfg[editable.items ?? 'series']) ?? diff.next;
      written = JSON.stringify(next);
      if (!value.set(next)) { written = null; restore(chart, cfg, after); return; }
      // The write may give the series keys (row ids); the config shows them a moment later.
      const itemsBefore = cfg[editable.items ?? 'series'];
      if (Array.isArray(itemsBefore) && itemsBefore.some((/** @type {any} */ it) => it?.key == null)) setTimeout(() => rekeyAfterKeys(itemsBefore), 0);
      // Das Feld bringt den Wert in seine Form (Schlüsselreihenfolge des Schemas): verglichen wird mit dem gespeicherten.
      written = JSON.stringify(value.get() ?? {});
      // Das Diagramm zeigt die Schreibung schon; ein späteres Entfallen (Rückgängig) muss sie zurücksetzen.
      appliedEdits = JSON.parse(written);
      if (cleared.length) cm.update(chart, Object.fromEntries(cleared.map((k) => [k, cfg[k] ?? ''])));
      // Ein geleerter Reihenname heißt wieder der Name der Modulkonfiguration.
      const items = editable.items ?? 'series';
      if (Array.isArray(chart.config[items]) && chart.config[items].some((/** @type {any} */ s, /** @type {number} */ i) => s?.name === '' && !!cfg[items]?.[i]?.name)) {
        cm.update(chart, { [items]: build(cfg, value.get() ?? {})[items] });
        chart.refreshEditor?.();
      }
      shown = pickShown(chart.config, editable, cfg);
    };

    /**
     * Nach einer abgelehnten Editor-Änderung zeigt das Diagramm wieder, was das Modell hält.
     * @param {any} chart @param {any} cfg @param {Record<string, any>} after
     */
    const restore = (chart, cfg, after) => {
      const patch = build(cfg, value.get() ?? {});
      const stale = editable.base.filter((/** @type {string} */ k) => after[k] !== undefined && patch[k] === undefined);
      resetToDefaults(chart, patch, stale, cfg, cm);
      cm.update(chart, patch);
      chart.refreshEditor?.();
      shown = pickShown(chart.config, editable, cfg);
    };

    /**
     * Series that just got keys (a user write gave their rows ids) take over the
     * settings stored under their names, in the step of that write.
     * @param {any} before items the settings were written for
     * @param {any} [now] items now (default: the current config)
     * @returns {boolean} whether settings moved
     */
    const rekeyAfterKeys = (before, now = plainConfig()?.[editable.items ?? 'series']) => {
      if (!alive || !value || !keysAppeared(before, now) || services.stateManager?.isCompleted?.() === true) return false;
      const edits = value.get() ?? {};
      const moved = rekeyEdits(edits, rekeyItems(before, now));
      if (!moved || moved === edits) return false;
      (amend ?? ((/** @type {() => void} */ f) => f()))(() => value.set(moved));
      return true;
    };

    const draw = () => {
      const cfg = plainConfig();
      let edits = value ? (value.get() ?? {}) : {};
      // A user write just gave the series keys (row ids): settings stored under their names
      // move to the keys in the same undo step. Opening a project gives no keys, so it writes nothing.
      const itemsKey = editable.items ?? 'series';
      if (cfg && rekeyAfterKeys(applied?.[itemsKey], cfg[itemsKey])) edits = value.get() ?? {};
      const editsJson = JSON.stringify(edits);
      const cfgJson = JSON.stringify(props.config ?? null);
      if (!cfg || !cm) { release(); lastCfg = null; return; }
      // Die eigene Schreibung zeigt das Diagramm schon — nicht neu zeichnen (Editor bleibt offen).
      if (slot.chart && editsJson === written && cfgJson === lastCfg) { written = null; return; }
      // Neue Reihen und Linien brauchen neue Editorzeilen. Beim Druck auf ein Editorelement
      // wartet beides, sonst ginge der Klick verloren oder träfe abgelöste Objekte.
      if (slot.chart?.holdDuringEditorPress?.(drawHeld)) { held = true; return; }
      held = false;
      applied = cfg;
      written = null;
      lastCfg = cfgJson;
      const config = build(cfg, edits);
      const owned = ownedKeys(cfg);
      const vanished = editable.base.filter((/** @type {string} */ k) => appliedEdits[k] !== undefined && edits[k] === undefined && !owned.has(k) && !(k in config));
      appliedEdits = edits;
      if (slot.token) {
        if (slot.chart) { resetToDefaults(slot.chart, config, vanished, cfg, cm); cm.update(slot.chart, config); setAutoLabels(slot.chart, cfg); slot.chart.refreshEditor?.(); shown = pickShown(slot.chart.config, editable, cfg); } else slot.pending = config;
        return;
      }
      const token = {};
      slot = { chart: null, token, pending: null };
      root.replaceChildren();
      Promise.resolve(cm.create(root, widget.chartType, config)).then((chart) => {
        if (!alive || slot.token !== token) { if (chart) cm.destroy(chart); return; }
        if (!chart) { slot = { chart: null, token: null, pending: null }; return; }
        slot.chart = chart;
        if (slot.pending) { cm.update(chart, slot.pending); slot.pending = null; }
        setAutoLabels(chart, plainConfig());
        shown = pickShown(chart.config, editable, plainConfig());
      }, (err) => {
        if (slot.token === token) slot = { chart: null, token: null, pending: null };
        console.warn('chart create failed', err);
      });
    };
    const drawHeld = () => { if (alive && held) draw(); };
    effect(draw);

    return { destroy() { alive = false; release(); } };
  };
}

/**
 * Reset vanished settings (Undo, Reset, Import) to the value the chart would
 * have without them: the module's value, else what `chartManager.create`
 * would give a new chart — the Settings defaults (font sizes, `bgColor`,
 * `showLegend`) over the type's defaults. `update` only merges; a missing key
 * would otherwise stay. The chart itself is kept (no re-create): identity,
 * open editor/popout, zoom and listeners stay, and nothing is written back.
 * @param {any} chart @param {any} patch @param {string[]} keys @param {any} cfg
 * @param {any} cm chart manager of the widget (`settingsDefaults`, if it has one)
 * @returns {void}
 */
function resetToDefaults(chart, patch, keys, cfg, cm) {
  if (!keys.length) return;
  /** @type {Record<string, any>} */
  let defaults = {};
  try {
    // Same merge as in create: Settings defaults as config, type defaults beneath.
    const settings = typeof cm?.settingsDefaults === 'function' ? cm.settingsDefaults() : (chart.context?.fontDefaults ?? {});
    const probe = new chart.constructor(document.createElement('div'), { ...settings }, chart.context);
    defaults = { ...probe.config };
    probe.destroy?.();
  } catch { /* without type defaults the module's value stays the fallback */ }
  for (const k of keys) patch[k] = cfg[k] !== undefined ? cfg[k] : defaults[k];
}

/**
 * Der nicht leere Eintrag aus `chartEdits` der Projektebene, den das Widget
 * übernehmen soll; sonst null. Eine Einstellung, die das Schema nicht annimmt,
 * gehört nicht dazu: sie bleibt auf der Projektebene und hält die übrigen nicht auf.
 * @param {any} props @param {any} value @param {any} services @param {{ base: readonly string[] }} editable
 * @returns {Record<string, any>|null}
 */
function legacyEntry(props, value, services, editable) {
  const key = props.legacyEditKey;
  const sm = services.stateManager;
  if (!value || !key || !sm?.getChartEdits) return null;
  const old = sm.getChartEdits(services.instanceId, key);
  const usable = Object.entries(old ?? {}).filter(([k, v]) => !editable.base.includes(k) || isValidEdit(value, k, v));
  return usable.length > 0 ? Object.fromEntries(usable) : null;
}

/** @param {any} value @param {string} key @param {any} v @returns {boolean} does the schema accept this one setting? */
function isValidEdit(value, key, v) {
  try {
    checkValue(value.spec, value.name, { [key]: v });
    return true;
  } catch {
    return false;
  }
}

/**
 * Einen Eintrag aus `chartEdits` der Projektebene feldweise übernehmen — bei
 * gleichem Schlüssel gewinnt der Alteintrag, wie in der Altform gespeicherte
 * Einstellungen die Konfiguration überschrieben — und ihn danach dort
 * entfernen. Geschrieben wird nur, wenn ein übernommener Schlüssel fehlt oder
 * einen anderen Wert hat.
 * @param {any} props @param {any} value @param {any} services @param {{ base: readonly string[] }} editable
 * @param {Record<string, any>} old Alteintrag aus `legacyEntry`
 * @returns {void}
 */
function adoptLegacy(props, value, services, editable, old) {
  const key = props.legacyEditKey;
  const sm = services.stateManager;
  const picked = Object.fromEntries(Object.entries(old).filter(([k]) => editable.base.includes(k)));
  const current = value.get() ?? {};
  const changes = Object.keys(picked).some((k) => !(k in current) || JSON.stringify(current[k]) !== JSON.stringify(picked[k]));
  if (changes && !value.set({ ...current, ...picked })) return;
  for (const k of Object.keys(old)) sm.setChartEdit(services.instanceId, key, k, null);
}
