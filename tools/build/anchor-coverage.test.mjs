import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanCaptions, countAnchorCoverage, countPageAnchorCoverage } from './anchor-coverage.mjs';
import { collectAgentData } from './agent-data.mjs';
import { APP_DIR } from './build.mjs';

test('scanCaptions: Label, KPI-Beschriftung und Kopfzelle, je mit und ohne Anker', async () => {
  const html = `
    <label data-help-key="modules.foo.types.Params.a" x-text="t('a')"></label>
    <label x-text="t('b')"></label>
    <div class="dmike-kpi-label" data-help-key="modules.foo.types.Result.x">X</div>
    <div class="dmike-kpi-label big">Y</div>
    <th><span :data-help-key="col.help" x-text="col.label"></span></th>
    <th>n</th>
    <th></th>`;
  const out = scanCaptions(html).map(c => [c.kind, c.anchored]);
  assert.deepEqual(out, [
    ['label', true], ['label', false],
    ['th', true], ['th', false],
    ['kpi', true], ['kpi', false],
  ]);
});

test('scanCaptions: a help key on the header cell itself does not count, only inside it', async () => {
  // On the cell, the badge sits at the cell's right edge, far from the text.
  const html = `
    <th data-help-key="modules.foo.columns.a" x-text="t('a')"></th>
    <th><span data-help-key="modules.foo.columns.b" x-text="t('b')"></span></th>`;
  assert.deepEqual(scanCaptions(html).map(c => c.anchored), [false, true]);
});

test('scanCaptions: Ausschnitt mit Inhalt und Zeilennummer unterscheidet gleiche öffnende Tags', async () => {
  const html = '<table>\n  <th>n</th>\n  <th>\n    MW\n  </th>\n</table>';
  assert.deepEqual(scanCaptions(html).map(c => [c.snippet, c.line]), [
    ['<th>n</th>', 2], ['<th>MW</th>', 3],
  ]);
});

test('scanCaptions: langer Inhalt wird gekappt', async () => {
  const [c] = scanCaptions(`<label>${'x'.repeat(300)}</label>`);
  assert.equal(c.snippet.length, 120);
  assert.ok(c.snippet.endsWith('…'));
});

test('scanCaptions: KPI-Beschriftung mit Anker im Inhalt zählt als verankert', async () => {
  const html = '<div class="dmike-kpi-label"><span data-help-key="k">X</span></div>';
  assert.deepEqual(scanCaptions(html).map(c => [c.kind, c.anchored, c.snippet]), [
    ['kpi', true, '<div class="dmike-kpi-label"><span data-help-key="k">X</span></div>'],
  ]);
});

test('scanCaptions: a KPI sub line counts as its own caption, with or without anchor', async () => {
  const html = `
    <div class="dmike-kpi-sub" data-help-key="modules.foo.types.Result.sigma" x-text="kpi.sigmaText"></div>
    <div class="dmike-kpi-sub" x-text="kpi.ofText"></div>
    <div class="dmike-kpi-sub"><span x-text="t('threshold')"></span>: ≥ 1,33</div>
    <div class="dmike-kpi-sub"></div>`;
  assert.deepEqual(scanCaptions(html).map(c => [c.kind, c.anchored]), [
    ['kpi-sub', true], ['kpi-sub', false], ['kpi-sub', false],
  ]);
});

test('scanCaptions: dmike-kpi-subtitle or similar classes are not KPI sub lines', async () => {
  assert.deepEqual(scanCaptions('<div class="dmike-kpi-subtitle">X</div>'), []);
});

test('scanCaptions: an infobox label counts as a caption, with or without anchor', async () => {
  const html = `
    <div class="dmike-infobox dmike-infobox--warn">
      <span class="dmike-infobox__label" data-help-key="modules.foo.types.Verdict.level" x-text="verdictLabel"></span>
      <span class="dmike-infobox__detail" x-text="verdictDetail"></span>
    </div>
    <span data-help-key="k" class="dmike-infobox__label">OK</span>
    <span class="dmike-infobox__label" x-text="t('warning')"></span>
    <span class="dmike-infobox__label"></span>`;
  assert.deepEqual(scanCaptions(html).map(c => [c.kind, c.anchored]), [
    ['infobox-label', true], ['infobox-label', true], ['infobox-label', false],
  ]);
});

test('scanCaptions: dmike-infobox__detail or similar classes are not infobox labels', async () => {
  assert.deepEqual(scanCaptions(`
    <span class="dmike-infobox__detail">X</span>
    <span class="dmike-infobox__label-extra">Y</span>`), []);
});

test('scanCaptions: ein Label, das nur sein Kontrollkästchen umschließt und keinen Text hat, zählt nicht', async () => {
  assert.deepEqual(scanCaptions('<label><input type="checkbox"></label>'), []);
});

function appWith(files) {
  const dir = mkdtempSync(join(tmpdir(), 'anchor-cov-'));
  for (const [id, html] of Object.entries(files)) {
    mkdirSync(join(dir, 'js', 'modules', id), { recursive: true });
    writeFileSync(join(dir, 'js', 'modules', id, `${id}.html`), html);
  }
  return dir;
}

test('countAnchorCoverage: nur freigegebene Module, Ausnahmen zählen mit Grund als abgedeckt', async () => {
  const dir = appWith({
    foo: '<label data-help-key="k">A</label><label x-text="t(\'b\')"></label><label x-text="t(\'c\')"></label>',
    bar: '<label>nicht freigegeben</label>',
  });
  const modules = { foo: { available: true }, bar: { available: false } };
  const exemptions = { foo: [{ match: "t('c')", reason: 'Fließtext' }] };
  const out = countAnchorCoverage(dir, modules, exemptions);
  assert.equal(out.total, 3);
  assert.equal(out.covered, 2);
  assert.equal(out.exempt, 1);
  assert.equal(out.missing.length, 1);
  assert.equal(out.missing[0], 'foo: foo.html:1: <label x-text="t(\'b\')"></label>');
  assert.deepEqual(out.staleExemptions, []);
});

test('countAnchorCoverage: eine Ausnahme ohne Treffer wird als veraltet gemeldet', async () => {
  const dir = appWith({ foo: '<label data-help-key="k">A</label>' });
  const out = countAnchorCoverage(dir, { foo: { available: true } },
    { foo: [{ match: 'gibt es nicht', reason: 'x' }] });
  assert.deepEqual(out.staleExemptions, ['foo: gibt es nicht']);
});

test('countAnchorCoverage: eine Ausnahme ohne Grund ist ein Fehler', async () => {
  const dir = appWith({ foo: '<label>A</label>' });
  assert.throws(() => countAnchorCoverage(dir, { foo: { available: true } },
    { foo: [{ match: 'label', reason: '' }] }), /Grund/);
});

test('countAnchorCoverage: Ausnahme auf Inhalt trifft nur die gemeinte Kopfzelle', async () => {
  const dir = appWith({ foo: '<th>n</th><th>MW</th>' });
  const out = countAnchorCoverage(dir, { foo: { available: true } },
    { foo: [{ match: '<th>n</th>', reason: 'Stichprobenumfang je Zeile' }] });
  assert.equal(out.exempt, 1);
  assert.deepEqual(out.missing, ['foo: foo.html:1: <th>MW</th>']);
});

test('countAnchorCoverage: count meldet abweichende Trefferzahl, passende nicht', async () => {
  const dir = appWith({ foo: '<th>n</th><th>n</th><th>s</th>' });
  const out = countAnchorCoverage(dir, { foo: { available: true } }, {
    foo: [
      { match: '<th>n</th>', reason: 'je Zeile', count: 3 },
      { match: '<th>s</th>', reason: 'je Zeile', count: 1 },
    ],
  });
  assert.deepEqual(out.exemptionCountMismatches, ['foo: <th>n</th>: erwartet 3, gefunden 2']);
  assert.deepEqual(out.staleExemptions, []);
});

test('countAnchorCoverage: freigegebenes Modul ohne Ordner wird übersprungen', async () => {
  const dir = appWith({ foo: '<label>A</label>' });
  const out = countAnchorCoverage(dir, { foo: { available: true }, ghost: { available: true } }, {});
  assert.equal(out.total, 1);
});

test('Anker-Abdeckung im echten Baum: jede Beschriftung verankert oder begründet ausgenommen', async () => {
  const { modules } = await collectAgentData(APP_DIR);
  const out = countAnchorCoverage(APP_DIR, modules);
  const rows = [
    ...out.missing.map(r => `ohne Anker — ${r} → data-help-key setzen oder begründete Ausnahme in anchor-exemptions.mjs`),
    ...out.staleExemptions.map(r => `Ausnahme ohne Treffer — ${r} → match an das Markup anpassen oder Ausnahme streichen`),
    ...out.exemptionCountMismatches.map(r => `Ausnahme mit falscher Trefferzahl — ${r} → count anpassen oder match enger fassen`),
  ];
  assert.deepEqual(rows, [], `\n  ${rows.join('\n  ')}`);
});

test('countPageAnchorCoverage: checks the listed pages with their own exemptions', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'anchor-page-'));
  mkdirSync(join(dir, 'js', 'pages', 'foo'), { recursive: true });
  writeFileSync(join(dir, 'js', 'pages', 'foo', 'foo.html'),
    '<label><span data-help-key="k">A</span></label><th>B</th><th>C</th>');
  const out = countPageAnchorCoverage(dir, ['foo'], { 'pages/foo': [{ match: '<th>C</th>', reason: 'x' }] });
  assert.deepEqual([out.total, out.covered, out.exempt], [3, 2, 1]);
  assert.deepEqual(out.missing, ['pages/foo: foo.html:1: <th>B</th>']);
});

test('anchor coverage in the real tree: every caption of the checked pages is anchored or exempt', async () => {
  const out = countPageAnchorCoverage(APP_DIR);
  assert.ok(out.total > 0, 'no captions found');
  assert.deepEqual([...out.missing, ...out.staleExemptions, ...out.exemptionCountMismatches], []);
});

test('countAnchorCoverage: zählt auch resources/*.html (umgestellte Module)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'anchor-res-'));
  const res = join(dir, 'js', 'modules', 'neu', 'resources');
  mkdirSync(res, { recursive: true });
  writeFileSync(join(res, 'view.html'), '<label data-help-key="k">A</label>');
  writeFileSync(join(res, 'tile.html'), '<p>x</p>\n<label>Ohne</label>');
  const out = countAnchorCoverage(dir, { neu: { available: true } }, {});
  assert.equal(out.total, 2);
  assert.equal(out.covered, 1);
  assert.deepEqual(out.missing, ['neu: resources/tile.html:2: <label>Ohne</label>']);
});
