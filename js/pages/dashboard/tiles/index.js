/**
 * D.Mike — Host tile files (tiles/index.js)
 *
 * Dashboard tiles that belong to no module (project-level data). Same
 * contract as module tile files. An entry with `needed` is loaded only while
 * that returns true. Tile contract: the lifecycle in js/pages/dashboard/tile-render.js.
 */
import { pinsOf } from '../../../core/table-pin/pins.js';

/**
 * @typedef {{ id: string, load: () => Promise<{ default: object|object[] }>, needed?: (stateManager: any) => boolean }} HostTile
 */

/** @type {HostTile[]} */
export const HOST_TILES = [
  { id: 'zeg-timeline', load: () => import('./zeg-timeline.tile.js') },
  {
    id: 'pinned-table',
    load: () => import('./pinned-table.tile.js'),
    needed: (stateManager) => Object.keys(pinsOf(stateManager)).length > 0,
  },
];

/**
 * The host tiles this project needs.
 * @param {any} stateManager
 * @returns {HostTile[]}
 */
export function neededHostTiles(stateManager) {
  return HOST_TILES.filter((tile) => !tile.needed || tile.needed(stateManager));
}
