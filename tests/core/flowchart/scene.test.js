/**
 * Flowchart scene: shapes → SVG text, masking and colours.
 */
import { suite, test, assert, assertEqual } from '../../test-utils.js';
import { escXml, renderSceneToSVG } from '../../../js/core/flowchart/scene.js';

const svgOf = (/** @type {any[]} */ ...items) => renderSceneToSVG({ width: 10, height: 20, items });

suite('Flowchart scene — escXml', () => {
  test('masks markup and quotes', () => {
    assertEqual(escXml('a<b>&"c'), 'a&lt;b&gt;&amp;&quot;c');
  });

  test('drops characters XML 1.0 forbids, keeps tab and newline', () => {
    assertEqual(escXml('a\u0000\u000Bb\uFFFE'), 'ab');
    assertEqual(escXml('a\tb\nc'), 'a\tb\nc');
  });

  test('drops lone surrogates, keeps emoji', () => {
    assertEqual(escXml('a\uD83Db\uDE00c'), 'abc');
    assertEqual(escXml('a😀b'), 'a😀b');
  });

  test('null and undefined are empty', () => {
    assertEqual(escXml(null) + escXml(undefined), '');
  });
});

suite('Flowchart scene — SVG', () => {
  test('the root carries namespace, size and viewBox', () => {
    assertEqual(svgOf(), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20" viewBox="0 0 10 20"></svg>');
  });

  test('rgb colours become hex plus opacity, in comma and space notation', () => {
    for (const fill of ['rgba(0,102,204,0.10)', 'rgb(0 102 204 / 10%)']) {
      assert(svgOf({ kind: 'rect', x: 0, y: 0, w: 1, h: 1, fill }).includes('fill="#0066cc" fill-opacity="0.1"'), fill);
    }
  });

  test('a colour value cannot leave its attribute', () => {
    const svg = svgOf({ kind: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '"/><script>' });
    assert(!svg.includes('<script'), svg);
  });

  test('text is masked and aligned', () => {
    const svg = svgOf({ kind: 'text', x: 1, y: 2, text: '<b>', size: 11, fill: '#000', align: 'center' });
    assert(svg.includes('text-anchor="middle"') && svg.includes('>&lt;b&gt;</text>'), svg);
  });

  test('a circle is drawn', () => {
    assert(svgOf({ kind: 'circle', cx: 1, cy: 2, r: 3, fill: '#abcdef' }).includes('<circle cx="1" cy="2" r="3" fill="#abcdef"/>'), 'circle');
  });
});
