/**
 * Algorithm Lab — self-test: the record as a complete HTML document.
 *
 * Self-contained and with fixed colours, so it prints the same in the light and
 * the dark theme. Every text is escaped.
 */
import { escAttr as e } from '../../core/html-utils.js';
import { sectionsOf } from './record-sections.js';

/** @typedef {import('./record-sections.js').Block} Block */

const CSS = `
@page { size: A4 landscape; margin: 14mm; }
body { font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1f2328; background: #fff; margin: 0; }
main { max-width: 1120px; margin: 0 auto; padding: 32px 24px; }
h1 { font-size: 22px; margin: 0 0 16px; }
h2 { font-size: 16px; margin: 28px 0 8px; break-after: avoid; }
p { max-width: 90ch; margin: 0 0 8px; }
table { border-collapse: collapse; width: 100%; margin: 0 0 12px; }
table.facts, table.narrow { width: auto; min-width: 50%; }
th, td { border: 1px solid #d0d7de; padding: 4px 8px; text-align: left; vertical-align: top; overflow-wrap: break-word; }
th { background: #f6f8fa; font-weight: 600; overflow-wrap: normal; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
td.num { white-space: nowrap; }
ul { columns: 2; margin: 0 0 12px; padding-left: 20px; }
tr, li { break-inside: avoid; }
@media print { main { max-width: none; padding: 0; } th { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
`;

/** @param {Block} block @returns {string} */
function blockHtml(block) {
  if ('text' in block) return `<p>${e(block.text)}</p>`;
  if ('list' in block) return `<ul>${block.list.map((x) => `<li>${e(x)}</li>`).join('')}</ul>`;
  if ('facts' in block) {
    return `<table class="facts"><tbody>${block.facts.map(([k, v]) => `<tr><th scope="row">${e(k)}</th><td>${e(v)}</td></tr>`).join('')}</tbody></table>`;
  }
  const num = (/** @type {number} */ i) => (block.numeric?.includes(i) ? ' class="num"' : '');
  const narrow = block.head.length - (block.numeric?.length ?? 0) === 1 ? ' class="narrow"' : '';
  return `<table${narrow}><thead><tr>${block.head.map((x, i) => `<th scope="col"${num(i)}>${e(x)}</th>`).join('')}</tr></thead><tbody>${
    block.rows.map((r) => `<tr>${r.map((x, i) => `<td${num(i)}>${e(x)}</td>`).join('')}</tr>`).join('\n')}</tbody></table>`;
}

/**
 * The record as a file.
 * @param {import('./record-sections.js').Context} context
 * @returns {string}
 */
export function recordHtml(context) {
  const title = context.t('record.title');
  return `<!DOCTYPE html>
<html lang="${e(context.lang)}"><head><meta charset="utf-8"><title>${e(title)}</title><style>${CSS}</style></head><body><main>
<h1>${e(title)}</h1>
${sectionsOf(context).map((s) => `<section>${s.title ? `<h2>${e(s.title)}</h2>\n` : ''}${s.blocks.map(blockHtml).join('\n')}</section>`).join('\n')}
</main></body></html>
`;
}
