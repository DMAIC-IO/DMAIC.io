/**
 * D.Mike — Aufgabenliste: Model.
 *
 * Die Aufgaben (`items`) sind Inhalt; Status- und Verantwortlichenfilter,
 * Suche und Sortierung sind Ansichtsfelder — gespeichert, aber nicht im
 * Lesezustand der API. `time` und `duration` eines Eintrags setzt
 * nur der Kalender (Beginn und Dauer des Aufgabentermins); fehlen sie, nimmt
 * er 09:00 und 30 Minuten. `priority` und `kind` sind freiwillig (`''`);
 * `created` setzt `addTodo`, Aufgaben aus älteren Ständen haben es leer.
 * Ohne DOM, ohne i18n.
 *
 * Gespeichert: `{ _schema, items, filterStatus, filterOwner, search, sortCol,
 * sortAsc }`. Dass jede id nichtleer und eindeutig ist, sichert die
 * Invariante `itemIds` — beim Laden repariert, beim Schreiben abgelehnt.
 * `moveTodo.to` ist der ENDINDEX.
 */
import { defineModel, command, list, object, text, oneOf, boolean, number, time, date, idOf, index } from '../../../core/model.js';
import { uid } from '../../../core/uid.js';
import { requireForm } from '../../../core/validate.js';
import { todayISO } from '../../../core/local-date.js';
import { from0, from10, fillItemIds } from './migrations.js';
import { statusCounts } from './list.js';

export { STATUSES, PRIORITIES, KINDS, SORT_COLUMNS } from './list.js';

/**
 * Der Eintrag zu einer id; `idOf` hat sie schon geprüft.
 * @param {{ items: Array<{ id: string }> }} m @param {string} id
 * @returns {any}
 */
const itemOf = (m, id) => m.items.find((i) => i.id === id);

export const State = defineModel({
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': from10 },
  fields: {
    /** die Aufgaben in gespeicherter Reihenfolge */
    items: list(object({
      id: text(),
      text: text(),
      owner: text(),
      due: text(),
      status: oneOf(['open', 'in-progress', 'done', 'blocked']),
      cal: boolean(),
      // Optional, like every field added in 1.1: an agent may still set `items`
      // in the form of 1.0; a missing value counts as empty.
      priority: oneOf(['', 'A', 'B', 'C'], { optional: true }),
      kind: oneOf(['', 'task', 'decision', 'info'], { optional: true }),
      created: date({ empty: true, optional: true }),
      time: time({ step: 5, optional: true }),
      duration: number({ integer: true, min: 5, optional: true }),
    }), { bulk: true }),
  },
  view: {
    filterStatus: oneOf(['all', 'open', 'in-progress', 'done', 'blocked']),
    filterOwner: text({ default: 'all' }),
    search: text(),
    sortCol: oneOf(['text', 'owner', 'priority', 'kind', 'created', 'due', 'status', 'manual'], { default: 'due' }),
    sortAsc: boolean({ default: true }),
  },
  invariants: {
    itemIds: {
      fields: ['items'],
      test(m) {
        const ids = m.items.map((i) => i.id);
        return ids.every((id) => id !== '') && new Set(ids).size === ids.length;
      },
      repair(m) { fillItemIds(m._v.items); },
    },
  },
  commands: {
    addTodo: command({
      returns: text(),
      run() {
        const id = uid();
        this.items.push({ id, text: '', owner: '', due: '', status: 'open', cal: false, priority: '', kind: '', created: todayISO() });
        return id;
      },
    }),
    setTodoText: command({
      params: { itemId: idOf('items'), text: text() },
      run({ itemId, text: value }) { itemOf(this, itemId).text = value; },
    }),
    setTodoOwner: command({
      params: { itemId: idOf('items'), owner: text() },
      run({ itemId, owner }) { itemOf(this, itemId).owner = owner; },
    }),
    setTodoDue: command({
      params: { itemId: idOf('items'), isoDate: date({ empty: true }) },
      run({ itemId, isoDate }) { itemOf(this, itemId).due = isoDate; },
    }),
    setTodoStatus: command({
      params: { itemId: idOf('items'), status: oneOf(['open', 'in-progress', 'done', 'blocked']) },
      run({ itemId, status }) { itemOf(this, itemId).status = status; },
    }),
    setTodoCalendar: command({
      params: { itemId: idOf('items'), inCalendar: boolean() },
      run({ itemId, inCalendar }) { itemOf(this, itemId).cal = inCalendar; },
    }),
    setTodoPriority: command({
      params: { itemId: idOf('items'), priority: oneOf(['', 'A', 'B', 'C']) },
      run({ itemId, priority }) { itemOf(this, itemId).priority = priority; },
    }),
    setTodoKind: command({
      params: { itemId: idOf('items'), kind: oneOf(['', 'task', 'decision', 'info']) },
      run({ itemId, kind }) { itemOf(this, itemId).kind = kind; },
    }),
    removeTodo: command({
      params: { itemId: idOf('items') },
      run({ itemId }) {
        this.items.splice(this.items.findIndex((i) => i.id === itemId), 1);
      },
    }),
    moveTodo: command({
      params: {
        itemId: idOf('items'),
        to: index('items', { afterRemovalFrom: 'items' }),
        shownIds: list(text(), { optional: true }),
      },
      run({ itemId, to, shownIds }) {
        // Mit `shownIds` (die angezeigte Folge) wird sie zuerst die
        // gespeicherte; Ausgeblendete folgen in ihrer bisherigen Folge.
        let order = this.items.slice();
        if (shownIds) {
          // Die gezogene Aufgabe muss unter den angezeigten sein; eine leere
          // Folge zeigt nichts und ist damit ebenfalls abgelehnt.
          requireForm('shownIds', shownIds, shownIds.includes(itemId), 'a list of shown task ids that contains itemId');
          const byId = new Map(order.map((i) => [i.id, i]));
          const shown = [...new Set(shownIds)].filter((id) => byId.has(id)).map((id) => byId.get(id));
          requireForm('to', to, to < shown.length, 'a position among the shown tasks');
          const shownSet = new Set(shown);
          order = [...shown, ...order.filter((i) => !shownSet.has(i))];
        }
        const from = order.findIndex((i) => i.id === itemId);
        if (from === to) return;
        const [moved] = order.splice(from, 1);
        order.splice(to, 0, moved);
        this.items = order;
        this.sortCol = 'manual';
      },
    }),
    // Spaltenkopf: dieselbe Spalte dreht die Richtung, eine andere beginnt
    // aufsteigend. Nur Ansicht; nicht im API-Katalog.
    sortBy: command({
      api: false,
      params: { column: oneOf(['text', 'owner', 'priority', 'kind', 'created', 'due', 'status']) },
      run({ column }) {
        if (this.sortCol === column) {
          this.sortAsc = !this.sortAsc;
        } else {
          this.sortCol = column;
          this.sortAsc = true;
        }
      },
    }),
    updateTodo: command({
      params: {
        itemId: idOf('items'),
        text: text({ optional: true }),
        due: date({ empty: true, optional: true }),
        time: time({ step: 5, optional: true }),
        duration: number({ integer: true, min: 5, optional: true }),
      },
      run({ itemId, ...changes }) {
        Object.assign(itemOf(this, itemId), changes);
      },
    }),
  },
  derived: {
    /**
     * The number of items per status (open, in-progress, done, blocked),
     * as the tile shows them.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {Record<string, number>}
     */
    statusCounts() {
      return statusCounts(this.items);
    },
  },
});
