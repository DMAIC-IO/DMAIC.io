import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP_DIR, bundleJs, runBuild, staticClosure } from './build.mjs';
import { CONVERTED_MODULES } from './converted-modules.mjs';
import { MODULE_ORDER } from './catalog.mjs';

const ID = 'variant-example';
const ENTRY = 'js/variant-test-entry.js';
const OMIT = /^(?:\.git|index\.html|sw\.js|js\/app\.min\.js.*|js\/chunks|css\/app\.min\.css.*|css\/_bundle_entry\.css|.*\.tmp)$/;

function shadowApp(t) {
  const root = mkdtempSync(join(tmpdir(), 'dmike-additional-module-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of readdirSync(APP_DIR)) {
    if (OMIT.test(name)) continue;
    const src = join(APP_DIR, name);
    const dest = join(root, name);
    if (name === 'node_modules') symlinkSync(realpathSync(src), dest);
    else cpSync(src, dest, {
      recursive: true,
      dereference: true,
      filter: file => !OMIT.test(relative(APP_DIR, file).split(sep).join('/')),
    });
  }
  return root;
}

function addModule(root) {
  const modules = join(root, 'js', 'modules');
  const dir = join(modules, ID);
  cpSync(join(modules, 'unit-converter'), dir, { recursive: true });
  for (const name of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!name.isFile()) continue;
    const file = join(name.parentPath, name.name);
    const source = readFileSync(file, 'utf8')
      .replaceAll(/(?<!module\.)unit-converter/g, ID)
      .replaceAll('UnitConverterViewFn', 'VariantExampleViewFn');
    writeFileSync(file, source);
  }

  // The original has module-specific help exemptions. Anchor the cloned
  // controls and reference headers explicitly to exercise the regular gates.
  const template = join(dir, 'resources', 'view.html');
  const headerHelp = {
    refValue: 'fields.inputVal.help', refFrom: 'fields.unitKeys.help',
    refResult: 'types.ConversionResult.value', refTo: 'fields.toUnitKeys.help',
    tzTimezone: 'fields.tzFrom.help', tzAbbr: 'types.TimezoneResult.diffHours',
    tzDate: 'fields.tzDate.help', tzTime: 'fields.tzTime.help',
  };
  const help = key => `data-help-key="modules.${ID}.${key}"`;
  writeFileSync(template, readFileSync(template, 'utf8')
    .replace('data-ref="fromUnit" data-help-key=""', `data-ref="fromUnit" ${help('actions.setFromUnit.help')}`)
    .replace('data-ref="catTitle"', `data-ref="catTitle" ${help('fields.activeCat.help')}`)
    .replace(/<th (x-text="t\('([^']+)'\)")><\/th>/g, (tag, text, key) =>
      headerHelp[key] ? `<th><span ${help(headerHelp[key])} ${text}></span></th>` : tag));
  return dir;
}

test('additional module is listed, precached and split out with an alternate entry', async (t) => {
  const publicRoot = shadowApp(t);
  const variantRoot = shadowApp(t);
  addModule(variantRoot);
  writeFileSync(join(variantRoot, ENTRY), "import './app.js';\nexport const variantEntry = true;\n");

  const baseline = await runBuild(publicRoot);
  const extended = await runBuild(variantRoot, { extraModuleIds: [ID], entry: ENTRY });
  assert.deepEqual(baseline.moduleIds, MODULE_ORDER);
  assert.deepEqual(extended.moduleIds, [...baseline.moduleIds, ID]);
  const { MODULES } = await import(pathToFileURL(join(variantRoot, 'js/modules/catalog.generated.js')));
  assert.deepEqual(MODULES.map(mod => mod.id), extended.moduleIds);
  const en = JSON.parse(readFileSync(join(variantRoot, 'js/modules/catalog.en.json'), 'utf8'));
  assert.equal(en[ID].name, en['unit-converter'].name);
  const { templates, style, files } = extended.moduleResources[ID];
  const chunk = extended.chunks.find(url => /^js\/chunks\/variant-example-/.test(url));
  assert.ok(chunk);
  assert.ok(files['i18n/ui.en.json'].includes(`/modules/${ID}/resources/`));
  for (const url of [templates, style, ...Object.values(files), chunk]) assert.ok(extended.precache.includes(url), url);
  assert.ok(!baseline.precache.some(url => url.includes(ID)));
  assert.ok(!Object.hasOwn(baseline.moduleResources, ID));
  for (const file of ['index.html', 'sw.js', 'js/modules/catalog.generated.js', 'js/modules/catalog.de.json',
    'js/core/help-registry.generated.js', 'js/core/agent/agent-registry.generated.js']) {
    assert.ok(!readFileSync(join(publicRoot, file), 'utf8').includes(ID), file);
  }
  const html = readFileSync(join(variantRoot, 'index.html'), 'utf8');
  assert.match(html, /src="js\/app\.min\.js\?v=/);
  assert.match(html, /js\/modules\/variant-example\/resources\/i18n\/ui\.en\.json/);
  assert.match(readFileSync(join(variantRoot, 'sw.js'), 'utf8'), /js\/modules\/variant-example\/resources\/i18n\/ui\.en\.json/);
  const map = JSON.parse(readFileSync(join(variantRoot, 'js/app.min.js.map'), 'utf8'));
  assert.ok(map.sources.includes('variant-test-entry.js'));

  const { metafile } = await bundleJs(variantRoot, { converted: [...CONVERTED_MODULES, ID], entry: ENTRY, write: false });
  assert.equal(metafile.outputs['js/app.min.js'].entryPoint, ENTRY);
  const { inputs } = staticClosure(metafile);
  assert.ok(inputs.has('js/app.js'));
  assert.ok(!inputs.has(`js/modules/${ID}/viewmodel/viewmodel.js`));
});

test('invalid, duplicate or absent additional IDs are rejected before bundling', async (t) => {
  const root = shadowApp(t);
  addModule(root);
  await assert.rejects(runBuild(root, { extraModuleIds: ['../outside'] }), /invalid module id: \.\.\/outside/);
  await assert.rejects(runBuild(root, { extraModuleIds: ['unit-converter'] }), /duplicate module id: unit-converter/);
  await assert.rejects(runBuild(root, { extraModuleIds: [ID, ID] }), /duplicate module id: variant-example/);
  await assert.rejects(runBuild(root, { extraModuleIds: ['absent-example'] }), /unknown module id: absent-example/);
});

test('entry must be a relative path to an actual file within the source tree', async (t) => {
  const root = shadowApp(t);
  const outside = mkdtempSync(join(tmpdir(), 'dmike-outside-entry-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(join(outside, 'entry.js'), 'export {};\n');
  symlinkSync(outside, join(root, 'outside'));
  for (const entry of [join(root, 'js/app.js'), 'js', 'js/absent-entry.js',
    `${relative(root, outside)}/entry.js`, 'outside/entry.js']) {
    await assert.rejects(runBuild(root, { entry }), /invalid build entry/);
  }
});

test('an additional module requires its English UI texts', async (t) => {
  const root = shadowApp(t);
  const moduleDir = addModule(root);
  unlinkSync(join(moduleDir, 'resources/i18n/ui.en.json'));
  await assert.rejects(runBuild(root, { extraModuleIds: [ID] }), /variant-example: .*ui\.en\.json/);
});

test('extension source files are checked for HTML sinks without additional modules', async (t) => {
  const root = shadowApp(t);
  const file = 'js/extension-shell.js';
  writeFileSync(join(root, file), 'document.body.innerHTML = "<p>unescaped</p>";\n');
  await assert.rejects(runBuild(root, { extensionSources: [file] }), /js\/extension-shell\.js:1: .*innerHTML/);
});
