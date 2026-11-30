/**
 * Gates of the core tasks (tools/build/core-task-gates.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkCoreTaskTexts } from './core-task-gates.mjs';
import { CORE_TASK_NAMES } from '../../js/core/core-task-names.js';

const label = (text) => ({ common: { coreTasks: { tableToWorksheet: { label: text } } } });

test('checkCoreTaskTexts returns [] for complete texts', () => {
  assert.deepEqual(checkCoreTaskTexts(['tableToWorksheet'], label('Tabelle'), label('Table')), []);
});

test('checkCoreTaskTexts reports a missing en label', () => {
  assert.deepEqual(checkCoreTaskTexts(['tableToWorksheet'], label('Tabelle'), { common: {} }), [
    'core-task: tableToWorksheet: missing common.coreTasks.tableToWorksheet.label (en)',
  ]);
});

test('the real core tasks have de and en labels', () => {
  const read = (lang) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../i18n/${lang}.json`, import.meta.url)), 'utf8'));
  assert.deepEqual(checkCoreTaskTexts(CORE_TASK_NAMES, read('de'), read('en')), []);
});
