/**
 * Model for the cross-version-import dialog.
 * State: the one older version the takeover offers.
 */
export class Model {
  /** @type {{versionMM:string,label:string,projectCount:number}|null} */
  source = null;

  /**
   * @param {{ source?: {versionMM:string,label:string,projectCount:number}|null }} [init]
   * @returns {Model}
   */
  apply(init = {}) {
    this.source = init.source || null;
    return this;
  }

  /** @returns {boolean} whether there is a version to take over */
  validate() { return Boolean(this.source); }

  /** @returns {string} versionMM of the offered version */
  result() { return this.source ? this.source.versionMM : ''; }
}
