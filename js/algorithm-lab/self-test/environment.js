/**
 * Algorithm Lab — self-test: app version, browser and operating system as the
 * record states them. What the browser does not tell stays open; nothing is
 * guessed.
 */
import { VERSION } from '../../core/version.js';

/**
 * @typedef {{ version: string, released: boolean|null }} AppBuild `released`: null when the release file could not be read
 * @typedef {{ browser: string|null, system: string|null, userAgent: string }} Platform
 */

/** Product names in the identification string; derived browsers come before Chrome and Safari. */
const BROWSERS = [['Edge', /Edg\/([\d.]+)/], ['Opera', /OPR\/([\d.]+)/], ['Firefox', /Firefox\/([\d.]+)/],
  ['Chrome', /Chrome\/([\d.]+)/], ['Safari', /Version\/([\d.]+).*Safari\//]];

/**
 * @param {string} ua
 * @returns {string|null} "Firefox 128.0"
 */
function browserOf(ua) {
  for (const [name, pattern] of /** @type {Array<[string, RegExp]>} */ (BROWSERS)) {
    const version = pattern.exec(ua)?.[1];
    if (version) return `${name} ${version}`;
  }
  return null;
}

/**
 * @param {string} ua
 * @param {string|undefined} platformVersion from the browser's platform data; Windows 11 reports 13 and above
 * @returns {string|null}
 */
function systemOf(ua, platformVersion) {
  if (/Windows NT 10\.0/.test(ua)) {
    const major = Number.parseInt(platformVersion ?? '', 10);
    if (!(major > 0)) return 'Windows 10 / 11';
    return major >= 13 ? 'Windows 11' : 'Windows 10';
  }
  if (/Windows/.test(ua)) return 'Windows';
  // The string stands still at macOS 10.15; only the platform data has the real version.
  if (/Macintosh/.test(ua)) return platformVersion ? `macOS ${platformVersion}` : 'macOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Android/.test(ua)) return 'Android';
  if (/Linux/.test(ua)) return 'Linux';
  return null;
}

/**
 * Browser and operating system.
 * @param {any} [nav]
 * @returns {Promise<Platform>}
 */
export async function readPlatform(nav = globalThis.navigator) {
  const userAgent = nav?.userAgent ?? '';
  const data = await Promise.resolve(nav?.userAgentData?.getHighEntropyValues?.(['platformVersion'])).catch(() => null);
  return { browser: browserOf(userAgent), system: systemOf(userAgent, data?.platformVersion), userAgent };
}

/**
 * The app version. Only a release has a version in its release file; a
 * development build shares the number of the last release and says so.
 * @param {(url: string) => Promise<any>} [load]
 * @returns {Promise<AppBuild>}
 */
export async function readAppBuild(load = (url) => fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null))) {
  const release = await load('./release.json').catch(() => null);
  if (release?.version) return { version: String(release.version), released: true };
  return { version: VERSION, released: release ? false : null };
}
