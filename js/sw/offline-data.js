/**
 * JSON assets delivered together when the user requests the full offline
 * download. Shell catalogs are already cached during worker installation.
 * @param {string[]} urls all offline resource URLs
 * @param {string[]} shell URLs cached on install
 * @returns {string[]}
 */
export function offlineJsonUrls(urls, shell) {
  const cachedOnInstall = new Set(shell);
  return urls.filter((url) => /\.json(?:\?|$)/.test(url) && !cachedOnInstall.has(url));
}
