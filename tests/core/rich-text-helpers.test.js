/**
 * D.Mike — core/rich-text.js: the string helpers (legacy HTML → Markdown,
 * plainLength). DOM-free half of core/rich-text.test.js (the fragment round
 * trip needs a document and stays in the browser bridge).
 */
import { suite, test, assertEqual } from '../test-utils.js';
import {
  htmlToMarkdown,
  isLegacyHtml,
  normalizeProblemStatement,
  plainLength,
} from '../../js/core/rich-text.js';

suite('rich-text: pure helpers', () => {
  test('isLegacyHtml detects tags, ignores plain text', () => {
    assertEqual(isLegacyHtml('<b>x</b>'), true, 'tag');
    assertEqual(isLegacyHtml('plain * text'), false, 'plain');
    assertEqual(isLegacyHtml(''), false, 'empty');
  });

  test('htmlToMarkdown converts bold/italic/breaks/divs', () => {
    assertEqual(htmlToMarkdown('<b>bold</b> and <i>it</i>'), '**bold** and *it*', 'b+i');
    assertEqual(htmlToMarkdown('<strong>a</strong><em>b</em>'), '**a***b*', 'strong+em');
    assertEqual(htmlToMarkdown('line1<br>line2'), 'line1\nline2', 'br');
    assertEqual(htmlToMarkdown('<div>a</div><div>b</div>'), 'a\nb', 'divs');
  });

  test('htmlToMarkdown decodes entities (amp last)', () => {
    assertEqual(
      htmlToMarkdown('a &amp; b &lt; c &gt; d &nbsp;e'),
      'a & b < c > d  e',
      'entities',
    );
  });

  test('htmlToMarkdown strips unknown tags but keeps text', () => {
    assertEqual(htmlToMarkdown('<span style="x"><b>k</b></span>'), '**k**', 'span stripped');
  });

  test('normalizeProblemStatement converts legacy, passes markdown, handles null', () => {
    assertEqual(normalizeProblemStatement('<b>x</b>'), '**x**', 'legacy html');
    assertEqual(normalizeProblemStatement('**x**'), '**x**', 'markdown passthrough');
    assertEqual(normalizeProblemStatement(null), '', 'null');
  });
});

suite('plainLength', () => {
  test('Markierungen und Maskierung zählen nicht, Zeilenumbruch einmal', () => {
    assertEqual(plainLength('**ab** *c*\\*'), 4 + 1, 'ab, Leerzeichen, c, maskierter Stern');
    assertEqual(plainLength('a\nb'), 3);
    assertEqual(plainLength(''), 0);
    assertEqual(plainLength('**a *b* c**'), 5);
  });
  test('ein nicht geschlossener Stern zählt als Zeichen, wie er dargestellt wird', () => {
    assertEqual(plainLength('a*b'), 3);
    assertEqual(plainLength('\\\\x'), 2);
  });
});
