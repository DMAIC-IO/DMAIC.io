/** Tests for js/core/import-file.js. DOM-free. */
import { suite, test, assertEqual, assertRejects, assertTrue } from '../test-utils.js';
import { prepareProjectImport, readImportFile, importErrorText, ImportError } from '../../js/core/import-file.js';
import { createImportBudget } from '../../js/core/import-limits.js';
import { migrateToLatest } from '../../js/core/migrations.js';
import { VERSION } from '../../js/core/version.js';

/** Code of the rejection, or 'accepted'. */
function verdict(value) {
  try {
    readImportFile(typeof value === 'string' ? value : JSON.stringify(value));
    return 'accepted';
  } catch (err) { return err instanceof ImportError ? err.code : `unexpected ${err}`; }
}

const project = (more = {}) => ({
  appVersion: VERSION, projectMeta: { name: 'P' }, phases: { define: [{ instanceId: 'i1', moduleId: 'sipoc' }] }, ...more,
});

suite('readImportFile', () => {
  test('rejects what is no JSON', () => {
    assertEqual(verdict('{ no json'), 'notJson');
  });

  test('rejects JSON that is no project export', () => {
    for (const value of [null, 42, [], {}, { name: 'package', version: '1.0.0' },
      project({ phases: undefined }), project({ phases: [] }), project({ phases: { define: {} } }),
      project({ phases: { define: [null] } }), project({ phases: { define: [{ instanceId: 'i1' }] } }),
      project({ moduleStates: 'x' }), project({ projectMeta: 'x' }), project({ settings: 'x' }), project({ appVersion: 7 }),
      { appVersion: VERSION, projects: [project(), null] }, { appVersion: VERSION, projects: [project({ phases: 'x' })] }]) {
      assertEqual(verdict(value), 'notExport', JSON.stringify(value));
    }
  });

  test('rejects a file of a newer major version, naming both versions', () => {
    const newer = `${Number(VERSION.split('.')[0]) + 1}.0.0`;
    let error;
    try { readImportFile(JSON.stringify(project({ appVersion: newer }))); } catch (err) { error = err; }
    assertEqual(error.code, 'newerVersion');
    assertEqual(error.params.file, newer);
  });

  test('accepts exports with missing optional parts', () => {
    assertEqual(verdict(project()), 'accepted');
    assertEqual(verdict({ phases: {} }), 'accepted');
    assertEqual(verdict({ appVersion: VERSION, projects: [{}] }), 'accepted');
  });

  test('accepts settings without a chosen theme (null or absent)', () => {
    assertEqual(verdict(project({ settings: { language: 'de', theme: null } })), 'accepted');
    assertEqual(verdict(project({ settings: { language: 'de' } })), 'accepted');
    const { data } = readImportFile(JSON.stringify({ appVersion: VERSION, settings: { theme: null }, projects: [project()] }));
    assertEqual(data.settings.theme, null, 'kept as null, not replaced by a theme');
  });

  test('accepts every export format ever shipped', async () => {
    const files = ['v0.2.0_single_project', 'v0.2.0_all_projects', 'v0.3.0_single_project', 'v0.3.0_all_projects',
      'v0.5.0_8d_project', 'v0.9.0_single_project', 'v1.0.0_single_project', 'v1.5.0_single_project',
      'v1.9.6_models_project', 'v2.0.0_single_project', 'v2.2.1_single_project'];
    for (const file of files) {
      const res = await fetch(new URL(`../fixtures/exports/${file}.json`, import.meta.url));
      const text = await res.text();
      assertEqual(verdict(text), 'accepted', file);
      const { data } = readImportFile(text);
      const projects = data.projects ?? [data];
      assertTrue(projects.every((p) => p.projectMeta.cycle), `${file} went through the migration chain`);
    }
  });
});

suite('prepareProjectImport', () => {
  test('reads and migrates a project file exactly once', async () => {
    const json = JSON.stringify(project());
    let reads = 0;
    let migrations = 0;
    const file = { size: json.length, text: async () => { reads++; return json; } };
    const prepared = await prepareProjectImport(file, { budget: createImportBudget({ fileBytes: json.length }),
      dependencies: { migrate(raw, target) { migrations++; return migrateToLatest(raw, target); } } });
    assertEqual(prepared.data.projectMeta.name, 'P');
    assertEqual(reads, 1);
    assertEqual(migrations, 1);
    assertTrue(prepared.requiredBytes >= json.length);
  });

  test('checks the file size before reading and the project shape before migrating', async () => {
    const json = JSON.stringify({ projects: [project(), project()] });
    let reads = 0;
    let migrations = 0;
    const file = { size: json.length, text: async () => { reads++; return json; } };
    const prepare = (limits) => prepareProjectImport(file, { budget: createImportBudget(limits),
      dependencies: { migrate(raw, target) { migrations++; return migrateToLatest(raw, target); } } });
    await assertRejects(() => prepare({ fileBytes: json.length - 1 }), /limitExceeded/);
    assertEqual(reads, 0);
    for (const limits of [{ projects: 1 }, { moduleStates: 1 }, { fieldChars: 4 }, { depth: 3 }]) {
      await assertRejects(() => prepare(limits), /limitExceeded/);
    }
    assertEqual(reads, 4);
    assertEqual(migrations, 0);
  });

  test('counts stored states and phase slots as a union before and after migration', async () => {
    const prepare = (raw, moduleStates, migrate = migrateToLatest) => {
      const json = JSON.stringify(raw);
      return prepareProjectImport({ size: json.length, text: async () => json },
        { budget: createImportBudget({ moduleStates }), dependencies: { migrate } });
    };
    const overlap = project({ moduleStates: { i1: { n: 1 } } });
    const disjoint = project({ moduleStates: { orphan: { n: 1 } } });
    assertEqual((await prepare(overlap, 1)).data.moduleStates.i1.n, 1);
    assertEqual((await prepare(disjoint, 2)).data.moduleStates.orphan.n, 1);
    await assertRejects(() => prepare(disjoint, 1), /limitExceeded/);
    await assertRejects(() => prepare(overlap, 1, (data, target) => {
      const migrated = migrateToLatest(data, target);
      migrated.moduleStates.orphan = { n: 1 };
      return migrated;
    }), /limitExceeded/);
  });

  test('reserves potential orphan slots in a shipped legacy export before adoption', async () => {
    const res = await fetch(new URL('../fixtures/exports/v1.9.6_models_project.json', import.meta.url));
    const json = await res.text();
    const prepare = (moduleStates) => prepareProjectImport({ size: json.length, text: async () => json },
      { budget: createImportBudget({ moduleStates }), dependencies: { migrate: migrateToLatest } });
    await assertRejects(() => prepare(7), /limitExceeded/);
    const prepared = await prepare(8);
    assertEqual(prepared.fileVersion, '1.9.6');
    assertEqual(prepared.profile.moduleStates, 8);
  });
});

suite('importErrorText', () => {
  const i18n = { t: (key, params) => `${key} ${JSON.stringify(params ?? {})}` };

  test('translates the reason', () => {
    const err = new ImportError('newerVersion', { params: { file: '9.0.0' } });
    assertEqual(importErrorText(err, i18n), 'app.importError.newerVersion {"file":"9.0.0"}');
  });

  test('never shows the message of an unexpected error', () => {
    assertEqual(importErrorText(new TypeError('x is undefined'), i18n), 'app.importError.notExport {}');
  });
});
