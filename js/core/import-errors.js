/**
 * A rejected import. `code` is the last part of the text key
 * `app.importError.<code>`.
 */
export class ImportError extends Error {
  /**
   * @param {'notJson'|'notExport'|'newerVersion'|'notStored'|'otherTab'|'projectChanged'|'projectDeleted'|'projectCompleted'|'limitExceeded'|'insufficientQuota'|'cancelled'} code
   * @param {{ params?: object, cause?: unknown }} [options]
   */
  constructor(code, { params = {}, cause } = {}) {
    super(`Import rejected: ${code}`, { cause });
    this.name = 'ImportError';
    this.code = code;
    this.params = params;
  }
}
