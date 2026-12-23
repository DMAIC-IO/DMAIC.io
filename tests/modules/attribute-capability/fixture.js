/**
 * Test helper: an attribute-capability model on a worksheet with the columns
 * `count` and `size`. For tests only.
 */
import { State } from '../../../js/modules/attribute-capability/domain/model.js';
import { storedSource } from '../../helpers/stored-source.js';

/** @param {string} columnId @param {string} [sheetId] */
export const ref = (columnId, sheetId = 's') => ({ instanceId: 'w', sheetId, columnId });

/**
 * @param {any[]} count @param {any[]} [size]
 * @returns {import('../../../js/core/source-reader.js').Source}
 */
export function sheet(count, size = []) {
  const col = (id, values) => ({ id, name: id, type: 'numeric', values });
  return storedSource({ w: { sheets: [
    { id: 's', name: 'S', state: { rowCount: Math.max(count.length, size.length), columns: [col('count', count), col('size', size)] } },
  ] } });
}

/** A model reading both columns; `over` replaces fields. */
export const model = (over = {}) => State.fromJSON({
  _schema: { version: '1.0' }, countRef: ref('count'), sizeRef: ref('size'), ...over,
});
