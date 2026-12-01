/**
 * Gate of the table export (tools/build/table-export-gates.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { checkTableExportCoverage, loadModuleTemplates, PENDING_TABLE_EXPORT } from './table-export-gates.mjs';

const file = (id, html) => ({ path: `js/modules/${id}/resources/view.html`, html });

test('uncovered table is reported', () => {
  const html = '<section>\n  <table class="dmike-table foo__table"><tr><td>1</td></tr></table>\n</section>';
  assert.deepEqual(checkTableExportCoverage([file('demo', html)], []), [
    'table-export: js/modules/demo/resources/view.html:2: <table class="dmike-table"> outside x-table-export',
  ]);
});

test('table inside x-table-export passes', () => {
  const html = '<div x-table-export="resultExport"><div><table class="dmike-table"><tr><td>1</td></tr></table></div></div>';
  assert.deepEqual(checkTableExportCoverage([file('demo', html)], []), []);
});

test('table inside x-table-export with a loop argument passes', () => {
  const html = '<div x-table-export:b="blockExport"><table class="dmike-table"></table></div>';
  assert.deepEqual(checkTableExportCoverage([file('demo', html)], []), []);
});

test('table after a closed x-table-export block is still reported', () => {
  const html = '<div x-table-export="a"><table class="dmike-table"></table></div>\n<table class="dmike-table"></table>';
  assert.equal(checkTableExportCoverage([file('demo', html)], []).length, 1);
});

test('tables without dmike-table and commented-out tables are ignored', () => {
  const html = '<table class="plain"></table><!-- <table class="dmike-table"></table> --><table class="dmike-table-x"></table>';
  assert.deepEqual(checkTableExportCoverage([file('demo', html)], []), []);
});

test('pending module skipped', () => {
  const html = '<table class="dmike-table"></table>';
  assert.deepEqual(checkTableExportCoverage([file('demo', html)], ['demo']), []);
});

test('stale pending entry reported', () => {
  const html = '<div x-table-export="e"><table class="dmike-table"></table></div>';
  assert.deepEqual(checkTableExportCoverage([file('demo', html)], ['demo', 'gone']), [
    'table-export: demo: listed in PENDING_TABLE_EXPORT but has no uncovered table — remove it',
    'table-export: gone: listed in PENDING_TABLE_EXPORT but has no uncovered table — remove it',
  ]);
});

test('pending list is sorted and unique', () => {
  assert.deepEqual([...PENDING_TABLE_EXPORT], [...new Set(PENDING_TABLE_EXPORT)].sort());
});

test('real repo is green with the committed pending list', () => {
  const appDir = fileURLToPath(new URL('../..', import.meta.url));
  assert.deepEqual(checkTableExportCoverage(loadModuleTemplates(appDir), PENDING_TABLE_EXPORT), []);
});
