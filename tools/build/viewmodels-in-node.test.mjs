/**
 * Every module loads in node, so its viewmodel definition pulls in neither Alpine nor the DOM.
 * `@alpinejs/csp` throws on import here (no `MutationObserver`); mounting reads Alpine from
 * `js/core/alpine-instance.js` instead.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MODULES = new URL('../../js/modules/', import.meta.url);
const ids = readdirSync(fileURLToPath(MODULES), { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(fileURLToPath(new URL(`${d.name}/module.js`, MODULES)))).map((d) => d.name);

test('Alpine itself does not load in node — otherwise the check below proves nothing', async () => {
  await assert.rejects(import('@alpinejs/csp'));
});

test('every module definition loads in node, with a schema model', async () => {
  assert.ok(ids.length > 80, `only ${ids.length} modules found`);
  const failed = [];
  for (const id of ids) {
    try {
      const { default: descriptor } = await import(new URL(`${id}/module.js`, MODULES).href);
      const { default: mod } = await descriptor.load();
      if (!mod?.Model?.schema || typeof mod.loadDetached !== 'function' || typeof mod.readDetached !== 'function') failed.push(`${id}: no schema model`);
    } catch (err) {
      failed.push(`${id}: ${err.message}`);
    }
  }
  assert.deepEqual(failed, []);
});
