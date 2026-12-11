/**
 * D.Mike — Bestandteile von Modulen in neuer Form nachladen (module-resources.js)
 *
 * Die Build-Liste `#module-resources` (index.html, tools/build/module-assets.mjs)
 * nennt je umgestelltem Modul die gehashten URLs: Templates
 * (js/chunks/templates/…), CSS (js/chunks/styles/…) und die Dateien unter
 * `resources/` mit Versionsparameter. `prepare(id)` lädt vor dem ersten
 * `init()` Templates, CSS sowie `i18n/ui.<lang>.json` **und**
 * `i18n/context-help.<lang>.json` der aktiven Sprache — je Modul einmal; ein
 * Fehlschlag wird nicht gespeichert, der nächste Versuch lädt neu.
 * `help(id, lang)` und `references(id)` laden für das Hilfe-Panel
 * `i18n/help.<lang>.json` und `data/references.json`, je Schlüssel einmal.
 *
 * Templates kommen per XHR mit `responseType = 'document'`: unter der CSP
 * (require-trusted-types-for 'script') werfen DOMParser und innerHTML.
 *
 * `prefetch()` warms all of this after boot, on idle, for every module: the
 * template documents and the texts of the active language stay in memory,
 * each stylesheet is loaded as a `<link media="not all">` that `prepare()`
 * merely switches on. Without a service worker a module that is opened for
 * the first time after the connection dropped therefore still opens.
 */

import { nonReactive } from './non-reactive.js';
import { withoutSchema } from './json-file.js';
import { helpDefFromFile } from './module-help-files.js';
import { resolveReferences } from './references-books.js';

/**
 * @typedef {object} ModuleResourceEntry
 * @property {string} templates  URL der Template-Datei
 * @property {string} [style]  URL der CSS-Datei
 * @property {Record<string, string>} files  Pfad unter resources/ → URL mit ?v=
 */

/**
 * Die Liste `#module-resources` lesen.
 * @param {Document} [doc]
 * @returns {Record<string, ModuleResourceEntry>} leer, wenn der Block fehlt oder kaputt ist
 */
export function readModuleResources(doc = document) {
  const el = doc.getElementById('module-resources');
  if (!el) return {};
  try {
    const value = JSON.parse(el.textContent);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/**
 * Eine HTML-Datei als Dokument laden (XHR, responseType 'document').
 * @param {string} url
 * @returns {Promise<Document>}
 */
export function fetchDocument(url) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url);
    xhr.responseType = 'document';
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) resolve(xhr.response);
      else reject(new Error(`[module-resources] ${url}: HTTP ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error(`[module-resources] ${url}: Netzwerkfehler`));
    xhr.send();
  });
}

/**
 * @param {string} url
 * @returns {Promise<any>}
 */
export async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`[module-resources] ${url}: HTTP ${response.status}`);
  return response.json();
}

/**
 * Ein Stylesheet ans Ende von <head> hängen (nach css/app.min.css) und auf
 * das Laden warten.
 * @param {string} url
 * @param {Document} [doc]
 * @param {{ media?: string }} [opts]  media: e.g. 'not all' to load the sheet
 *   without applying it (prefetch); removing the attribute applies it
 * @returns {Promise<HTMLLinkElement>}
 */
export function loadStylesheet(url, doc = document, { media } = {}) {
  return new Promise((resolve, reject) => {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    if (media) link.media = media;
    link.href = url;
    link.onload = () => resolve(link);
    link.onerror = () => {
      link.remove();
      reject(new Error(`[module-resources] ${url}: Stylesheet nicht geladen`));
    };
    doc.head.append(link);
  });
}

/** Media of a prefetched stylesheet: loaded and parsed, never applied. */
const DORMANT_MEDIA = 'not all';

const onIdle = (fn) => (typeof requestIdleCallback === 'function'
  ? requestIdleCallback(fn, { timeout: 2000 })
  : setTimeout(fn, 0));

/** Loads the templates, styles and resource files of converted modules from the hashed URLs in the build list `#module-resources`. */
export class ModuleResources {
  /**
   * @param {object} opts
   * @param {Record<string, ModuleResourceEntry>} opts.manifest  readModuleResources()
   * @param {import('./i18n.js').I18n} opts.i18n
   * @param {Document} [opts.doc]
   * @param {{ fetchJson?: Function, fetchDocument?: Function, loadStylesheet?: Function }} [opts.loaders]
   */
  constructor({ manifest, i18n, doc = document, loaders = {} }) {
    this._manifest = manifest;
    this._i18n = i18n;
    this._doc = doc;
    this._fetchJson = loaders.fetchJson ?? fetchJson;
    this._fetchDocument = loaders.fetchDocument ?? fetchDocument;
    this._loadStylesheet = loaders.loadStylesheet ?? ((url, opts) => loadStylesheet(url, doc, opts));
    /** @type {Map<string, Promise<void>>} id → laufendes oder fertiges prepare */
    this._prepared = new Map();
    /** @type {Map<string, Promise<void>>} `${id}:${lang}` → UI-Texte */
    this._texts = new Map();
    /** @type {Map<string, Promise<Document>>} id → loaded template file */
    this._documents = new Map();
    /** @type {Map<string, Promise<HTMLLinkElement|void>>} id → stylesheet link, dormant until applied (never appended twice) */
    this._styleLinks = new Map();
    /** @type {Map<string, Promise<void>>} id → applied stylesheet */
    this._styles = new Map();
    /** Whether prefetch() ran: a language switch then warms every module's texts too. */
    this._prefetching = false;
    /** @type {Map<string, Promise<object|null>>} `${id}:${lang}` → Hilfe */
    this._help = new Map();
    /** @type {Map<string, Promise<object[]>>} id → Referenzen */
    this._references = new Map();
    // Nicht reaktiv: die Instanz hängt über ModuleRegistry._resources am
    // stateManager und hält i18n, dessen _stateManager zurückführt. Hält ein
    // Viewmodel den Modulkontext als Datenfeld, stiege Alpines
    // initInterceptors sonst endlos durch diesen Kreis (Stapelüberlauf).
    nonReactive(this);
  }

  /**
   * @param {string} id
   * @returns {boolean} ob das Modul in der Liste steht (neue Form)
   */
  has(id) {
    return Object.hasOwn(this._manifest, id);
  }

  /**
   * @param {string} id
   * @param {string} file  Pfad unter resources/, z. B. 'i18n/help.de.json'
   * @returns {string|undefined}
   */
  url(id, file) {
    return this._manifest[id]?.files?.[file];
  }

  /**
   * Templates, CSS und UI-Texte der aktiven Sprache laden — einmal je Modul.
   * @param {string} id
   * @returns {Promise<void>}
   */
  prepare(id) {
    if (!this.has(id)) return Promise.reject(new Error(`[module-resources] ${id}: nicht in #module-resources`));
    let pending = this._prepared.get(id);
    if (!pending) {
      const pendingLang = this._i18n.getPendingLanguage?.();
      pending = Promise.all([
        this._templates(id),
        this._style(id),
        this._uiTexts(id, this._i18n.getLanguage()),
        // Läuft gerade ein Sprachwechsel, hat dessen Haken _prepared evtl.
        // schon durchlaufen: Texte der Zielsprache gleich mitladen.
        ...(pendingLang && pendingLang !== this._i18n.getLanguage() ? [this._uiTexts(id, pendingLang)] : []),
      ]).then(() => {});
      pending.catch(() => this._prepared.delete(id));
      this._prepared.set(id, pending);
    }
    return pending;
  }

  /**
   * UI-Texte aller vorbereiteten Module für `lang` laden (Sprachwechsel).
   * @param {string} lang
   * @returns {Promise<void>}
   */
  async loadLanguage(lang) {
    // The switch waits for the open modules only; the others are warmed in
    // the background so they keep opening offline in the new language.
    if (this._prefetching) void this._warm(Object.keys(this._manifest), (id) => this._uiTexts(id, lang), 4);
    await Promise.all([...this._prepared.keys()].map((id) => this._uiTexts(id, lang)));
  }

  /**
   * Warm template, stylesheet and texts of the active language of every
   * module on idle, so that a later `prepare()` needs no network. Failures are
   * dropped (prepare() loads them again); once everything settled
   * `data-module-resources-prefetched="1"` is set on <html>.
   * @param {{ schedule?: (fn: () => void) => void, concurrency?: number }} [opts]
   *   schedule: when to start (default: requestIdleCallback);
   *   concurrency: modules in flight at once (default 4)
   * @returns {Promise<void>}
   */
  prefetch({ schedule = onIdle, concurrency = 4 } = {}) {
    this._prefetching = true;
    return new Promise((resolve) => schedule(() => {
      const lang = this._i18n.getLanguage();
      this._warm(Object.keys(this._manifest), (id) => Promise.all([
        this._document(id),
        this._styleLink(id),
        this._uiTexts(id, lang),
      ]), concurrency).then(() => {
        this._doc.documentElement.dataset.moduleResourcesPrefetched = '1';
        resolve();
      });
    }));
  }

  /**
   * Run `load` for every id, at most `concurrency` at once; failures ignored.
   * @param {string[]} ids
   * @param {(id: string) => Promise<unknown>} load
   * @param {number} concurrency
   * @returns {Promise<void>}
   */
  async _warm(ids, load, concurrency) {
    const queue = [...ids];
    const worker = async () => {
      while (queue.length) {
        try { await load(queue.shift()); } catch { /* prepare() retries */ }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  }

  /**
   * UI texts of one module in any language, without templates and styles.
   * @param {string} id
   * @param {string} lang
   * @returns {Promise<void>}
   */
  loadTexts(id, lang) {
    return this._uiTexts(id, lang);
  }

  /**
   * Das Handbuch eines Moduls in einer Sprache (Hilfe-Panel, module.describe).
   * Fehlt deren Datei, gilt die englische, dann die deutsche — dieselbe
   * Reihenfolge wie in `renderModuleHelp`.
   * @param {string} id
   * @param {string} lang
   * @returns {Promise<object|null>} `{ moduleId, sections: { <sec>: { [lang]: { title, blocks } } } }`, ohne Datei null
   */
  help(id, lang) {
    const found = [lang, 'en', 'de'].find((l) => this.url(id, `i18n/help.${l}.json`));
    if (!found) return Promise.resolve(null);
    return this._once(this._help, `${id}:${found}`,
      () => this._fetchJson(this.url(id, `i18n/help.${found}.json`))
        .then((file) => helpDefFromFile(id, found, withoutSchema(file))));
  }

  /**
   * Die Referenzen eines Moduls, Buchverweise aufgelöst.
   * @param {string} id
   * @returns {Promise<object[]>} ohne Datei []
   */
  references(id) {
    const url = this.url(id, 'data/references.json');
    if (!url) return Promise.resolve([]);
    return this._once(this._references, id,
      () => this._fetchJson(url).then((file) => resolveReferences(file?.references ?? [])));
  }

  /**
   * Einmal laden je Schlüssel; ein Fehlschlag wird nicht gespeichert.
   * @template T
   * @param {Map<string, Promise<T>>} cache
   * @param {string} key
   * @param {() => Promise<T>} load
   * @returns {Promise<T>}
   */
  _once(cache, key, load) {
    let pending = cache.get(key);
    if (!pending) {
      pending = load();
      pending.catch(() => cache.delete(key));
      cache.set(key, pending);
    }
    return pending;
  }

  /**
   * The module's template file, loaded once.
   * @param {string} id
   * @returns {Promise<Document>}
   */
  _document(id) {
    return this._once(this._documents, id, () => this._fetchDocument(this._manifest[id].templates));
  }

  /** @param {string} id */
  async _templates(id) {
    // adoptNode moves the templates out of the cached document; a second run
    // (after a failed prepare) finds them in this._doc and skips them.
    const loaded = await this._document(id);
    for (const tpl of loaded.querySelectorAll('template[data-tpl]')) {
      const key = tpl.getAttribute('data-tpl');
      if (this._doc.querySelector(`template[data-tpl="${CSS.escape(key)}"]`)) continue;
      this._doc.body.append(this._doc.adoptNode(tpl));
    }
  }

  /**
   * The module's stylesheet, appended once and dormant (media 'not all').
   * @param {string} id
   * @returns {Promise<HTMLLinkElement|void>}
   */
  _styleLink(id) {
    const url = this._manifest[id].style;
    if (!url) return Promise.resolve();
    return this._once(this._styleLinks, id,
      () => Promise.resolve(this._loadStylesheet(url, { media: DORMANT_MEDIA })));
  }

  /**
   * Apply the module's stylesheet: switch the dormant link on — no new request.
   * @param {string} id
   * @returns {Promise<void>}
   */
  _style(id) {
    if (!this._manifest[id].style) return Promise.resolve();
    return this._once(this._styles, id, () => this._styleLink(id).then((link) => {
      link?.removeAttribute?.('media');
    }));
  }

  /**
   * UI-Texte und Kontexthilfe einer Sprache laden und gemeinsam einmischen.
   * @param {string} id
   * @param {string} lang
   * @returns {Promise<void>}
   */
  _uiTexts(id, lang) {
    return this._once(this._texts, `${id}:${lang}`, async () => {
      const urls = [`i18n/ui.${lang}.json`, `i18n/context-help.${lang}.json`]
        .map((file) => this.url(id, file)).filter(Boolean);
      const trees = await Promise.all(urls.map((url) => this._fetchJson(url)));
      for (const tree of trees) this._i18n.mergeModule(id, lang, withoutSchema(tree));
    });
  }
}
