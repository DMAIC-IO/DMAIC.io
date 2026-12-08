const SIDEBAR_IDS = ['help', 'examples', 'references', 'glossary', 'videos'];
const EXTENSION_ID = /^[a-z][a-z0-9-]*$/;

export const SIDEBAR_EXTENSION_ACTIVATED = 'help-panel:extension-activated';

/**
 * @typedef {object} HeaderAction
 * @property {string} id
 * @property {() => string} label
 * @property {string} icon
 * @property {string} [helpKey]
 * @property {(context: { openSidebar: (id: string, trigger: HTMLElement) => void, trigger: HTMLElement }) => void} run
 */

/** @typedef {{ show: () => void, refresh: () => void }} SidebarContent */

/**
 * @typedef {object} SidebarTab
 * @property {string} id
 * @property {() => string} label
 * @property {(pane: HTMLElement) => SidebarContent} mount
 * @property {() => boolean} [available]
 */

/** @typedef {{ headerActions: HeaderAction[], sidebarTabs: SidebarTab[] }} ShellExtensions */

/**
 * Reject invalid, duplicate, or reserved IDs within each contribution registry.
 * The header reserves existing button IDs, supplied by the caller so the same
 * check works against the live DOM and against an unmounted app shell.
 * @param {{ headerIds?: string[], sidebarIds?: string[], reservedHeaderIds?: Iterable<string> }} [ids]
 */
export function validateExtensionIds({ headerIds = [], sidebarIds = [], reservedHeaderIds = [] } = {}) {
  checkIds('header', headerIds, reservedHeaderIds);
  checkIds('sidebar', sidebarIds, SIDEBAR_IDS);
}

/**
 * @param {string} registry
 * @param {string[]} ids
 * @param {Iterable<string>} reserved
 */
function checkIds(registry, ids, reserved) {
  const reservedIds = new Set(reserved);
  const seen = new Set();
  for (const id of ids) {
    if (typeof id !== 'string' || !EXTENSION_ID.test(id)) throw new Error(`invalid ${registry} extension id: ${id}`);
    if (reservedIds.has(id)) throw new Error(`reserved ${registry} extension id: ${id}`);
    if (seen.has(id)) throw new Error(`duplicate ${registry} extension id: ${id}`);
    seen.add(id);
  }
}
