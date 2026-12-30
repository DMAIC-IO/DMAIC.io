/** D.Mike — CSV and TSV file input for the worksheet. */
import { parseImportFile } from '../../../core/parser/index.js';

/** `accept` der Dateiauswahl und des Ablegens (muss zu `data-file-drop-accept` in view.html passen). */
export const IMPORT_ACCEPT = '.csv,.tsv';

/**
 * Die Art einer Datei nach ihrer Endung.
 * @param {string} fileName
 * @returns {{ kind: 'csv', ext: string }|{ kind: 'unsupported', ext: string }}
 */
export function importKind(fileName) {
  const ext = String(fileName ?? '').split('.').pop()?.toLowerCase() ?? '';
  return ext === 'csv' || ext === 'tsv' ? { kind: 'csv', ext } : { kind: 'unsupported', ext };
}

/**
 * Stream and prepare the CSV used by both the loss dialog and the command.
 * @param {File} file
 * @param {Parameters<typeof parseImportFile>[3]} context
 * @returns {Promise<import('../../../core/parser/index.js').ParseResult['sheets'][number]|null>}
 */
export async function prepareWorksheetImport(file, context) {
  try {
    const parsed = await parseImportFile(file, 'csv', { hasHeader: 'auto', detectTypes: false }, context);
    return parsed.sheets[0];
  } catch (error) {
    if (error?.code === 'errCsvEmpty') return null;
    throw error;
  }
}
