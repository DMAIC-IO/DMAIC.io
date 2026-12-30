/**
 * D.Mike — Kontexthilfe am Label (context-help.js)
 *
 * Die UI-Seite der API-Kontexthilfen. Verlangt ist, dass derselbe
 * i18n-Schlüssel die API-Beschreibung UND die Kontexthilfe in der UI
 * speist — „die Kontexthilfe flächendeckend zu haben ist ohnehin eine
 * Verbesserung für Menschen; der API-Client ist der Anlass, nicht der einzige
 * Nutznießer."
 *
 * Bedienung (Nutzerentscheid 2026-10-09):
 *   • Alt halten  → am rechten oberen Rand jedes beschriebenen Labels
 *     erscheint ein kleines Fragezeichen im Kreis.
 *   • Klick       → ein kleines Kontextfenster mit dem Hilfetext.
 *   • Klick auf den Hintergrund (oder Escape) → geschlossen.
 *
 * Das Fragezeichen liegt DAUERHAFT im DOM und wird nur über `visibility`
 * ein- und ausgeblendet: so verschiebt das Halten der Alt-Taste das Layout
 * nicht um einen Pixel.
 *
 * Emittenten markieren nur:
 *
 *   <label data-help-key="modules.five-why.fields.problem.help">Problem</label>
 *
 * Alles Visuelle — Icon, Knopf, Fenster, Hintergrund, aria — liegt in dieser
 * einen Datei plus dem CSS in components.css. Fehlt der i18n-Schlüssel,
 * entsteht KEIN Knopf: eine Lücke bleibt sichtbar und blockiert nichts.
 *
 * Muster und Idempotenz-Vertrag sind von `core/glossary-inline.js` übernommen;
 * wer dort etwas ändert, sollte hier hinsehen.
 */
import { icon } from './icon.js';

const ARMED_CLASS = 'dmike-context-help-armed';

/* Der eingespritzte Knopf spiegelt `data-help-key` (DOM-Vertrag der E2E-Tests)
   und wäre damit selbst ein Anker — die Negation hält ihn aus dem Durchlauf. */
const ANCHOR_SELECTOR = '[data-help-key]:not(.context-help__btn)';

/* Felder, die keine Kindknoten darstellen — Anker ohne Fragezeichen. */
const NO_BADGE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/* A control that can be focused and described. */
const FIELD_SELECTOR = 'input:not([type="hidden"]), select, textarea';

const STATE = {
  /** @type {object|null} i18n-Instanz, gesetzt über setContextHelpConfig */
  i18n: null,
  /** @type {MutationObserver|null} */
  observer: null,
  /** @type {{ panel: HTMLElement, backdrop: HTMLElement, returnTo: Element|null }|null} */
  open: null,
  /** ob die Tasten- und Klickbehandlung schon hängt */
  wired: false,
};

/**
 * i18n-Instanz binden, einmal beim Rahmenaufbau. Einen Sprachwechsel zieht
 * `refreshContextHelp` nach.
 * @param {{ i18n?: object }} cfg
 */
export function setContextHelpConfig(cfg = {}) {
  if (cfg.i18n) STATE.i18n = cfg.i18n;
}

/**
 * Jedes `[data-help-key]` unter `root` mit dem Fragezeichen-Knopf versehen.
 * Billig genug, um beliebig oft aufgerufen zu werden.
 * @param {ParentNode} root
 */
export function augmentContextHelp(root = document) {
  if (!STATE.i18n || !root || typeof root.querySelectorAll !== 'function') return;
  for (const anchor of root.querySelectorAll(ANCHOR_SELECTOR)) augmentOne(anchor);
  if (root.matches?.(ANCHOR_SELECTOR)) augmentOne(root);
}

/**
 * Erster Durchlauf plus genau ein MutationObserver auf `document.body`, plus
 * die Alt-Tasten- und Klickbehandlung. Mehrfachaufruf ist unschädlich.
 */
export function startContextHelp() {
  if (typeof document === 'undefined') return;
  if (!STATE.wired) {
    wireGlobalHandlers();
    STATE.wired = true;
  }
  augmentContextHelp(document);
  if (STATE.observer || typeof MutationObserver === 'undefined') return;
  STATE.observer = new MutationObserver(handleMutations);
  STATE.observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * Re-apply every text after a language change. An open window closes: its
 * text is in the old language.
 */
export function refreshContextHelp() {
  closeContextHelp();
  augmentContextHelp(document);
}

/**
 * Das Kontextfenster zu einem Knopf öffnen. Es ist immer höchstens eines
 * offen — zwei übereinander wären unlesbar. Der Fokus geht ins Fenster und
 * beim Schließen zurück.
 * @param {HTMLElement} button  der `.context-help__btn`
 */
export function openContextHelp(button) {
  closeContextHelp();
  if (!button || !STATE.i18n) return;
  const key = button.getAttribute('data-help-key');
  if (!key || !STATE.i18n.exists?.(key)) return;

  const backdrop = document.createElement('div');
  backdrop.className = 'context-help__backdrop';

  const panel = document.createElement('div');
  panel.className = 'context-help__panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.tabIndex = -1;

  const anchor = button.parentElement?.closest(ANCHOR_SELECTOR);
  const label = anchor ? anchorLabel(anchor) : '';
  if (label) {
    const title = document.createElement('div');
    title.className = 'context-help__panel-title';
    title.id = PANEL_TITLE_ID;
    // A rendered formula is shown as it is; anything else (a label may hold
    // its input field) as plain text.
    if (anchor.querySelector('.katex')) title.append(...anchorLabelNodes(anchor));
    else title.textContent = label;
    panel.appendChild(title);
  }
  const body = document.createElement('div');
  body.className = 'context-help__panel-body';
  body.id = PANEL_BODY_ID;
  body.textContent = STATE.i18n.t(key);
  panel.appendChild(body);
  // Without a title the sentence itself is the name.
  panel.setAttribute('aria-labelledby', label ? PANEL_TITLE_ID : PANEL_BODY_ID);
  if (label) panel.setAttribute('aria-describedby', PANEL_BODY_ID);
  // Nothing inside takes the focus: Tab closes the window, the focus returns
  // and the browser's own Tab step continues from there.
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') closeContextHelp();
  });

  document.body.appendChild(backdrop);
  document.body.appendChild(panel);
  position(panel, button);
  STATE.open = { panel, backdrop, returnTo: document.activeElement };
  panel.focus({ preventScroll: true });
}

/** Das offene Kontextfenster schließen. Ohne offenes Fenster ein No-op. */
export function closeContextHelp() {
  if (!STATE.open) return;
  const { panel, backdrop, returnTo } = STATE.open;
  STATE.open = null;
  // A press on the backdrop has already moved the focus to <body>. Anything
  // else means the user focused another element: leave it there.
  const active = document.activeElement;
  const giveBack = !active || active === document.body || panel.contains(active);
  panel.remove();
  backdrop.remove();
  if (giveBack && returnTo?.isConnected) /** @type {HTMLElement} */ (returnTo).focus?.({ preventScroll: true });
}

const PANEL_TITLE_ID = 'dmike-context-help-title';
const PANEL_BODY_ID = 'dmike-context-help-body';

const DESCRIPTIONS_ID = 'dmike-context-help-descriptions';

/* Die drei Merkmale, mit denen ein Element ANKÜNDIGT, seinen Titel selbst zu
   setzen — `:title`/`x-bind:title` über Alpine, `data-i18n-title` über
   `i18n.js:_updateDOM` (`el.title = this.t(…)`). Alle drei bleiben im DOM
   stehen, auch nachdem sie ausgewertet wurden. Daran ist ein fremder Titel
   auch dann erkennbar, wenn wir VOR Alpine bzw. vor dem ersten `_updateDOM`
   laufen und `title` noch gar nicht gesetzt ist.

   `data-i18n-title` ist der Weg der Hüllenknöpfe (`app.fullscreen`,
   `app.export`, `app.import`). Die sind reine Symbolknöpfe: dort ist dieser
   kurze Titel die EINZIGE Quelle des zugänglichen Namens. */
const TITLE_SOURCES = [':title', 'x-bind:title', 'data-i18n-title'];

/**
 * Ob das Element seinen `title` selbst mitbringt — als gesetztes Merkmal oder
 * als Ankündigung eines der drei Titelmechanismen. Beides heißt: Finger weg.
 * @param {HTMLElement} el
 * @returns {boolean}
 */
function hasOwnTitle(el) {
  return el.hasAttribute('title') || TITLE_SOURCES.some((a) => el.hasAttribute(a));
}

/**
 * Einem Element den Hilfesatz zu `key` als `title` und `aria-describedby`
 * anlegen — die EINE Anwendung dieser beiden Merkmale im Projekt. Wer
 * irgendwo eine Kontexthilfe an ein Element hängt (als Nächstes die
 * Werkzeugleisten-Knöpfe aus `ui/resolve-actions.js` und `ui/workspace.js`),
 * ruft das hier und löst den Text nicht selbst auf: zwei Anwendungen gegen
 * eine Quelle driften genauso auseinander wie zwei Quellen.
 *
 * Wie weit die beiden Wege wirklich tragen:
 *
 *   `title` — trägt überall. Der Satz als Maus-Tooltip, ohne Vorwissen über
 *   die Alt-Taste. Das ist die eigentliche Lücke, nicht die Redundanz zum
 *   Kontextfenster. ABER: nur, wenn das Element nicht schon einen eigenen
 *   `title` hat. Bei den Symbolknöpfen `undo`/`redo` der Datensammlung ist
 *   dieser kurze Titel die EINZIGE Quelle des zugänglichen Namens (der Inhalt
 *   ist ein `aria-hidden`-Icon, das Fragezeichen ist `visibility: hidden` und
 *   zählt nicht mit). Ihn zu überschreiben nähme dem Knopf seinen Namen samt
 *   Tastenkürzel. Solche Anker behalten ihren Titel und bekommen den langen
 *   Satz über `aria-describedby`.
 *
 *   `aria-describedby` — wirkt nur an Elementen, die auch FOKUSSIERT werden:
 *   Knöpfe und Eingabefelder. An einem `<label>` liest es niemand vor; dort
 *   reicht `describeLabelledField` den Verweis an das Feld weiter.
 *
 * Beide werden bei JEDEM Aufruf neu gesetzt, nicht beim ersten eingefroren —
 * aus demselben Grund wie das `aria-label` am Fragezeichen.
 *
 * @param {HTMLElement} el  das zu beschreibende Element
 * @param {string} key  der i18n-Hilfeschlüssel
 * @returns {string} der angewandte Satz, oder `''` wenn der Schlüssel nicht auflöst
 */
export function describeElement(el, key) {
  if (!el || !key || !STATE.i18n?.exists?.(key)) return '';
  const text = STATE.i18n.t(key);
  // Den eigenen Titel wiedererkennen: ohne diese Marke wäre der Satz nach dem
  // ersten Durchlauf eingefroren (ab dann trägt das Element ja einen `title`)
  // und ein Sprachwechsel zöge ihn nicht mehr nach.
  if (!hasOwnTitle(el) || el.dataset.contextHelpTitle === '1') {
    el.setAttribute('title', text);
    el.dataset.contextHelpTitle = '1';
  }
  el.setAttribute('aria-describedby', describeTarget(key, text).id);
  return text;
}

/**
 * Das verborgene Beschreibungsziel zu einem Hilfeschlüssel — die EINZIGE
 * Stelle, an der solche Ziele entstehen. Normalerweise nicht direkt rufen,
 * sondern `describeElement(el, key)`: das ist die vollständige Anwendung
 * einschließlich der Titelregel. Direkt gebraucht wird `describeTarget` nur,
 * wo die Kennung ohne ein Element gebraucht wird.
 *
 * Ein Ziel JE SCHLÜSSEL, nicht je Anker: `hypothesis-test.html` trägt
 * `fields.targetValue.help` zweimal (σ²₀ und μ₀), und zwei Elemente mit
 * derselben id wären ungültiges HTML. Mehrere Anker dürfen auf dasselbe
 * `aria-describedby`-Ziel zeigen — das ist der vorgesehene Weg.
 *
 * Die Ziele liegen gesammelt in einem Behälter an `document.body`, nicht am
 * Anker: ein Kind IM Anker würde unter „name from content" in dessen
 * zugänglichen Namen einfließen („Why hinzufügen Legt eine Why-Frage an."),
 * von Alpines `x-text` weggewischt (derselbe Grund, aus dem die Idempotenz in
 * `augmentOne` am Knopf hängt und nicht am Merkmal) und in `anchorLabel`
 * mitzählen.
 *
 * @param {string} key  der i18n-Hilfeschlüssel, z. B. `modules.five-why.fields.problem.help`
 * @param {string} text  der aufgelöste Satz; wird bei jedem Aufruf neu gesetzt,
 *   damit ein Sprachwechsel nachgezogen wird
 * @returns {HTMLElement} das `<span>` mit der `id` für `aria-describedby`
 */
export function describeTarget(key, text) {
  let box = document.getElementById(DESCRIPTIONS_ID);
  if (!box) {
    box = document.createElement('div');
    box.id = DESCRIPTIONS_ID;
    box.className = 'dmike-sr-only';
    document.body.appendChild(box);
  }
  const id = `ch-desc-${key.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  let target = document.getElementById(id);
  if (!target) {
    target = document.createElement('span');
    target.id = id;
    // Die Klasse auch am `<span>`, nicht nur am Behälter: so bleibt das Ziel
    // verborgen, falls es je woanders hängt.
    target.className = 'dmike-sr-only';
    box.appendChild(target);
  }
  // Wie beim `aria-label`: bei jedem Durchlauf neu, damit ein Sprachwechsel
  // nachgezogen wird.
  target.textContent = text;
  return target;
}

// ─── Intern ────────────────────────────────────────────────────────

/**
 * Das Fragezeichen-Abzeichen, noch ohne Platz im DOM.
 * @param {string} key Hilfeschlüssel
 * @returns {HTMLElement}
 */
function buildBadge(key) {
  // Ein `<span role="button">`, KEIN `<button>`: der Anker darf selbst ein
  // Knopf sein (five-why: „Why hinzufügen"), und ein `<button>` in einem
  // `<button>` ist ungültiges Markup.
  const button = document.createElement('span');
  button.setAttribute('role', 'button');
  button.className = 'context-help__btn';
  button.setAttribute('data-help-key', key);
  // Nicht im Tabulator-Lauf: die Fläche ist ein Zusatz, kein Pflichtweg; über
  // die Tastatur bleibt der Hilfetext über das Handbuch erreichbar.
  button.tabIndex = -1;
  button.appendChild(icon('status.help', { size: 'sm' }));
  // The press must not take the focus: closing the window returns it to where
  // the user was, and this badge is invisible by then.
  button.addEventListener('mousedown', (event) => event.preventDefault());
  // Der Griff MUSS am Knopf selbst hängen, nicht nur am Dokument: ist der
  // Anker ein Knopf mit eigenem `@click` (Alpine hängt direkt am Element),
  // liefe dessen Griff in der Bubble-Phase VOR dem Dokumentgriff — ein
  // Klick auf das Fragezeichen hätte die Aktion des Ankers ausgelöst.
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    openContextHelp(button);
  });
  return button;
}

/**
 * Trägt schon ein beschriftetes Label das Fragezeichen für dieses Feld?
 * Ja bei `label[for=<id>]` mit `data-help-key` oder einem vorangehenden
 * Geschwister-`label[data-help-key]` in derselben `.field-group`.
 * @param {HTMLElement} field
 * @returns {boolean}
 */
function hasLabelledLabel(field) {
  if (field.id) {
    const selector = `label[for="${CSS.escape(field.id)}"][data-help-key]`;
    if (field.ownerDocument.querySelector(selector)) return true;
  }
  const group = field.closest('.field-group');
  if (!group || field.parentElement !== group) return false;
  for (let prev = field.previousElementSibling; prev; prev = prev.previousElementSibling) {
    if (prev.matches('label[data-help-key]')) return true;
  }
  return false;
}

/**
 * The field a label names: the connected one (`for` or wrapped), otherwise the
 * single control among the following siblings before the next label.
 * @param {HTMLLabelElement} label
 * @returns {Element|null} `null` without a field or with several
 */
function labelledField(label) {
  if (label.control) return label.control;
  for (let el = label.nextElementSibling; el && el.tagName !== 'LABEL'; el = el.nextElementSibling) {
    const fields = el.matches(FIELD_SELECTOR) ? [el] : [...el.querySelectorAll(FIELD_SELECTOR)];
    if (fields.length === 0 && !el.querySelector('label')) continue;
    // A field inside or after another label belongs to that one.
    return fields.length === 1 && !el.querySelector('label') && !fields[0].labels?.length ? fields[0] : null;
  }
  return null;
}

/**
 * Hand the description of a label on to its field: a label is never focused,
 * so nobody would hear it there. A field with its own help key keeps its own.
 * @param {HTMLElement} anchor
 */
function describeLabelledField(anchor) {
  if (anchor.tagName !== 'LABEL') return;
  const field = labelledField(/** @type {HTMLLabelElement} */ (anchor));
  if (!field) return;
  const id = anchor.getAttribute('aria-describedby');
  anchor.removeAttribute('aria-describedby');
  if (!field.getAttribute('data-help-key')) field.setAttribute('aria-describedby', id);
}

/**
 * Setzt die Fragezeichen an Eingabefeldern an den rechten Feldrand, senkrecht
 * mittig. Nur Bezugspunkt: Einrückung und Zentrierung kommen aus dem CSS.
 */
function placeFieldBadges() {
  for (const badge of document.querySelectorAll('.context-help__btn--field')) {
    const field = badge.previousElementSibling;
    if (!field) continue;
    badge.style.left = `${field.offsetLeft + field.offsetWidth}px`;
    badge.style.top = `${field.offsetTop + field.offsetHeight / 2}px`;
  }
}

// Beobachter der Felder mit Abzeichen, solange Alt gehalten wird: fließt der
// Dialog um (Fenstergröße, Inhaltswechsel, Größenziehen am Textfeld), rücken
// die Abzeichen mit. Nur im geschärften Zustand aktiv, `disarm` löst ihn.
let fieldResizeObserver = null;

function watchFieldBadges() {
  unwatchFieldBadges();
  if (typeof ResizeObserver !== 'function') return;
  fieldResizeObserver = new ResizeObserver(() => placeFieldBadges());
  for (const badge of document.querySelectorAll('.context-help__btn--field')) {
    const field = badge.previousElementSibling;
    if (!field) continue;
    fieldResizeObserver.observe(field);
    if (field.parentElement) fieldResizeObserver.observe(field.parentElement);
  }
}

function unwatchFieldBadges() {
  fieldResizeObserver?.disconnect();
  fieldResizeObserver = null;
}

function augmentOne(anchor) {
  if (!anchor || anchor.classList.contains('context-help__btn')) return;
  const key = anchor.getAttribute('data-help-key');
  // Kein Schlüssel hinterlegt → kein Knopf. Die Lücke ist dann sichtbar und
  // wird über `npm run api:report` gezählt, statt eine leere Blase zu
  // öffnen.
  if (!key || !STATE.i18n?.exists?.(key)) return;

  // Ein Eingabefeld kann kein Kind darstellen: ein eingehängtes Fragezeichen
  // bliebe ohne Box (unsichtbar, nicht anklickbar). Das Feld trägt den Satz
  // über `title` und `aria-describedby`; das Fragezeichen hängt als
  // Geschwister dahinter — außer ein beschriftetes Label trägt es schon.
  if (NO_BADGE_TAGS.has(anchor.tagName)) {
    // Ein verstecktes Feld hat keine Box: kein Ziel für ein Fragezeichen.
    if (anchor.type === 'hidden') return;
    describeElement(anchor, key);
    anchor.dataset.contextHelpAugmented = '1';
    if (hasLabelledLabel(anchor)) return;
    let sibling = anchor.nextElementSibling;
    if (!sibling?.classList.contains('context-help__btn--field')) {
      sibling = buildBadge(key);
      sibling.classList.add('context-help__btn--field');
      anchor.after(sibling);
    }
    const fieldLabel = anchor.getAttribute('aria-label')
      || anchor.getAttribute('name')
      || anchor.getAttribute('placeholder')
      || '';
    sibling.setAttribute(
      'aria-label',
      fieldLabel
        ? STATE.i18n.t('contextHelp.ariaLabel', { label: fieldLabel })
        : STATE.i18n.t('contextHelp.ariaLabelBare'),
    );
    return;
  }

  // Idempotenz am tatsächlich vorhandenen Kind, nicht nur am Merkmal: Alpines
  // `x-text` setzt `textContent` und wischt den eingespritzten Knopf dabei
  // weg, ohne das Merkmal anzufassen. Ein Merkmal allein hieße: einmal
  // überschrieben, für immer ohne Knopf.
  let button = anchor.querySelector(':scope > .context-help__btn');
  if (!button) {
    button = buildBadge(key);
    anchor.appendChild(button);
  }

  // Der Labeltext wird bei jedem Durchlauf neu gelesen statt beim ersten
  // eingefroren: beim Einhängen einer Vorlage steht der Text noch nicht da
  // (Alpines `x-text` füllt erst in `initTree`), die Beschriftung wäre sonst
  // dauerhaft „Kontexthilfe zu „“ anzeigen".
  button.setAttribute(
    'aria-label',
    STATE.i18n.t('contextHelp.ariaLabel', { label: anchorLabel(anchor) }),
  );

  describeElement(anchor, key);
  describeLabelledField(anchor);

  anchor.classList.add('context-help-anchor');
  // Nur noch Markierung für Diagnose und E2E — die Idempotenz hängt oben am
  // Knopf selbst, weil dieses Merkmal einen `textContent`-Überschreiber
  // überlebt, der Knopf aber nicht.
  anchor.dataset.contextHelpAugmented = '1';
}

/**
 * Der sichtbare Text des Ankers ohne den eingespritzten Knopf.
 * @param {HTMLElement} anchor
 * @returns {string}
 */
function anchorLabel(anchor) {
  let text = '';
  for (const node of anchorLabelNodes(anchor)) {
    // A KaTeX formula carries its text three times (MathML, the LaTeX
    // annotation, the visual HTML); only the MathML reads as plain text.
    if (node.nodeType === 1) node.querySelectorAll('.katex-html, annotation').forEach((n) => n.remove());
    text += node.textContent ?? '';
  }
  return text.trim();
}

/**
 * Copies of the anchor's label nodes without the injected button — the help
 * panel title shows them as they are, rendered formulas included.
 * @param {HTMLElement} anchor
 * @returns {Node[]}
 */
function anchorLabelNodes(anchor) {
  return [...anchor.childNodes]
    .filter((node) => !(node.nodeType === 1 && node.classList?.contains('context-help__btn')))
    .map((node) => node.cloneNode(true));
}

function handleMutations(records) {
  // Collected first: one pass per place, however many records name it.
  const places = new Set();
  for (const record of records) {
    if (record.type !== 'childList') continue;
    // `el.textContent = ''` takes the button away and inserts no node at all.
    const target = /** @type {Element} */ (record.target);
    if (target.isConnected && target.matches?.(ANCHOR_SELECTOR)
      && [...record.removedNodes].some((n) => /** @type {Element} */ (n).classList?.contains('context-help__btn'))) {
      places.add(target);
    }
    for (const node of record.addedNodes) {
      if (node.nodeType !== 1) {
        // Ein Textknoten statt eines Elements — das ist der Abdruck von
        // `el.textContent = …` (Alpines `x-text`). Dabei verschwindet der
        // Knopf aus dem Anker; ohne diesen Zweig käme er nie zurück, weil
        // Merkmalsänderungen hier nicht beobachtet werden. Der Text darf auch
        // in einem Kind des Ankers stehen (`<label><span x-text>`).
        const anchor = record.target.nodeType === 1 && record.target.closest(ANCHOR_SELECTOR);
        if (anchor) places.add(anchor);
        continue;
      }
      // Eigene Einspritzungen nicht erneut anfassen.
      if (node.classList?.contains('context-help__btn')) continue;
      places.add(node);
      // A redrawn control (column picker) has lost the description its label
      // had handed on.
      if (node.matches(FIELD_SELECTOR) || node.querySelector(FIELD_SELECTOR)) {
        const group = node.parentElement?.closest('.field-group');
        if (group) places.add(group);
      }
    }
  }
  for (const place of places) augmentContextHelp(place);
}

function wireGlobalHandlers() {
  // Alt halten „schärft" die Fläche. Der Zustand hängt an einer Körperklasse,
  // damit das Sichtbarmachen reines CSS ist und keine Reflow-Welle auslöst.
  // `altAlone` merkt, ob seit dem Alt-Druck eine andere Taste kam: ein allein
  // losgelassenes Alt setzt unter Windows den Fokus aufs Browsermenü, danach
  // erreicht kein keydown mehr die Seite und die Fragezeichen kämen nur
  // einmal. Alt+Taste bleibt unberührt — die gehört Browser oder Seite.
  let altAlone = false;
  window.addEventListener('keydown', (event) => {
    altAlone = event.key === 'Alt';
    if (event.key === 'Alt') {
      document.body.classList.add(ARMED_CLASS);
      placeFieldBadges();
      watchFieldBadges();
    }
  });
  // Capture phase: the window lies on top of every dialog and popout, so its
  // Escape must not reach theirs.
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !STATE.open) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    closeContextHelp();
  }, true);
  const disarm = () => {
    document.body.classList.remove(ARMED_CLASS);
    unwatchFieldBadges();
  };
  window.addEventListener('keyup', (event) => {
    if (event.key !== 'Alt') return;
    if (altAlone) event.preventDefault();
    altAlone = false;
    disarm();
  });
  // Ohne diese zwei verliert der Browser das keyup (Fensterwechsel per
  // Alt+Tab ist genau der Fall) und die Fragezeichen blieben stehen.
  window.addEventListener('blur', disarm);
  document.addEventListener('visibilitychange', disarm);

  // Nur der Hintergrundklick: ein Zweig für den Knopf selbst wäre hier
  // unerreichbar. Jeder Knopf bekommt bei seiner Erzeugung seinen eigenen
  // Griff (`augmentOne`), der `stopPropagation()` ruft — und geklont wird
  // keiner: `querySelectorAll` steigt nicht in `<template>`-Inhalte, und
  // Alpines `x-for` vervielfältigt nur noch nicht ergänzten Inhalt.
  document.addEventListener('click', (event) => {
    if (event.target.closest?.('.context-help__backdrop')) closeContextHelp();
  });
}

/**
 * Place the panel below the badge, keeping it inside the viewport.
 * Fixed positioning, so scroll containers cannot clip it. If it does not fit
 * below, it opens above the badge; if it fits on neither side, it takes the
 * roomier side and scrolls inside.
 */
function position(panel, button) {
  const MARGIN = 8;
  const GAP = 6;
  const rect = button.getBoundingClientRect();
  const width = panel.offsetWidth || 280;
  const left = Math.min(Math.max(MARGIN, rect.left), window.innerWidth - width - MARGIN);
  panel.style.left = `${left}px`;

  const height = panel.offsetHeight;
  const spaceBelow = window.innerHeight - rect.bottom - GAP - MARGIN;
  const spaceAbove = rect.top - GAP - MARGIN;
  if (height <= spaceBelow || spaceBelow >= spaceAbove) {
    if (height > spaceBelow) panel.style.maxHeight = `${Math.max(0, spaceBelow)}px`;
    panel.style.top = `${rect.bottom + GAP}px`;
  } else {
    if (height > spaceAbove) panel.style.maxHeight = `${Math.max(0, spaceAbove)}px`;
    panel.style.top = `${rect.top - GAP - Math.min(height, spaceAbove)}px`;
  }
}
