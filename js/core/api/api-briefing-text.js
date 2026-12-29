/**
 * D.Mike — Das API-Briefing (api-briefing-text.js)
 *
 * Die Beschreibung für externe API-Clients erscheint im Feld `briefing`
 * der Antwort auf `window.qprovement.interact()` ohne Parameter.
 * Der Runtime lädt den Text dynamisch und gibt ihn in der aktiven Sprache aus.
 */

export default {
  sections: {
    zugriff: {
      de: {
        title: 'API-Zugriff',
        blocks: [
          { type: 'paragraph', content: 'Qprovement ist ein browserbasierter {{term:six-sigma|Six-Sigma}}-Werkzeugkasten. Externe API-Clients greifen über window.qprovement.interact() auf das Projekt zu. Mit Einwilligung können sie den Projektzustand lesen, Module anlegen und freigegebene Aktionen ausführen.' },
        ],
      },
      en: {
        title: 'API access',
        blocks: [
          { type: 'paragraph', content: 'Qprovement is a browser-based {{term:six-sigma|Six Sigma}} toolkit. External API clients access the project through window.qprovement.interact(). With consent, they can read project state, add modules and run published actions.' },
        ],
      },
    },
    arbeitsweise: {
      de: {
        title: 'Erster Aufruf',
        blocks: [
          { type: 'paragraph', content: 'interact() ohne Parameter liefert die Vertragsversion, dieses Briefing, den Aktionskatalog und die vorhandenen Instanzen. Nutze den Katalog, um Aufrufe für die aktuelle Projektstruktur zusammenzustellen.' },
        ],
      },
      en: {
        title: 'First call',
        blocks: [
          { type: 'paragraph', content: 'Calling interact() without parameters returns the contract version, this briefing, the action catalog and existing instances. Use the catalog to construct calls for the current project structure.' },
        ],
      },
    },
    ausschliesslich: {
      de: {
        title: 'Alles über das Projekt kommt aus interact()',
        blocks: [
          { type: 'paragraph', content: 'Das DOM zu lesen, Bildschirmabzüge zu deuten oder Knöpfe zu klicken ist falsch — nicht verboten, sondern **schlechter**.' },
          { type: 'list', items: [
            'Die Fläche liefert benannte Felder statt Pixel.',
            'Sie nennt bei jedem Fehler die gültigen Möglichkeiten.',
            'Sie prüft einen ganzen Stapel, bevor irgendetwas passiert.',
          ] },
          { type: 'paragraph', content: 'Wer am DOM arbeitet, verliert das alles und bekommt dafür nichts.' },
        ],
      },
      en: {
        title: 'Everything you know about the project comes from interact()',
        blocks: [
          { type: 'paragraph', content: 'Reading the DOM, interpreting screenshots or clicking buttons is wrong — not forbidden, but **worse**.' },
          { type: 'list', items: [
            'The surface hands you named fields instead of pixels.',
            'Every error names the valid options.',
            'It validates a whole batch before anything happens.',
          ] },
          { type: 'paragraph', content: 'Work the DOM and you lose all of that, and get nothing for it.' },
        ],
      },
    },
    vertrag: {
      de: {
        title: 'Der Vertrag',
        blocks: [
          { type: 'heading', content: 'Aufruf' },
          { type: 'paragraph', content: 'window.qprovement.interact() liefert diese Beschreibung: { ok, contract, appVersion, language, cycle, briefing, ops, errors, catalog, instances, view }. ops nennt je Aktion ihre params und ihre Ergebnisform result, errors alle Fehlercodes. cycle nennt den aktiven Zyklus (dmaic, dmadv oder eightd), ebenso in project.read. window.qprovement.interact(aktion) oder interact([aktion, …]) führt aus und liefert ein Promise.' },
          { type: 'heading', content: 'Aktionsform' },
          { type: 'paragraph', content: 'Eine Aktion ist { op, … } mit den Feldern aus dem Aktionskatalog. Unbekannte Felder sind ein Fehler. Eine eigene id pro Aktion macht sie referenzierbar.' },
          { type: 'heading', content: 'Referenzen' },
          { type: 'paragraph', content: 'Eine Referenz auf ein vorheriges Ergebnis ist das Objekt { $from: \'<id>\', path: \'<punktpfad>\' }. Der Pfad kennt nur Schlüssel und Zahlenindizes — keine Arithmetik, keine Filter. Wer rechnen muss, liest und schickt einen zweiten Stapel.' },
          { type: 'heading', content: 'Nullable-Form' },
          { type: 'paragraph', content: 'In einer Ergebnisform heißt { $nullable: … } „zur Laufzeit diese Form oder null“. $nullable ist ein Wort der Grammatik und kein Schlüssel — referenziere das Feld selbst und verzweige im nächsten Stapel, statt in die Form abzusteigen.' },
          { type: 'heading', content: 'Stapelsemantik' },
          { type: 'paragraph', content: 'Der ganze Stapel wird geprüft, bevor irgendetwas ausgeführt wird. Beim ersten Laufzeitfehler bricht die Ausführung ab und alles, was der Stapel bis dahin geschrieben hat, wird zurückgenommen (ganz oder gar nicht); die Antwort trägt `rolledBack: true`, `results` zeigt, wie weit der Stapel kam. Ist `rolledBack` `false`, ist die Rücknahme selbst gescheitert — dann den Stand mit `read` prüfen. Ein Stapel ergibt je Instanz einen Rückgängig-Schritt.' },
          { type: 'heading', content: 'Fehlerform' },
          { type: 'paragraph', content: 'Jeder Eintrag liefert { ok: true, result } oder { ok: false, error, message, available?, param?, invariant? }. available nennt die gültigen Möglichkeiten, param den abgelehnten Schlüssel.' },
          { type: 'heading', content: 'Verfügbarkeit' },
          { type: 'paragraph', content: 'Module ohne Freigabe erscheinen im Katalog mit available: false. Sie sind beschrieben, aber nicht steuerbar — sage dem Nutzer, welches Werkzeug jetzt richtig wäre, und lass ihn es bedienen.' },
          { type: 'heading', content: 'Ansichtswechsel' },
          { type: 'paragraph', content: 'Lesen (instance.call mit method: \'read\'), instance.set und die Kommandos auf dem Model eines Moduls laufen ohne Ansichtswechsel — in jeder Phase, auch für eine Instanz, die nie geöffnet war. Kommandos des Viewmodels und Abläufe (asyncTask samt .cancel) brauchen das lebende Viewmodel: dafür zeigt instance.call die Zielinstanz an, bevor die Methode läuft. Welcher Weg gilt, entscheidet die Fläche; du rufst in beiden Fällen gleich. Eine Instanz anzeigen willst du ausdrücklich mit instance.open.' },
          { type: 'heading', content: 'Erklärte Schlüssel' },
          { type: 'paragraph', content: 'module.describe beschreibt Aktionen und Lesefelder samt keys: bei einem generischen Setter wie setParam jeden zulässigen Schlüssel, bei einem Ergebnisfeld wie result jede Kennzahl, je mit type und help, verschachtelt in keys der nächsten Ebene. Eine leere keys-Liste heißt: keine erklärte Struktur. optional: true heißt, der Schlüssel fehlt in manchen Zuständen, etwa je Kartentyp oder bei einseitiger Toleranz. Ein type wie Object<string, …> ist eine Map mit Schlüsseln aus den Daten, etwa je Prüfer; keys beschreibt dann einen Eintrag. Derselbe help-Text erscheint in der Oberfläche an der Beschriftung, wenn der Mensch Alt hält. notes nennt Regeln über mehrere Felder; eine Ablehnung wegen einer solchen Regel trägt invariant.' },
        ],
      },
      en: {
        title: 'The contract',
        blocks: [
          { type: 'heading', content: 'Calling' },
          { type: 'paragraph', content: 'window.qprovement.interact() returns this description: { ok, contract, appVersion, language, cycle, briefing, ops, errors, catalog, instances, view }. ops gives each action its params and its result shape, errors every error code. cycle names the active cycle (dmaic, dmadv or eightd), as it does in project.read. window.qprovement.interact(action) or interact([action, …]) executes and returns a Promise.' },
          { type: 'heading', content: 'Action form' },
          { type: 'paragraph', content: 'An action is { op, … } with the fields from the action catalog. Unknown fields are an error. Giving an action its own id makes it referenceable.' },
          { type: 'heading', content: 'References' },
          { type: 'paragraph', content: 'A reference to an earlier result is the object { $from: \'<id>\', path: \'<dot-path>\' }. The path knows keys and numeric indices only — no arithmetic, no filters. If you need to compute, read and send a second batch.' },
          { type: 'heading', content: 'Nullable shape' },
          { type: 'paragraph', content: 'In a result shape, { $nullable: … } means “this shape or null at runtime”. $nullable is a word of the grammar, not a key — reference the field itself and branch in a second batch instead of descending into the shape.' },
          { type: 'heading', content: 'Batch semantics' },
          { type: 'paragraph', content: 'The whole batch is validated before anything runs. On the first runtime error execution stops and everything the batch has written so far is rolled back (all or nothing); the response carries `rolledBack: true`, and `results` shows how far the batch got. If `rolledBack` is `false`, the rollback itself failed — check the state with `read`. A batch gives one undo step per instance.' },
          { type: 'heading', content: 'Error form' },
          { type: 'paragraph', content: 'Each entry returns { ok: true, result } or { ok: false, error, message, available?, param?, invariant? }. available names the valid alternatives, param the rejected key.' },
          { type: 'heading', content: 'Availability' },
          { type: 'paragraph', content: 'Modules without a release appear in the catalog with available: false. They are described but not operable — tell the user which tool would be right now and let them drive it.' },
          { type: 'heading', content: 'View switching' },
          { type: 'paragraph', content: 'Reading (instance.call with method: \'read\'), instance.set and the commands on the Model of a module run without switching the view — in every phase, also for an instance that was never opened. Viewmodel commands and async tasks (asyncTask including .cancel) need the live Viewmodel: for those instance.call shows the target instance before the method runs. The surface decides which path applies; you call the same way in both cases. To show an instance, use instance.open explicitly.' },
          { type: 'heading', content: 'Declared keys' },
          { type: 'paragraph', content: 'module.describe describes actions and read fields including keys: for a generic setter such as setParam every allowed key, for a result field such as result every figure, each with type and help, nested in the keys of the next level. An empty keys list means no declared structure. optional: true means the key is absent in some states, for example per chart type or with a one-sided tolerance. A type such as Object<string, …> is a map whose keys come from the data, for example one per appraiser; keys then describes one entry. The same help text appears in the interface at the label when the user holds Alt. notes names rules across several fields; a rejection because of such a rule carries invariant.' },
        ],
      },
    },
    fehlgriffe: {
      de: {
        title: 'Fehlgriffe, die tatsächlich passieren',
        blocks: [
          { type: 'definition', term: 'Unbekanntes Feld', content: 'Ein Feld, das der Aktionskatalog nicht kennt, ist ein Fehler und wird nicht still ignoriert — damit ein Tippfehler sofort auffällt.' },
          { type: 'definition', term: 'Referenzen zeigen nur rückwärts', content: 'Ein { $from } darf nur auf eine Aktion vor der eigenen zeigen. Vorwärts ist ein Prüffehler, und dann wird nichts ausgeführt.' },
          { type: 'definition', term: 'path kennt keine Arithmetik', content: 'Ein Punktpfad mit Zahlenindizes, nichts weiter. Keine Filter, keine Ausdrücke. Wer transformieren muss, liest und schickt einen zweiten Stapel.' },
          { type: 'definition', term: 'available: false heißt beschrieben, nicht steuerbar', content: 'Ein Modul ohne Freigabe erscheint im Katalog und hat eine Beschreibung, aber keine aufrufbaren Aktionen. Sage dem Nutzer, welches Werkzeug jetzt dran wäre, statt eine Methode zu erfinden.' },
          { type: 'definition', term: 'Ansichtswechsel nur, wo das Viewmodel gebraucht wird', content: 'read, instance.set und Model-Kommandos laufen ohne Ansichtswechsel; der Nutzer bleibt, wo er ist. Kommandos des Viewmodels und Abläufe zeigen die Zielinstanz an — ein Stapel über mehrere solcher Instanzen springt sichtbar hin und her. Zum Anzeigen dient instance.open.' },
          { type: 'definition', term: 'stale_revision: erst lesen, dann schreiben', content: 'Du kannst nur in eine Instanz schreiben, deren aktuellen Inhalt du gelesen hast — mit instance.call, method: \'read\'. Das gilt für jede Instanz, auch nach einem Neuladen der Seite. Eigene Schreibzugriffe zählen als gelesen; hat der Nutzer seither selbst etwas geändert, scheitert der Schreibzugriff mit stale_revision, und du liest neu. module.add, module.duplicate und module.remove brauchen ebenso ein vorheriges project.read oder interact() ohne Parameter. Schreibt eine Aktion nebenbei in eine andere Instanz, ist diese danach veraltet, bis du sie liest.' },
          { type: 'definition', term: 'instance.set und Kommandos', content: 'Module mit deklarativem Model nehmen Felder über instance.set ({ instance, values: { feld: wert } }) — alles wird geprüft, dann alles geschrieben; Ansichtsfelder sind nicht setzbar. Ihre Aktionen sind Kommandos mit genau einem Objekt als Argument (args: [{ … }]); die Schlüssel stehen in module.describe unter keys des Parameters command.' },
        ],
      },
      en: {
        title: 'Mistakes that actually happen',
        blocks: [
          { type: 'definition', term: 'Unknown field', content: 'A field the action catalog does not know is an error and is not silently ignored — so that a typo shows up at once.' },
          { type: 'definition', term: 'References only point backwards', content: 'A { $from } may only point at an action before its own. Forwards is a validation error, and then nothing is executed.' },
          { type: 'definition', term: 'path knows no arithmetic', content: 'A dot path with numeric indices, nothing more. No filters, no expressions. If you need to transform, read and send a second batch.' },
          { type: 'definition', term: 'available: false means described, not operable', content: 'A module without a release appears in the catalog and has a description, but no callable actions. Tell the user which tool would be next instead of inventing a method.' },
          { type: 'definition', term: 'The view switches only where the Viewmodel is needed', content: 'read, instance.set and Model commands run without switching the view; the user stays where they are. Viewmodel commands and async tasks show the target instance — a batch across several such instances visibly jumps back and forth. To show an instance, use instance.open.' },
          { type: 'definition', term: 'stale_revision: read before you write', content: 'You can only write to an instance whose current content you have read — with instance.call, method: \'read\'. That holds for every instance, also after a page reload. Your own writes count as read; if the user has changed something since, the write fails with stale_revision and you read again. module.add, module.duplicate and module.remove likewise need a prior project.read or a parameterless interact(). If an action also writes to another instance, that instance is stale until you read it.' },
          { type: 'definition', term: 'instance.set and commands', content: 'Modules with a declarative model take fields through instance.set ({ instance, values: { field: value } }) — everything is checked, then everything is written; view fields cannot be set. Their actions are commands with exactly one object as argument (args: [{ … }]); module.describe lists its keys under keys of the parameter command.' },
        ],
      },
    },
    tabellenstaende: {
      de: {
        title: 'Vorher und nachher vergleichen',
        blocks: [
          { type: 'paragraph', content: 'Mit tableState.remember merkst du dir eine Ergebnistabelle, wie sie jetzt ist, zum Beispiel vor einer Verbesserung. tableState.compare zeigt später je Zelle, was sich geändert hat. Es sind dieselben Stände, die der Nutzer im Menü der Tabelle sieht.' },
          { type: 'list', items: [
            'tableState.list nennt die Tabellen einer Instanz, ihre Auswahlen und ihre Stände. Gibt es mehrere Auswahlen, übergib eine davon unverändert als params.',
            'compare liefert Rohwerte, und zwar nur für Zeilen mit einem Unterschied.',
            'Ein vorheriges read ist für diese Aktionen nicht nötig.',
            'tableState.remove fragt den Nutzer. Lehnt er ab, kommt user_declined: respektiere das und frage nicht sofort noch einmal.',
          ] },
        ],
      },
      en: {
        title: 'Comparing before and after',
        blocks: [
          { type: 'paragraph', content: 'tableState.remember keeps a result table as it is now, for example before an improvement. Later tableState.compare shows per cell what has changed. These are the same states the user sees in the menu of the table.' },
          { type: 'list', items: [
            'tableState.list names the tables of an instance, their selections and their states. If there are several selections, pass one of them unchanged as params.',
            'compare returns raw values, and only for rows with a difference.',
            'These actions need no read before.',
            'tableState.remove asks the user. If they decline, you get user_declined: respect that and do not ask again at once.',
          ] },
        ],
      },
    },
    grenzen: {
      de: {
        title: 'Grenzen',
        blocks: [
          { type: 'definition', term: 'Zahlen, keine Bilder', content: 'Ein Diagramm siehst du nicht. Du bekommst die Werte, aus denen es gezeichnet ist.' },
          { type: 'definition', term: 'Kein Rückgängig', content: 'Die Fläche hat keine Rücknahme über mehrere Aktionen. Der Nutzer wurde beim Verbinden zum Export aufgefordert — das ist sein Sicherungsnetz, nicht deines.' },
          { type: 'definition', term: 'Aufrufe werden serialisiert', content: 'Zwei nebenläufige interact()-Aufrufe können ihre Effekte nicht verschränken; die Prüfung gilt gegen den Zustand zum Beginn der Ausführung.' },
          { type: 'definition', term: 'ok: true heißt angewandt und gespeichert', content: 'Ein bestätigter Schreibzugriff ist im Projektzustand angewandt und gespeichert, bevor die Antwort kommt. Ein Neuladen oder ein Export direkt danach verliert nichts.' },
        ],
      },
      en: {
        title: 'Limits',
        blocks: [
          { type: 'definition', term: 'Numbers, not pictures', content: 'You cannot see a chart. You get the values it is drawn from.' },
          { type: 'definition', term: 'No undo', content: 'The surface has no multi-action undo. The user was prompted to export when granting access — that is their safety net, not yours.' },
          { type: 'definition', term: 'Calls are serialized', content: 'Two concurrent interact() calls cannot interleave their effects; validation holds against the state at the start of execution.' },
          { type: 'definition', term: 'ok: true means applied and saved', content: 'A confirmed write has been applied to the project state and saved before the answer arrives. A reload or an export straight afterwards loses nothing.' },
        ],
      },
    },
  },
};
