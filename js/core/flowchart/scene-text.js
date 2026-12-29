/**
 * D.Mike — Flowchart scene: text (scene-text.js)
 *
 * Measuring and wrapping for the image export. SVG has no line wrapping of its
 * own, so the layout breaks every text into lines first.
 */
import { FONT } from './scene.js';

/** Splits into what a reader sees as one character: emoji sequences and accents stay whole. */
const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** @typedef {(text: string, size: number, weight?: number) => number} Measure */

/**
 * Text width from a canvas (created once per export); without a canvas context
 * an estimate.
 * @returns {Measure}
 */
export function canvasMeasure() {
  const c = document.createElement('canvas').getContext('2d');
  return (text, size, weight) => {
    if (!c) return String(text).length * size * 0.6;
    c.font = `${weight || 400} ${size}px ${FONT}`;
    return c.measureText(String(text)).width;
  };
}

/**
 * The lines of a text for a given width: typed line breaks stay, lines break
 * between words and behind a hyphen or slash, a part wider than the line
 * breaks inside, but never within a visible character.
 * @param {unknown} text @param {number} maxW @param {number} size font size
 * @param {Measure} measure @param {number} [weight]
 * @returns {string[]} without any visible character `[]`
 */
export function wrapText(text, maxW, size, measure, weight = 400) {
  const source = String(text ?? '').trim();
  if (!source) return [];
  const fits = (/** @type {string} */ s) => measure(s, size, weight) <= maxW;
  /** @type {string[]} */
  const lines = [];
  for (const paragraph of source.split(/\r\n|\r|\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      word.split(/(?<=[-/–—])/).forEach((part, i) => {
        const joined = line && i === 0 ? `${line} ${part}` : line + part;
        if (fits(joined)) { line = joined; return; }
        if (line) lines.push(line);
        line = '';
        for (const { segment: char } of characters.segment(part)) {
          if (line && !fits(line + char)) { lines.push(line); line = ''; }
          line += char;
        }
      });
    }
    lines.push(line);
  }
  return lines;
}
