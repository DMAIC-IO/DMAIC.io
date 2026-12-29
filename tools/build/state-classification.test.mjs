/**
 * Every field of a module's UI state says whether it survives a tab or phase
 * switch: `defineState(fields, { keep, drop })`. A new field without that
 * decision would be lost silently on the next switch.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MODULES = new URL('../../js/modules/', import.meta.url);
const states = readdirSync(fileURLToPath(MODULES))
  .map((id) => ({ id, url: new URL(`${id}/viewmodel/state.js`, MODULES) }))
  .filter(({ url }) => existsSync(fileURLToPath(url)));

test('every UI state field is classified as keep or drop', async () => {
  assert.ok(states.length > 40, `UI states found: ${states.length}`);
  const open = [];
  for (const { id, url } of states) {
    for (const [name, def] of Object.entries(await import(url.href))) {
      if (!def?.schema?.fields || typeof def.create !== 'function') continue;
      if (!Array.isArray(def.unclassified)) open.push(`${id}.${name}: no classification`);
      else open.push(...def.unclassified.map((field) => `${id}.${field}`));
    }
  }
  assert.deepEqual(open, []);
});
