/**
 * D.Mike — settings section "Storage" (settings-storage.js)
 *
 * Lists the data older versions left in this browser and lets the user delete
 * it. The app never deletes old version data on its own; this is the only
 * place that does (spec 2026-12-15-old-version-data-design.md). The confirm
 * comes from the core (`data-confirm-delete` on the buttons), so the handlers
 * here delete without asking. DOM-free, like settings-agent.js, so it is
 * testable without Alpine.
 */
import { findOtherVersions, deleteVersionData } from '../../core/cross-version-import.js';

/**
 * Build the Alpine data of the section; spread into the settings page's data().
 * @param {object} deps
 * @param {{ t: (key: string, params?: object) => string }} deps.i18n
 * @param {(message: string, kind?: string) => void} [deps.notify]
 * @param {() => {versionMM:string,label:string,projectCount:number}[]} [deps.find]
 * @param {(versionMM: string) => Promise<void>} [deps.remove]
 * @returns {object} Alpine data members of the section
 */
export function storageSettingsData({ i18n, notify, find = findOtherVersions, remove = deleteVersionData }) {
  return {
    /** Older versions with data, newest first. */
    oldVersions: find(),

    /** Re-read the list, e.g. when the tab is opened. */
    storageRefresh() { this.oldVersions = find(); },

    /**
     * @param {{projectCount:number}} v
     * @returns {string} "4 Projekte"
     */
    oldVersionCountText(v) {
      return i18n.t('crossVersion.projectsCount', { count: v.projectCount });
    },

    /**
     * @param {string} versionMM
     * @returns {Promise<void>}
     */
    async deleteOldVersion(versionMM) {
      await this._deleteVersions([versionMM]);
    },

    /** @returns {Promise<void>} */
    async deleteAllOldVersions() {
      await this._deleteVersions(this.oldVersions.map((v) => v.versionMM));
    },

    /**
     * @param {string[]} list
     * @returns {Promise<void>}
     */
    async _deleteVersions(list) {
      try {
        for (const mm of list) await remove(mm);
        notify?.(i18n.t('settings.storageDeleted'), 'success');
      } catch (err) {
        console.error('[settings-storage]', err);
        notify?.(i18n.t('settings.storageDeleteFailed'), 'error');
      }
      this.storageRefresh();
    },
  };
}
