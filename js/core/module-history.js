/**
 * D.Mike — Verlauf je Modulinstanz (module-history.js)
 *
 * Reine Klasse ohne Alpine und DOM: zwei Stapel (Rückgängig, Wiederholen) und
 * optional einen offenen Schritt, in den alle Änderungen laufen, bis er
 * geschlossen wird (Tippen in einem Feld).
 *
 * Zwei Arten von Schritten:
 * - Abzug (`record(json)`): der Stapel hält Stände als JSON-Text, `undo()`/`redo()`
 *   liefern den zurückzuschreibenden Text.
 * - Umkehrung (`recordInverse(undo, redo)`): ein Schritt ist `{ undo: cmd[], redo: cmd[] }`,
 *   `undo()`/`redo()` liefern `{ kind: 'inverse', cmds }`.
 */
import { cloneState } from './plain-state.js';

/** @typedef {{ undo: object[], redo: object[] }} InverseStep */

/** @param {any} v @returns {boolean} */
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * `state` with every key that differs between `before` and `after` set as in
 * `after`; objects key by key, anything else as a whole. Key order as in `after`.
 * @param {any} state @param {any} before @param {any} after
 * @returns {any}
 */
function withChanges(state, before, after) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, v] of Object.entries(after)) {
    if (JSON.stringify(v) === JSON.stringify(before[k])) { if (k in state) out[k] = state[k]; }
    else if (isObject(v)) out[k] = withChanges(isObject(state[k]) ? state[k] : {}, isObject(before[k]) ? before[k] : {}, v);
    else out[k] = v;
  }
  return { ...out, ...Object.fromEntries(Object.entries(state).filter(([k]) => !(k in after))) };
}

/** Undo and redo stacks of one module instance, with an optional open step that collects changes until it is closed. */
export class ModuleHistory {
  /** @param {{ depth?: number }} [opts] Höchstzahl der Rückgängig-Schritte (Vorgabe 50) */
  constructor({ depth = 50 } = {}) {
    this._depth = depth;
    /** @type {Array<string|InverseStep>} */ this._undo = [];
    /** @type {Array<string|InverseStep>} */ this._redo = [];
    /** Der zuletzt von undo/redo bewegte Umkehrschritt (für `replaceInverse`). */
    /** @type {{ step: InverseStep, side: 'undo'|'redo' }|null} */ this._moved = null;
    /** @type {string|null} */ this._current = null;
    this._open = false;
    this._dirty = false;
    this._invalidateSteps();
  }

  _invalidateSteps() {
    this._tokens = { undo: Symbol(), redo: Symbol() };
  }

  /**
   * Neue Grundlage: beide Stapel leer, kein offener Schritt.
   * @param {string} json
   */
  reset(json) {
    this._invalidateSteps();
    this._undo = [];
    this._redo = [];
    this._current = json;
    this._open = false;
    this._dirty = false;
    this._moved = null;
  }

  /**
   * Meldet einen Schritt als Umkehr-Kommandos. In einem offenen Schritt
   * sammeln sich die Listen: `undo` kommt vorne dazu (neueste zuerst), `redo` hinten.
   * @param {object[]} undo Kommandos, die die Änderung zurücknehmen (in Ausführungsreihenfolge)
   * @param {object[]} redo Kommandos, die sie erneut ausführen
   */
  recordInverse(undo, redo) {
    this._invalidateSteps();
    this._moved = null;
    const top = this._undo.at(-1);
    if (this._open && this._dirty && top && typeof top === 'object') {
      top.undo = [...undo, ...top.undo];
      top.redo = [...top.redo, ...redo];
      return;
    }
    this._undo.push({ undo: [...undo], redo: [...redo] });
    if (this._undo.length > this._depth) this._undo.shift();
    this._redo = [];
    if (this._open) this._dirty = true;
  }

  /**
   * Ersetzt die Gegenrichtung des eben von `undo()`/`redo()` bewegten
   * Umkehrschritts: nach `undo()` dessen `redo`, nach `redo()` dessen `undo`.
   * Ohne bewegten Umkehrschritt: nichts.
   * @param {object[]} cmds
   */
  replaceInverse(cmds) {
    const m = this._moved;
    if (!m) return;
    this._invalidateSteps();
    m.step[m.side] = [...cmds];
  }

  /**
   * Legt den eben von `undo()`/`redo()` bewegten Umkehrschritt auf seinen alten
   * Stapel zurück (ein Schritt, dessen Ausführung scheiterte). Ohne bewegten
   * Umkehrschritt: nichts.
   */
  cancelMove() {
    const m = this._moved;
    if (!m) return;
    this._invalidateSteps();
    this._moved = null;
    if (m.side === 'redo') this._undo.push(/** @type {InverseStep} */ (this._redo.pop()));
    else this._redo.push(/** @type {InverseStep} */ (this._undo.pop()));
  }

  /**
   * Meldet einen neuen Stand. Gleicher Text wie der aktuelle: nichts. In einem
   * offenen Schritt ersetzt er dessen Ende.
   * @param {string} json
   */
  record(json) {
    this._moved = null;
    if (json === this._current) return;
    this._invalidateSteps();
    if (!this._open || !this._dirty) {
      this._undo.push(this._current);
      if (this._undo.length > this._depth) this._undo.shift();
      this._redo = [];
      if (this._open) this._dirty = true;
    }
    this._current = json;
  }

  /**
   * Insert a confirmed predecessor under a snapshot chain rooted at its result.
   * Keep the cursor and redo stack. At capacity the predecessor is the oldest
   * step, so it falls outside the history depth.
   * @param {string} before
   * @param {(snapshot: string) => boolean} matchesRoot
   * @returns {boolean} whether the retained chain has the expected root
   */
  prependSnapshot(before, matchesRoot) {
    const root = this._undo.length ? this._undo[0] : this._current;
    if (typeof root !== 'string' || !matchesRoot(root)
        || this._undo.some(step => typeof step !== 'string') || this._redo.some(step => typeof step !== 'string')) return false;
    if (before !== root && this._undo.length + this._redo.length < this._depth) {
      this._invalidateSteps();
      this._undo.unshift(before);
    }
    return true;
  }

  /**
   * Meldet einen Stand, der zum letzten Schritt gehört (eine Folgeänderung,
   * etwa ein automatisch erzeugter Plan): kein eigener Schritt, der Stapel
   * Wiederholen bleibt. Ohne Schritt ersetzt er die Grundlage.
   * With `viewKeys` (top-level keys of view fields such as the open tab) the
   * change also goes into the neighbouring states that differ from the current
   * one only in the view: it belongs to the last step that changed more.
   * @param {string} json
   * @param {string[]} [viewKeys]
   */
  amend(json, viewKeys = []) {
    this._moved = null;
    if (json !== this._current) this._invalidateSteps();
    if (viewKeys.length > 0 && this._current !== null && json !== this._current) this._amendViewSteps(json, viewKeys);
    this._current = json;
  }

  /** @param {string} json @param {string[]} viewKeys */
  _amendViewSteps(json, viewKeys) {
    const before = JSON.parse(/** @type {string} */ (this._current));
    const after = JSON.parse(json);
    const content = (/** @type {any} */ state) => JSON.stringify({ ...state, ...Object.fromEntries(viewKeys.map((k) => [k, null])) });
    const reference = content(before);
    for (const stack of [this._undo, this._redo]) {
      for (let i = stack.length - 1; i >= 0; i--) {
        const step = stack[i];
        if (typeof step !== 'string') break;
        const state = JSON.parse(step);
        if (content(state) !== reference) break;
        stack[i] = JSON.stringify(withChanges(state, before, after));
      }
    }
  }

  /**
   * Carries the difference between two states into every stored state of both
   * stacks (settings adopted from an older storage place: undo must keep them).
   * Inverse steps hold no states and stay as they are.
   * @param {object} before @param {object} after
   */
  carry(before, after) {
    this._invalidateSteps();
    const patch = (/** @type {string|InverseStep} */ step) => (typeof step === 'string'
      ? JSON.stringify(withChanges(JSON.parse(step), before, after)) : step);
    this._undo = this._undo.map(patch);
    this._redo = this._redo.map(patch);
  }

  /** @param {string} json @returns {boolean} ob `json` der aktuelle Stand ist */
  isCurrent(json) { return json === this._current; }

  /** Öffnet einen Schritt; ein bereits offener bleibt offen. */
  begin() {
    if (this._open) return;
    this._open = true;
    this._dirty = false;
  }

  /** The open step goes on with the last inverse step instead of starting a new one. */
  joinLast() {
    if (this._open && typeof this._undo.at(-1) === 'object') this._dirty = true;
  }

  /** Schließt den offenen Schritt; endet er auf dem Ausgangsstand, entsteht kein Eintrag. */
  end() {
    if (!this._open) return;
    if (this._dirty && this._undo.at(-1) === this._current) {
      this._invalidateSteps();
      this._undo.pop();
    }
    this._open = false;
    this._dirty = false;
  }

  /**
   * Inspect the step that would run after closing any open edit group.
   * @param {'undo'|'redo'} direction
   * @returns {{token: symbol, kind: 'snapshot', json: string}|{token: symbol, kind: 'inverse', cmds: object[]}|null}
   */
  previewStep(direction) {
    const stack = direction === 'undo' ? this._undo : this._redo;
    const dropsLast = direction === 'undo' && this._open && this._dirty && stack.at(-1) === this._current;
    const top = stack.at(dropsLast ? -2 : -1);
    if (top == null) return null;
    const token = this._tokens[direction];
    return typeof top === 'string'
      ? { token, kind: 'snapshot', json: top }
      : { token, kind: 'inverse', cmds: cloneState(top[direction]) };
  }

  /** @param {symbol} token @returns {boolean} whether the candidate still identifies the same step */
  isStepCurrent(token) {
    return token === this._tokens.undo || token === this._tokens.redo;
  }

  /** @param {symbol} token @param {object[]} [cmds] @returns {boolean} */
  finishStep(token, cmds) {
    if (!this.isStepCurrent(token)) return false;
    const direction = token === this._tokens.undo ? 'undo' : 'redo';
    const result = this[direction]();
    if (result === null) return false;
    if (cmds && typeof result === 'object') this.replaceInverse(cmds);
    return true;
  }

  /** Make an independent cursor for the visible offline draft. @returns {ModuleHistory} */
  fork() {
    const history = new ModuleHistory({ depth: this._depth });
    history.adopt(this);
    return history;
  }

  /** Adopt the confirmed position of a draft cursor. @param {ModuleHistory} source */
  adopt(source) {
    const copyStep = step => typeof step === 'string' || step === null ? step : { undo: [...step.undo], redo: [...step.redo] };
    this._undo = source._undo.map(copyStep);
    this._redo = source._redo.map(copyStep);
    this._current = source._current;
    this._open = source._open;
    this._dirty = source._dirty;
    this._moved = null;
    this._invalidateSteps();
  }

  /**
   * @returns {string|{ kind: 'inverse', cmds: object[] }|null} der zurückzuschreibende
   *   Stand bzw. die auszuführenden Umkehr-Kommandos, sonst null
   */
  undo() {
    this.end();
    this._moved = null;
    if (this._undo.length === 0) return null;
    this._invalidateSteps();
    const top = this._undo.at(-1);
    if (typeof top === 'object' && top !== null) {
      this._redo.push(this._undo.pop());
      this._moved = { step: top, side: 'redo' };
      return { kind: 'inverse', cmds: [...top.undo] };
    }
    this._redo.push(this._current);
    this._current = /** @type {string} */ (this._undo.pop());
    return this._current;
  }

  /**
   * @returns {string|{ kind: 'inverse', cmds: object[] }|null} der zurückzuschreibende
   *   Stand bzw. die auszuführenden Kommandos, sonst null
   */
  redo() {
    this.end();
    this._moved = null;
    if (this._redo.length === 0) return null;
    this._invalidateSteps();
    const top = this._redo.at(-1);
    if (typeof top === 'object' && top !== null) {
      this._undo.push(this._redo.pop());
      this._moved = { step: top, side: 'undo' };
      return { kind: 'inverse', cmds: [...top.redo] };
    }
    this._undo.push(this._current);
    this._current = /** @type {string} */ (this._redo.pop());
    return this._current;
  }

  /** @returns {boolean} ob ein Schritt offen ist */
  get isOpen() { return this._open; }

  /** @returns {boolean} */
  get canUndo() { return this._undo.length > 0; }

  /** @returns {boolean} */
  get canRedo() { return this._redo.length > 0; }
}
