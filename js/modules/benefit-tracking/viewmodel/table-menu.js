/**
 * D.Mike — Benefit tracking: a table for its menu (view part).
 *
 * The export shows what is on screen, a link writes the other form of the same table.
 */
import { linkable } from '../../../core/table-link/linkable.js';

/** @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor */

/**
 * @param {(linked: boolean) => TableDescriptor|null} build
 * @param {import('../../../core/table-link/linkable.js').TableLink} link
 */
export function menuTable(build, link) {
  const table = linkable(build(false), link);
  return table && { ...table, linked: build(true) };
}
