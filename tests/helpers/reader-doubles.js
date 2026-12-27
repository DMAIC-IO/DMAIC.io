/** Shared doubles of the worksheet reader for unit tests. */
import { readWorksheetState } from './legacy-worksheet-read.js';

/** Ein Leser-Doppel, das jeden Aufruf protokolliert und aus einer eigenen Map liest. */
export function recordingReader(states, fail = null) {
  const calls = [];
  const read = (id, options) => {
    calls.push([id, options]);
    if (fail) { const e = new Error(fail); e.code = fail; throw e; }
    if (!(id in states)) { const e = new Error('unknown_instance'); e.code = 'unknown_instance'; throw e; }
    return readWorksheetState(states[id], options);
  };
  return { calls, read };
}

/** Ein stateManager, dessen getModuleState wirft: gelesen wird nur über den Leser. */
export function strictStateManager(phases) {
  return {
    get(path) {
      if (path === 'phases') return phases;
      if (path.startsWith('phases.')) return phases[path.slice('phases.'.length)] ?? [];
      return undefined;
    },
    getModuleState() { throw new Error('getModuleState must not be called'); },
  };
}

/** One stored worksheet with a numeric and a text column. */
export const STORED = {
  'ws-1': { sheets: [{ id: 'sheet-1', name: 'Tabelle', state: { rowCount: 3, columns: [
    { id: 'c-x', name: 'X', shortName: 'X', type: 'numeric', unit: 'mm', roleManual: true, role: 'continuous',
      format: { decimals: 2 }, meta: { a: 1 }, values: [1, null, 3] },
    { id: 'c-cat', name: 'Cat', shortName: 'C', type: 'text', values: ['a', 'b'] },
  ] } }] },
};
