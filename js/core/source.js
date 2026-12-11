/**
 * D.Mike — Reaktiver Leser `Source` (source.js)
 *
 * Kernbaustein für alles, was fremde Arbeitsblätter liest (`derived`, Kacheln,
 * Altleser). `createSource(stateManager)` liefert `{ read, list }` über den je
 * `stateManager` registrierten `readSync` (`registerReader`). Jedes Lesen hängt
 * an reaktive Zähler: `read(instanceId)` an `touch(instanceId)`, `list()` an
 * `touch('#list')`. Ein `computed` oder Getter, der so liest, rechnet neu,
 * sobald sich das Blatt ändert, nachgeladen wird oder ein Blatt dazukommt.
 * Den Zähler erhöhen die Ereignisse (ein Abonnent je Bus,
 * `installWorksheetRevisions`; der gespeicherte Stand einer Instanz, die kein
 * Arbeitsblatt ist, über `data:changed` `module:<id>` nur ihren eigenen Zähler),
 * ein frisch geladenes Modul den Zähler seiner Instanz (`ensureLoaded`) und,
 * sofort beim Kommando, das Arbeitsblatt
 * selbst (`bumpWorksheetRevision`): das Ereignis kommt erst im nächsten Frame,
 * ein `read()` direkt nach dem Kommando läse sonst den alten Stand.
 *
 * Die Registrierung und `createSource` leben Alpine-frei in `source-reader.js`,
 * die Zähler in `source-revisions.js`; beide werden hier re-exportiert. Dieser
 * Import macht die Zähler reaktiv (`Alpine.reactive`) und setzt die Haken.
 */
import Alpine from '@alpinejs/csp';
import { setTouchHook, setLoadedHook } from './source-reader.js';
import { touch, bumpInstance, useReactivity } from './source-revisions.js';

export { registerReader, createSource, deferredSource, NO_SOURCE } from './source-reader.js';
export { touch, bumpWorksheetRevisions, bumpWorksheetRevision, installWorksheetRevisions } from './source-revisions.js';

useReactivity(Alpine.reactive);

// Jedes Lesen über den Leser hängt vom Zähler ab, auch für Altleser ohne `ctx.data`.
setTouchHook(touch);

// Ein frisch geladenes Modul macht seine Instanzen lesbar: deren Leser lesen neu.
setLoadedHook(bumpInstance);
