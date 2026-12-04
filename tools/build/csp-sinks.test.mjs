/**
 * Gate: no DOM from HTML strings in `js/` (ADR architecture/no-html-string-sinks).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSinks, sinkFiles } from '../check-csp-sinks.mjs';

test('csp sinks: the app sources write no HTML string into the DOM', () => {
  const files = sinkFiles();
  for (const part of ['js/app.js', 'js/core/', 'js/modules/', 'js/pages/', 'js/ui/']) {
    assert.ok(files.some((f) => f.startsWith(part)), `${part} is not checked`);
  }
  assert.deepEqual(findSinks(files), []);
});

test('csp sinks: every way to write is found, reading and comparing is allowed', () => {
  const hits = (line) => findSinks(['a.js'], () => line).length;
  for (const line of ['el.innerHTML = x;', 'el.innerHTML += x;', 'el.outerHTML = x;',
    "el.insertAdjacentHTML('beforeend', x);", 'el.setHTML(x);']) assert.equal(hits(line), 1, line);
  for (const line of ['const x = el.innerHTML;', 'if (el.innerHTML === x) y();', 'el.textContent = x;']) assert.equal(hits(line), 0, line);
});
