/**
 * Tests for modules/ishikawa/domain/counts.js — causes per effective category
 * (sub-causes count in the category of their main cause, causes without one
 * under `none`) and per status.
 */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { categoryCounts, statusCounts } from '../../../js/modules/ishikawa/domain/counts.js';

/** @param {number} id @param {object} [o] */
const row = (id, o = {}) => ({ id, parentId: null, category: '', status: 'open', ...o });

suite('ishikawa counts', () => {
  const ROWS = [
    row(1, { category: 'man' }),
    row(2, { parentId: 1, status: 'confirmed' }),
    row(3, { category: 'method', status: 'testing' }),
    row(4, { status: 'rejected' }),
    row(5, { parentId: 99 }),
  ];

  test('categoryCounts: per effective category, without one under none', () => {
    assertDeepEqual(categoryCounts(ROWS), { man: 2, machine: 0, environment: 0, material: 0, measurement: 0, method: 1, none: 2 });
    assertDeepEqual(categoryCounts([]), { man: 0, machine: 0, environment: 0, material: 0, measurement: 0, method: 0, none: 0 });
  });

  test('statusCounts: per status', () => {
    assertDeepEqual(statusCounts(ROWS), { open: 2, testing: 1, confirmed: 1, rejected: 1 });
    assertDeepEqual(statusCounts([]), { open: 0, testing: 0, confirmed: 0, rejected: 0 });
  });
});
