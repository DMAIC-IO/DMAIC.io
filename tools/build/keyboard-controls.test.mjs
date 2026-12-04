import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { scanTemplate, scanTemplates } from './keyboard-controls.mjs';
import { KEYBOARD_EXEMPTIONS } from './keyboard-exemptions.mjs';

const kinds = (html) => scanTemplate(html).map((h) => `${h.kind} ${h.element}`);

test('a clickable div is a finding, for every kind of handler', () => {
  assert.deepEqual(kinds('<div class="a b" @click="x()">t</div>'), ['keyboard div.a']);
  assert.deepEqual(kinds('<tr @dblclick.stop="x()"></tr>'), ['keyboard tr']);
  assert.deepEqual(kinds('<li x-command="select">t</li><li x-dialog="form">t</li>'), ['keyboard li', 'keyboard li']);
  assert.deepEqual(kinds('<a @click="x()">t</a>'), ['keyboard a']);
});

test('native controls, closing from outside and a bare .stop are fine', () => {
  assert.deepEqual(kinds('<button @click="x()">t</button><a href="#" @click="x()">t</a>'), []);
  assert.deepEqual(kinds('<div @click.outside="close()"></div><div @click.stop></div>'), []);
});

test('an element with a tab stop and a key handler is fine, with only one of them it is not', () => {
  assert.deepEqual(kinds('<td tabindex="0" @keydown.enter="y()" @click="x()">t</td>'), []);
  assert.deepEqual(kinds('<td tabindex="0" @click="x()">t</td>'), ['keyboard td']);
  assert.deepEqual(kinds('<td tabindex="-1" @keydown.enter="y()" @click="x()">t</td>'), ['keyboard td']);
});

test('a roving item needs its x-roving container', () => {
  assert.deepEqual(kinds('<ul x-roving><li data-roving-item @click="x()">t</li></ul>'), []);
  assert.deepEqual(kinds('<ul><li data-roving-item @click="x()">t</li></ul>'), ['keyboard li']);
});

test('a click surface is fine when the click of a control inside reaches it first', () => {
  const row = '<tr @click="x()"><td><span role="button" data-roving-item>t</span></td></tr>';
  assert.deepEqual(kinds(`<table x-roving>${row}</table>`), []);
  assert.deepEqual(kinds(`<table x-roving @click="y()">${row}</table>`), ['keyboard table']);
  assert.deepEqual(kinds('<div @click="x()"><button>grip</button></div>'), ['keyboard div']);
});

test('a control without a name is a finding', () => {
  assert.deepEqual(kinds('<button class="b"><span data-icon="x" aria-hidden="true"></span></button>'), ['name button.b']);
  assert.deepEqual(kinds('<button :aria-label="l"></button><button :title="l"></button><button><i x-text="l"></i></button>'), []);
  assert.deepEqual(kinds('<button><img :alt="l"></button>'), []);
});

test('every control of the app can be operated by keyboard and has a name', () => {
  const hits = scanTemplates(fileURLToPath(new URL('../../js/', import.meta.url)));
  const covers = (e, h) => h.kind === 'keyboard' && e.file === h.file && e.element === h.element;
  const open = hits.filter((h) => !KEYBOARD_EXEMPTIONS.some((e) => covers(e, h)));
  assert.deepEqual(open.map((h) => `${h.kind}: js/${h.file}:${h.line} ${h.element}`), [],
    'use a <button>, x-roving or tabindex with a key handler; name every control');
  assert.deepEqual(KEYBOARD_EXEMPTIONS.filter((e) => !e.reason || !hits.some((h) => covers(e, h))), [],
    'exemptions without a reason or without a finding');
});
