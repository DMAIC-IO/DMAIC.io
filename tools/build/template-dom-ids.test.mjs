/**
 * Module templates carry no fixed DOM ids: the instances of a phase stay in the
 * document together, so a fixed `id` (or the `name` of a radio group) exists
 * twice and labels, suggestions and radios reach into the other instance.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULES = fileURLToPath(new URL('../../js/modules/', import.meta.url));
const TAG = /<[a-z][^\s>]*(?:\s+[^\s=>]+(?:="[^"]*")?)*\s*\/?>/g;

/** @param {string} tag @returns {boolean} the tag names an id or a radio group with a fixed value */
const isFixed = (tag) => /\s(?:id|for|list)="/.test(tag) || (/\stype="radio"/.test(tag) && /\sname="/.test(tag));

test('no module template has a fixed DOM id or radio group', () => {
  const files = readdirSync(MODULES, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.html'));
  assert.ok(files.length > 50, `templates found: ${files.length}`);
  const hits = files.flatMap((f) => (readFileSync(join(MODULES, f), 'utf8').match(TAG) ?? [])
    .filter(isFixed).map((tag) => `${f}: ${tag}`));
  assert.deepEqual(hits, []);
});
