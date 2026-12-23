/**
 * D.Mike — Project charter: view part "header data" (viewmodel/header.js)
 *
 * The fields are bound in the template with `x-field`; this part only marks a
 * planned end that lies before the start.
 */
import { endsBeforeStart } from '../domain/header.js';

/** @type {import('./state.types.js').ProjectCharterViewFn} */
export const headerView = () => ({
  /** Is the planned end before the start? @returns {boolean} */
  endIsBeforeStart() { return endsBeforeStart(this.model.header); },
});
