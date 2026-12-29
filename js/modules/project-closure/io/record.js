/**
 * D.Mike — Project closure: the hand-over record to print and sign.
 *
 * A complete HTML document as text. Its colours are fixed, so it prints the
 * same in the light and the dark theme. Every text of the user is escaped.
 */
import { escAttr as e } from '../../../core/html-utils.js';
import { isWritten, obstacleOf } from '../domain/checklist.js';
import { pointText } from './export.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {import('./export.js').Translate} Translate
 */

const CSS = `
body { font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1f2328; background: #fff; margin: 0; }
main { max-width: 800px; margin: 0 auto; padding: 32px 24px; }
h1 { font-size: 22px; margin: 0 0 16px; }
h2 { font-size: 16px; margin: 28px 0 8px; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #d0d7de; padding: 4px 8px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
th { background: #f6f8fa; font-weight: 600; }
table.names th { width: 30%; }
tr { break-inside: avoid; }
.sign { display: flex; gap: 32px; margin-top: 56px; break-inside: avoid; }
.sign div { flex: 1; border-top: 1px solid #1f2328; padding-top: 4px; }
@media print { main { max-width: none; padding: 0; } th { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
`;

/** @param {ReadonlyArray<string>} head @param {ReadonlyArray<ReadonlyArray<string>>} rows @returns {string} */
const table = (head, rows) => `<table><thead><tr>${head.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${
  rows.map((r) => `<tr>${r.map((c) => `<td>${e(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

/**
 * What the acceptance says: who and when, and what has changed since.
 * @param {Model} m @param {Translate} t @param {(iso: string) => string} day @returns {string[]}
 */
export function acceptanceLines(m, t, day) {
  if (m.acceptance === null) return [t('notAccepted')];
  const obstacle = obstacleOf(m);
  return [
    t('acceptedBy', { owner: m.acceptance.processOwner, date: day(m.acceptance.date) }),
    ...(obstacle ? [t('outdated', { reason: t(obstacle.key, { n: obstacle.n }) })] : []),
  ];
}

/**
 * The record as a complete HTML document.
 * @param {Model} m @param {{ t: Translate, lang: string, day: (iso: string) => string }} opts `day` writes a date in the app language
 * @returns {string}
 */
export function toRecord(m, { t, lang, day }) {
  const names = [[t('subject'), m.subject], [t('handedOverBy'), m.handedOverBy], [t('processOwner'), m.processOwner]];
  const topics = m.topics.filter(isWritten);
  return `<!DOCTYPE html>
<html lang="${e(lang)}"><head><meta charset="utf-8"><title>${e(t('recordTitle'))}</title><style>${CSS}</style></head><body><main>
<h1>${e(t('recordTitle'))}</h1>
<table class="names"><tbody>${names.map(([k, v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`).join('')}</tbody></table>
<h2>${e(t('checklist'))}</h2>
${table([t('point'), t('status'), t('note')], m.points.map((p) => [pointText(p, t), t(`status_${p.status}`), p.note]))}
${topics.length === 0 ? '' : `<h2>${e(t('topics'))}</h2>
${table([t('topic'), t('person'), t('due')], topics.map((x) => [x.text, x.person, x.due === '' ? '' : day(x.due)]))}`}
<h2>${e(t('acceptance'))}</h2>
${acceptanceLines(m, t, day).map((line) => `<p>${e(line)}</p>`).join('\n')}
<div class="sign"><div>${e(t('signDate'))}</div><div>${e(t('signOwner'))}</div></div>
</main></body></html>
`;
}
