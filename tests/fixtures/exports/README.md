# Goldene Export-Fixtures

Reale (oder realistisch nachgebildete) Export-Dateien aus jedem veröffentlichten
D.Mike-Release. Sie dienen als Regressions-Schutz: jede Datei hier muss von
`migrateToLatest()` ohne Fehler auf die aktuelle Version gehoben werden können —
**und** das Ergebnis muss von den Modulen ohne `setState()`-Crash gelesen werden
können.

## Naming

```
v{MAJOR.MINOR.PATCH}_single_project.json   ← exportJSON()-Format
v{MAJOR.MINOR.PATCH}_all_projects.json     ← exportAllJSON()-Format
v{MAJOR.MINOR.PATCH}_schema_project.json   ← exportJSON(), Modulzustände mit `_schema` (ab v2.0, erzeugt)
```

## Umfang

Die Fixtures sind bewusst **breit angelegt** und decken möglichst viele Module
mit nicht-trivialen Zuständen ab, damit jedes Modul beim Import realistisch
getestet wird (nicht nur Shape-Sanity, sondern auch echte `setState()`-Pfade
mit Worksheet-Referenzen, Analyseergebnissen usw.).

Aktueller Stand:

| Datei                           | Projekte | Modul-Instanzen |
|---------------------------------|----------|-----------------|
| v0.2.0_single_project.json      | 1        | 19              |
| v0.2.0_all_projects.json        | 2        | 18              |
| v0.3.0_single_project.json      | 1        | 34              |
| v0.3.0_all_projects.json        | 3        | 38              |
| v0.5.0_8d_project.json          | 1        | 19              |
| v0.9.0_single_project.json      | 1        | 11              |
| v1.0.0_single_project.json      | 1        | 11              |
| v1.1.0_single_project.json      | 1        | 11              |
| v1.2.0_single_project.json      | 1        | 11              |
| v1.3.0_single_project.json      | 1        | 11              |
| v1.4.0_single_project.json      | 1        | 11              |
| v1.5.0_single_project.json      | 1        | 11              |
| v1.6.0_single_project.json      | 1        | 11              |
| v1.7.0_single_project.json      | 1        | 11              |
| v1.8.0_single_project.json      | 1        | 11              |
| v1.9.0_single_project.json      | 1        | 11              |
| v1.9.6_models_project.json      | 1        | 5               |
| v2.0.0_single_project.json      | 1        | 11              |
| v2.1.0_single_project.json      | 1        | 11              |
| v2.2.0_single_project.json      | 1        | 11              |
| v2.2.1_single_project.json      | 1        | 11              |
| v2.3.0_single_project.json      | 1        | 11              |
| v2.4.0_single_project.json      | 1        | 11              |
| v2.5.0_single_project.json      | 1        | 11              |
| v2.5.1_single_project.json      | 1        | 11              |
| v2.5.2_single_project.json      | 1        | 11              |
| v2.6.0_single_project.json      | 1        | 11              |
| v2.7.0_single_project.json      | 1        | 11              |
| v2.8.0_single_project.json      | 1        | 11              |
| v2.9.0_single_project.json      | 1        | 11              |
| v2.10.0_single_project.json     | 1        | 11              |
| v2.11.0_single_project.json     | 1        | 11              |
| v2.12.0_single_project.json     | 1        | 11              |
| v2.13.0_single_project.json     | 1        | 11              |
| v2.14.0_single_project.json     | 1        | 11              |
| v2.15.0_single_project.json     | 1        | 11              |
| v2.16.0_single_project.json     | 1        | 11              |
| v2.17.0_single_project.json     | 1        | 11              |
| v2.18.0_single_project.json     | 1        | 11              |
| v2.0.0_schema_project.json      | 1        | 77              |
| v2.3.0_schema_project.json      | 1        | 77              |
| v2.4.0_schema_project.json      | 1        | 77              |
| v2.5.0_schema_project.json      | 1        | 77              |
| v2.5.3_schema_project.json      | 1        | 77              |
| v2.6.0_schema_project.json      | 1        | 77              |
| v2.7.0_schema_project.json      | 1        | 77              |
| v2.8.0_schema_project.json      | 1        | 78              |
| v2.9.0_schema_project.json      | 1        | 78              |
| v2.10.0_schema_project.json     | 1        | 78              |
| v2.11.0_schema_project.json     | 1        | 78              |
| v2.12.0_schema_project.json     | 1        | 81              |
| v2.13.0_schema_project.json     | 1        | 85              |
| v2.14.0_schema_project.json     | 1        | 85              |
| v2.15.0_schema_project.json     | 1        | 87              |
| v2.16.0_schema_project.json     | 1        | 87              |

Die v0.3-Fixtures decken zusammen **alle produktiven Module** aus
`js/modules/manifest.js` mindestens einmal ab. Wenn ein neues Modul hinzukommt,
**muss** es in mindestens eine der v0.3-Fixtures aufgenommen werden, damit der
Import-Pfad in der Regression mitläuft.

Die v0.5-Fixture demonstriert den neuen `eightd`-Zyklus mit Modulen über alle
D-Phasen — sie hält die Phasen-Struktur D0…D8 + `data`/`extras` für künftige
Regressionen fest.

Die v1.0-Fixture ist der inhaltsgleiche Nachzug der v0.9-Fixture auf das erste
stabile Release: zwischen 0.9 und 1.0 hat sich am Export-Format nichts geändert
(kein Migrationsschritt in `js/core/migrations.js`), die Fixture hält die
aktuelle MAJOR.MINOR-Linie für den Release-Gate-Test
`current VERSION fixture exists` fest.

Die v1.1-Fixture zieht dasselbe für die 1.1-Linie nach: 1.1 bringt mit
`multi-vari` ein neues Modul, aber keine Änderung an der Struktur des
Export-JSON — bestehende Felder bleiben unverändert, deshalb gibt es auch
hier keinen Migrationsschritt `1.0→1.1`.

Die v1.2-Fixture zieht die 1.2-Linie nach. 1.2 ergänzt den Modulzustand
additiv (u. a. `equalVariances` im Hypothesentest, `scale` in der
C&E-Matrix, `method`/`fmeaType` in der FMEA, Regelwerk in MSA Typ 5);
fehlende Felder in älteren Dateien bekommen beim Laden ihren Standardwert
(FMEA ohne `method` → RPZ). Deshalb gibt es keinen Migrationsschritt
`1.1→1.2`. Die Fixture setzt `equalVariances: true` im Hypothesentest, damit
das neue Feld in künftigen Migrationen mitläuft.

Die v1.3-Fixture zieht die 1.3-Linie nach. 1.3 bringt neue Module
(Umfrage-Baukasten, Resampling, Attributtests) und ergänzt den Modulzustand
additiv (u. a. Schätzer, `unbiased`, `mrSpan` und Untergruppen-ID-Spalte in
der Prozessfähigkeit, Vermeidungsmaßnahme/besonderes Merkmal/Begründung in
der FMEA, Achsentitel-Bearbeitungen je Modulinstanz). Fehlende Felder in
älteren Dateien bekommen beim Laden ihren Standardwert, deshalb gibt es keinen
Migrationsschritt `1.2→1.3`. Die Fixture setzt `unbiased: false` und
`mrSpan: '3'` in der Prozessfähigkeit, damit die neuen Felder in künftigen
Migrationen mitlaufen.

Die v1.4-Fixture zieht die 1.4-Linie nach. 1.4 bringt mit der
TRIZ-Funktionsanalyse ein neues Modul und neue Testarten (gepaarte Tests,
Bonett-Varianztests, Welch-ANOVA, Poisson-Raten, McNemar, Äquivalenz); der
Modulzustand wächst nur additiv, fehlende Felder bekommen beim Laden ihren
Standardwert. Deshalb gibt es keinen Migrationsschritt `1.3→1.4`, und die
Fixture ist inhaltsgleich mit der v1.3-Fixture.

Die v1.5-Fixture zieht die 1.5-Linie nach. 1.5 bringt mit dem
Morphologischen Kasten ein neues Modul; der Modulzustand wächst nur
additiv, fehlende Felder bekommen beim Laden ihren Standardwert. Deshalb
gibt es keinen Migrationsschritt `1.4→1.5`, und die Fixture ist
inhaltsgleich mit der v1.4-Fixture.

Die v1.6-Fixture zieht die 1.6-Linie nach. 1.6 bringt kein neues Modul,
aber den Kurs „Statistik-Grundlagen“, Vertrag 2 der Agentenfläche und
additive Ergänzungen am Modulzustand; fehlende Felder bekommen beim Laden ihren
Standardwert. Deshalb gibt es keinen Migrationsschritt `1.5→1.6`, und die
Fixture ist inhaltsgleich mit der v1.5-Fixture.

Die v1.7-Fixture zieht die 1.7-Linie nach. 1.7 bringt kein neues Modul,
aber den Achsenbereich im Grafik-Editor (`axisRange` in den Diagramm-
Einstellungen und im Histogramm) und die generische Löschbestätigung; das
neue Feld ist additiv und fehlt in älteren Exporten einfach. Deshalb gibt es
keinen Migrationsschritt `1.6→1.7`, und die Fixture ist inhaltsgleich mit der
v1.6-Fixture.

Die v1.8-Fixture zieht die 1.8-Linie nach. 1.8 bringt kein neues Modul,
aber die Legenden-Schriftgröße (`legendSize`) und die feste Diagrammgröße
(`chartWidth`, `chartHeight`, `sizeExportOnly`) in den Diagramm-Einstellungen
und im Histogramm; die neuen Felder sind additiv und fehlen in älteren
Exporten einfach. Deshalb gibt es keinen Migrationsschritt `1.7→1.8`, und die
Fixture ist inhaltsgleich mit der v1.7-Fixture.

Die v1.9-Fixture zieht die 1.9-Linie nach. 1.9 bringt kein neues Modul,
aber Fehlerbalken je Datenreihe im XY-Plot (`errorBars` in
`datasets[]`); das neue Feld ist additiv und fehlt in älteren Exporten
einfach (das Modell ergänzt `mode: 'none'`). Deshalb gibt es keinen
Migrationsschritt `1.8→1.9`, und die Fixture ist inhaltsgleich mit der
v1.8-Fixture.

## Pflicht beim Release

Jeder MINOR/MAJOR-Bump muss:

1. Mindestens eine neue Fixture für die neue Version hier ablegen (am besten
   einen echten Export aus dem App-State, der typische Module abdeckt), mit
   auf die neue Version gesetzten Versionsfeldern. Der Test „current VERSION
   fixture exists“ verlangt sie.
2. Den Eintrag in `tests/core/migrations.test.js` → `KNOWN_FIXTURES` ergänzen.
3. Den passenden Migrationsschritt in `js/core/migrations.js` schreiben.
4. Auch bei einem PATCH: Nach dem Tag (ein lokaler, noch nicht gepushter
   genügt) `node tools/golden-exports/generate.mjs --distinct tests/fixtures/exports`
   laufen lassen. Hat sich die gespeicherte Form geändert (ein Modul hebt
   `_schema.version`, ein Feld kommt hinzu, der Umschlag ändert sich), entsteht
   eine neue `v…_schema_project.json`; sie in `KNOWN_FIXTURES` und
   `SCHEMA_GOLDENS` (`tests/core/golden-schema-exports.test.js`) eintragen.
   Vorhandene Dateien lässt der Lauf unverändert. Die neue Datei gehört in den
   getaggten Commit: vor dem Push den Release-Commit ergänzen und den Tag neu
   setzen. Bis dahin darf die neueste Datei hinter einem Versionssprung
   zurückliegen; der Test „is not newer than any module's schema and covers
   every module“ schlägt nur fehl, wenn sie neuer als der Code ist oder ein
   Modul fehlt. Ein neues Modul trägt man bis dahin mit seinem Release in
   `ADDED_SINCE_GOLDEN` ein (gleiche Testdatei); ab diesem Release verlangt
   der Test es wieder.

Die Tests in `migrations.test.js` laden alle Fixtures via `fetch()` und prüfen,
dass sie sauber bis zur aktuellen Version migrieren. Schlägt der Test fehl,
fehlt entweder ein Migrationsschritt oder dieser ist fehlerhaft.

## Konventionen für neue/erweiterte Fixtures

- **Nur gespeicherte Formen**: jeder Modulzustand hat die Form, die die App
  der jeweiligen Version tatsächlich schrieb (Feldnamen, Wertebereiche,
  Schlüssel von Auswahllisten) — nachzulesen im `getState`/`toJSON` dieser
  Version in der Git-Historie. Eine erfundene Form prüft nur eine Migration,
  die kein Nutzer braucht. Geprüft und angeglichen (2026-12):
  `pairwise-comparison` (Matrix aus 1/0,5/0, keine AHP-Gewichte),
  `stakeholder-analysis` (Kategorie aus der Auswahlliste, dazu Rolle und
  Haltung), `unit-converter` (Größenart `zeit`, Zeitzonen als Positionstext),
  `msa-typ1` (bis 0.9 Zahlen mit `lastResult`, ab 1.0 Texte mit
  `exampleWorksheetId`), `doe-advisor` (Schritt-ids des Entscheidungsbaums,
  `result` als `result:<design>`), `rest-api` (Header als Liste
  `{ key, value }`, Zuordnung `{ jsonPath, columnRef }`).
- **Stabile IDs**: `instanceId`-Werte sollen lesbar und stabil sein
  (`inst-charter`, `i-ws-1`, `v2-cpk` …) — nicht zufällige UUIDs. Das macht
  Diff-Reviews und Test-Assertions deutlich einfacher.
- **Konsistente Worksheet-Refs**: wenn ein Modul auf Worksheet-Spalten verweist
  (`{ instanceId, sheetId, columnId }`), müssen die referenzierten IDs in der
  Worksheet-Fixture tatsächlich existieren — sonst läuft `setState()` zwar
  durch, aber das Modul bricht beim ersten Render.
- **Realistische Inhalte (DE/EN gemischt erlaubt)**: damit Reviewer beim
  Lesen der JSONs schnell verstehen, was das fiktive Projekt tut.
- **Keine Binärdaten**: keine eingebetteten Bilder/PDF/etc. — diese würden
  die Fixtures unnötig aufblähen, ohne den Migrationspfad zu härten.
- **Pre-cycle Fixtures (v0.2)**: kein `cycle`-Feld in `projectMeta`, keine
  `data`/`extras`-Phase, keine `phaseAchievementHistory`. Die Migration ergänzt
  diese.

## Niemals löschen

Auch wenn eine Fixture trivial aussieht — sie ist der Beweis, dass alle
historischen Datenformate weiterhin lesbar bleiben. Erst wenn ein MAJOR-Bump
das Migrationsverbot rechtfertigt (z.B. v2 → v3 unterstützt v0.x nicht mehr),
darf eine Fixture mit dem entsprechenden Vermerk im CHANGELOG entfernt werden.

Die v1.9.6-Fixture `v1.9.6_models_project.json` ist ein echter Einzelexport der
Altform mit den Projektschlüsseln `models` und `optimizations`:
`regression` mit Modell `m-a`, `glm-regression` mit `m-b`, Waise `m-c`
(Besitzer gelöscht), `response-optimization` mit `o1` über `m-a`/`m-c` und
einer unverwiesenen Optimierung `o2`. `migrations.test.js` führt sie durch die
Versionskette und `adoptProjectModels` (`js/core/project-models.js`).

Die v2.0.0-Fixture ist die v1.9.0-Fixture mit auf 2.0.0 gesetzten
Versionsfeldern. Der MAJOR-Sprung braucht keinen eigenen Migrationsschritt:
die Projektschlüssel `models`/`optimizations` der Altform übernimmt
`adoptProjectModels` beim Laden in ihre Besitzer-Module (Beleg:
`v1.9.6_models_project.json`), ein Migrationsschritt `1.9→2.0` ist deshalb
nicht nötig.

Die v2.1.0-Fixture ist die v2.0.0-Fixture mit auf 2.1.0 gesetzten
Versionsfeldern. 2.1 bringt den Tabellen-Export (Export-Knopf an den
Ergebnistabellen); die exportierten Tabellen werden aus dem Modulzustand
abgeleitet und nicht gespeichert, der Zustand selbst bleibt unverändert.
Deshalb gibt es keinen Migrationsschritt `2.0→2.1`.

Die v2.2.0-Fixture ist die v2.1.0-Fixture mit auf 2.2.0 gesetzten
Versionsfeldern. 2.2 schließt die übrigen Module an den Tabellen-Export an
und setzt den Export-Knopf in eine eigene Kopfzelle; der Modulzustand bleibt
unverändert. Deshalb gibt es keinen Migrationsschritt `2.1→2.2`.

Die v2.2.1-Fixture ist die v2.2.0-Fixture mit auf 2.2.1 gesetzten
Versionsfeldern. 2.2.1 ändert nur die Darstellung des Export-Knopfs
(schmale Kopfzelle, transparenter Hintergrund); kein Migrationsschritt.

Die v2.3.0-Fixture ist die v2.2.1-Fixture mit auf 2.3.0 gesetzten
Versionsfeldern. 2.3 erweitert den Zustand von `contour-plot` und
`control-chart`; beide Module migrieren ihn beim Öffnen selbst
(`domain/migrations.js`). Deshalb gibt es keinen Migrationsschritt `2.2→2.3`.

Die v2.4.0-Fixture ist die v2.3.0-Fixture mit auf 2.4.0 gesetzten
Versionsfeldern. 2.4 erweitert den Zustand von `xy-plot`, `control-chart` und
`random-generator`; die beiden letzten migrieren ihn beim Öffnen selbst
(`domain/migrations.js`). Deshalb gibt es keinen Migrationsschritt `2.3→2.4`.

Die v2.5.0-Fixture ist die v2.4.0-Fixture mit auf 2.5.0 gesetzten
Versionsfeldern. 2.5 erweitert den Zustand von `data-transformation`,
`distribution-fit` und `worksheet` (verknüpfte Tabellen); `data-transformation`
migriert ihn beim Öffnen selbst (`domain/migrations.js`), die übrigen Felder sind
optional. Deshalb gibt es keinen Migrationsschritt `2.4→2.5`.

Die v2.5.1-Fixture ist die v2.5.0-Fixture mit auf 2.5.1 gesetzten
Versionsfeldern. 2.5.1 ergänzt in den Diagramm-Einstellungen von
`gage-run-chart`, `multi-vari`, `msa-typ2` und `msa-typ5` das optionale Feld
`seriesStyles`; kein Migrationsschritt.

Die v2.5.2-Fixture ist die v2.5.1-Fixture mit auf 2.5.2 gesetzten
Versionsfeldern. 2.5.2 ändert nur Bedienung, Darstellung und Tests; das
Exportformat bleibt gleich, kein Migrationsschritt.

Die v2.6.0-Fixture ist die v2.5.2-Fixture mit auf 2.6.0 gesetzten
Versionsfeldern. 2.6 ergänzt den Zustand von `hypothesis-test` um die
Kategorie „Äquivalenz“ (TOST) mit ihren Grenzen; das Modul hebt ältere
Zustände beim Öffnen selbst an (`domain/migrations.js`, `1.0→1.1`). Deshalb
gibt es keinen Migrationsschritt `2.5→2.6`.

Die v2.7.0-Fixture ist die v2.6.0-Fixture mit auf 2.7.0 gesetzten
Versionsfeldern. 2.7 begrenzt im Modul `resampling` die Wiederholungen B auf
1 000 … 100 000; das Modul setzt einen gespeicherten Wert außerhalb beim Öffnen
selbst auf die nächste Grenze (`domain/migrations.js`, `1.0→1.1`). Deshalb gibt
es keinen Migrationsschritt `2.6→2.7`.

Die v2.8.0-Fixture ist die v2.7.0-Fixture mit auf 2.8.0 gesetzten
Versionsfeldern. 2.8 bringt mit dem Lenkungsplan (`control-plan`) ein neues
Modul und Anmerkungen mit Datum und Benutzer in `control-chart` (Schema 1.3)
und `attribute-control-chart` (Schema 1.1); beide Module heben ältere Zustände
beim Öffnen selbst an (`domain/migrations.js`). Deshalb gibt es keinen
Migrationsschritt `2.7→2.8`.

Die v2.9.0-Fixture ist die v2.8.0-Fixture mit auf 2.9.0 gesetzten
Versionsfeldern. 2.9 gibt Zeilen von `datasets` eine optionale `id` und
speichert Reihen-Einstellungen nach festem Schlüssel; die Diagramm-Module
heben dafür ihre Schemaversion an und ältere Zustände beim Öffnen selbst
(`domain/migrations.js`). Deshalb gibt es keinen Migrationsschritt `2.8→2.9`.

Die v2.10.0-Fixture ist die v2.9.0-Fixture mit auf 2.10.0 gesetzten
Versionsfeldern. 2.10 gibt dem Arbeitsblatt stabile Zeilen-`rowIds` (Schema 1.1)
und verankert Regelkarten-Anmerkungen an der Arbeitsblatt-Zeile (`control-chart`
1.4); beide Module heben ältere Zustände beim Öffnen selbst an
(`domain/migrations.js`). Deshalb gibt es keinen Migrationsschritt `2.9→2.10`.

Die v2.11.0-Fixture ist die v2.10.0-Fixture mit auf 2.11.0 gesetzten
Versionsfeldern. 2.11 speichert die Kriterien des Paarvergleichs als Objekte mit
ihrem Knoten im VoC→CTx-Baum (`pairwise-comparison` 2.0) und verankert
Anmerkungen der attributiven Regelkarte an der Arbeitsblatt-Zeile
(`attribute-control-chart` 1.2); beide Module heben ältere Zustände beim Öffnen
selbst an (`domain/migrations.js`). Deshalb gibt es keinen Migrationsschritt
`2.10→2.11`.

Die v2.12.0-Fixture ist die v2.11.0-Fixture mit auf 2.12.0 gesetzten
Versionsfeldern. 2.12 bringt drei neue Module (`attribute-capability`,
`data-collection-plan`, `solution-selection`) und neue Formatstände bei zwölf
Modulen (Tabelle unten); die Module heben ältere Zustände beim Öffnen selbst an
(`domain/migrations.js`). Deshalb gibt es keinen Migrationsschritt `2.11→2.12`.

Die v2.13.0-Fixture ist die v2.12.0-Fixture mit auf 2.13.0 gesetzten
Versionsfeldern. 2.13 bringt vier neue Module (`benefit-tracking`,
`brainwriting`, `dot-plot`, `risk-register`) und neue Formatstände bei sechs
Modulen (Tabelle unten); die Module heben ältere Zustände beim Öffnen selbst an
(`domain/migrations.js`). Deshalb gibt es keinen Migrationsschritt `2.12→2.13`.

Die v2.14.0-Fixture ist die v2.13.0-Fixture mit auf 2.14.0 gesetzten
Versionsfeldern. 2.14 bringt keine neuen Module und keinen neuen Formatstand;
vier Module bekommen Felder dazu (Tabelle unten), die in älteren Zuständen
beim Öffnen ihre Vorgabe erhalten. Deshalb gibt es keinen Migrationsschritt
`2.13→2.14`.

Die v2.15.0-Fixture ist die v2.14.0-Fixture mit auf 2.15.0 gesetzten
Versionsfeldern. 2.15 bringt zwei neue Module (`affinity-diagram`,
`project-closure`) und keinen neuen Formatstand; neue Felder der übrigen
Module sind optional und fehlen in älteren Zuständen einfach. Deshalb gibt es
keinen Migrationsschritt `2.14→2.15`.

Die v2.16.0-Fixture ist die v2.15.0-Fixture mit auf 2.16.0 gesetzten
Versionsfeldern. 2.16 bringt keinen neuen Formatstand des Projekts; 17 Module
haben eine neue Schemaversion und migrieren ihren Zustand selbst (Tabelle
unten). Deshalb gibt es keinen Migrationsschritt `2.15→2.16`.

Die v2.17.0-Fixture ist die v2.16.0-Fixture mit auf 2.17.0 gesetzten
Versionsfeldern. 2.17 ändert, wie der Browser Projekte ablegt (Revisionen je
Instanz), nicht das Exportformat. Deshalb gibt es keinen Migrationsschritt
`2.16→2.17`.

Die v2.18.0-Fixture ist die v2.17.0-Fixture mit auf 2.18.0 gesetzten
Versionsfeldern. 2.18 ergänzt im DOE-Planer nur optionale Felder (Blöcke und
Whole Plots optimaler Pläne, Blöcke in EVOP-Projekten). Deshalb gibt es keinen
Migrationsschritt `2.17→2.18`.

## v2-Form mit `_schema` (erzeugt)

Die Dateien `v2.x.0_single_project.json` oben sind Kopien der v1.9-Fixture mit
neuen Versionsfeldern. Sie bleiben, denn auch sie sind eine Form, die v2.x
schrieb: ein Modulzustand wird erst beim Öffnen der Instanz migriert, ein v2-Export
eines aus v1.9 übernommenen Projekts trägt deshalb die alten Zustände ohne
`_schema` unverändert weiter (`msa-typ1` prüft diesen Weg über alle v2.x-Kopien).

Die Form, die v2.x für ein geöffnetes Modul schreibt, decken die
`v…_schema_project.json` ab. Sie sind **nicht von Hand geschrieben**, sondern
mit `tools/golden-exports/generate.mjs` aus dem Code des jeweiligen Release-Tags
erzeugt: je Modul eine Instanz, Zustand = `toJSON()` des Modells dieses Releases
(`_schema: { name, version }`, dann die Felder), Eingabe das erste mitgelieferte
JSON-Beispiel, das streng lädt und auf kein Worksheet verweist (35 Module, ab 2.5 36),
sonst der Vorgabezustand; Datumsversätze der Beispiele gegen den festen Tag
2026-06-01, Umschlag aus `StateManager.exportJSON()` des Releases. Eine Datei
entsteht nur, wo sich die Form gegenüber dem Release davor ändert, benannt nach
dem ersten Release, das sie schrieb:

| Datei                      | Neu in dieser Form                                                         | gleiche Form    |
|----------------------------|----------------------------------------------------------------------------|-----------------|
| v2.0.0_schema_project.json | erste `_schema`-Form, 77 Module                                            | 2.1.0 … 2.2.1   |
| v2.3.0_schema_project.json | `contour-plot` 1.1 (`goal`), `control-chart` 1.1 (`subgroupAnnotations`)    | —               |
| v2.4.0_schema_project.json | `control-chart` 1.2, `random-generator` 1.1, `transformed-imr-chart` `mrChart` | —           |
| v2.5.0_schema_project.json | `data-transformation` 1.1, `distribution-fit` `trials`; Worksheet lädt jetzt sein Beispiel | 2.5.1, 2.5.2    |
| v2.5.3_schema_project.json | Umschlag: `settings.theme` `null` (Systemthema) statt `'light'`            | 2.5.4           |
| v2.6.0_schema_project.json | `hypothesis-test` 1.1 (Äquivalenz)                                         | —               |
| v2.7.0_schema_project.json | `resampling` 1.1                                                           | 2.7.1           |
| v2.8.0_schema_project.json | `control-plan` neu (78 Module), `control-chart` 1.3, `attribute-control-chart` 1.1 (Anmerkungen mit Datum und Benutzer) | —   |
| v2.9.0_schema_project.json | optionale Zeilen-`id` in `datasets`: `bar`, `boxplot`, `heatmap`, `individual-value-plot`, `mosaic`, `pareto`, `pie-chart`, `probability-plot` 1.1, `contour-plot`, `xy-plot` 1.2, `histogram` 2.1 | —   |
| v2.10.0_schema_project.json | `worksheet` 1.1 (`rowIds`), `control-chart` 1.4 (Anmerkungen nach Zeile); `survey-builder` `transfers.kano[q].legacy` ohne Versionssprung | — |
| v2.11.0_schema_project.json | `pairwise-comparison` 2.0 (Kriterien als Objekte, `source`), `attribute-control-chart` 1.2 (Anmerkungen nach Zeile); `regression` `wholePlotRef` ohne Versionssprung | — |
| v2.12.0_schema_project.json | `attribute-capability`, `data-collection-plan`, `solution-selection` neu (81 Module); `project-charter`, `process-capability`, `ce-matrix`, `process-map` 1.1, `sample-size` 1.2, `control-chart` 1.5, `attribute-control-chart` 1.3; `annotationSets` in `rare-event-chart`, `short-run-chart`, `time-weighted-chart`, `transformed-imr-chart` 1.1 und `multivariate-control-chart` 1.2; ohne Versionssprung neue Felder in `regression`, `glm-regression`, `doe-planner`, `xy-plot` | — |
| v2.13.0_schema_project.json | `benefit-tracking`, `brainwriting`, `dot-plot`, `risk-register` neu (85 Module); `control-chart` 1.6, `attribute-control-chart` 1.4 (`stageRef`, `labelRef`), `run-chart` (`labelRef`), `control-plan`, `fmea` (MSR-Felder), `todo` 1.1; ohne Versionssprung neue Felder in `correlation`, `data-transformation`, `hypothesis-test`, `process-capability` | — |
| v2.14.0_schema_project.json | ohne Versionssprung neue Felder in `brainwriting` (`pointsPerPerson`, `groups`, `voterId`, `sort`), `doe-planner` (`evopGoal`), `fmea` (`elements`), `risk-register` (`handovers`) | — |
| v2.15.0_schema_project.json | `affinity-diagram`, `project-closure` neu (87 Module); die übrigen Module schreiben dieselbe Form wie 2.14.0 | — |
| v2.16.0_schema_project.json | `includeTotals` neu in `attribute-capability`, `attribute-test`, `correlation`, `distribution-fit`, `dot-plot`, `glm-regression`, `multi-vari`, `outlier-test`, `regression` 1.1, `boxplot`, `hypothesis-test`, `individual-value-plot`, `probability-plot`, `process-capability`, `resampling` 1.2, `contour-plot` 1.3, `histogram` 2.2; ohne Versionssprung neue Felder in `bar`, `heatmap`, `mosaic`, `pareto`, `pie-chart`, `xy-plot` (`showTotals`) und `data-import` (`textColumns`) | — |

`tests/core/golden-schema-exports.test.js` liest jede Datei über
`readImportFile` und stellt jede Instanz wie `createModule` wieder her
(`setModelName`, `loadModel`): ohne Reparatur, und Wort für Wort — gleiche
`_schema.version` ergibt den gespeicherten Zustand (plus Vorgabe der ohne
Versionssprung ergänzten Felder), eine ältere den Zustand, den das aktuelle
Release für dieselbe Eingabe schreibt (`v2.16.0_schema_project.json`). Der
Vorgabezustand des Worksheets enthält per `uid()` erzeugte Spalten-ids; ein
neuer Lauf des Generators ändert sie, die Form nicht.
