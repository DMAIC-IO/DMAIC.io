/**
 * D.Mike — Flowchart scene: step card (scene-card.js)
 *
 * The step card of the flowchart modules as a block for `gridScene`: number,
 * optional badge, title, description and substeps. All texts wrap, none is
 * cut off. Look and colours follow flowchart.css. Pure.
 */
import { wrapText } from './scene-text.js';
import { COL_W } from './scene-grid.js';

/**
 * @typedef {import('./scene.js').SceneItem} SceneItem
 * @typedef {import('./scene-grid.js').Block} Block
 * @typedef {import('./scene-text.js').Measure} Measure
 * @typedef {Record<keyof typeof CARD_VARS, string>} CardColors
 * @typedef {{ title: string, description: string, substeps: ReadonlyArray<{ title: string }> }} CardStep
 * @typedef {{ t: (key: string, params?: object) => string, colors: Partial<Record<string, string>>, measure: Measure }} SceneOptions
 *   what every module scene needs: translator, resolved colours, text widths
 */

/** CSS variables of card and canvas (key → variable), for `cssVars`. */
export const CARD_VARS = Object.freeze({
  bgPrimary: '--color-bg-primary',
  bgSecondary: '--color-bg-secondary',
  bgTertiary: '--color-bg-tertiary',
  border: '--color-border-secondary',
  textPrimary: '--color-text-primary',
  textSecondary: '--color-text-secondary',
  textTertiary: '--color-text-tertiary',
  accent: '--color-flowchart-step-accent',
  accentBg: '--color-flowchart-step-accent-bg',
  connector: '--color-flowchart-connector',
});

/** Light theme, used when a variable is empty. */
const CARD_FALLBACK = Object.freeze({
  bgPrimary: '#ffffff',
  bgSecondary: '#f8f9fa',
  bgTertiary: '#e9ecef',
  border: '#dee2e6',
  textPrimary: '#212529',
  textSecondary: '#6c757d',
  textTertiary: '#adb5bd',
  accent: '#0066cc',
  accentBg: 'rgba(0,102,204,0.10)',
  connector: '#adb5bd',
});

const PAD_X = 10;
const PAD_Y = 8;
const BADGE_H = 20;
const TITLE = { size: 13, line: 18, weight: 600 };
const BODY = { size: 11, line: 15, weight: 400 };
const DESC_PAD = 6;
const BAR_H = 24;
const SUB_PAD = 5;
const SUB_GAP = 2;
/** Middle of the header line, where the connector points. */
export const HEADER_MID = PAD_Y + BADGE_H / 2;

/**
 * Colours with the light theme for every missing one.
 * @template {Record<string, string>} F
 * @param {Partial<Record<string, string>>} colors @param {F} fallback
 * @returns {{ [K in keyof F]: string }}
 */
export function withFallback(colors, fallback) {
  return /** @type {{ [K in keyof F]: string }} */ (Object.fromEntries(
    Object.entries(fallback).map(([key, value]) => [key, colors[key] || value])));
}

/** Card colours, missing ones from the light theme. @param {Partial<Record<string, string>>} colors @returns {CardColors} */
export const cardColors = (colors) => withFallback(colors, CARD_FALLBACK);

/** Two-digit step number. @param {number} i index from 0 @returns {string} */
export const stepNumber = (i) => String(i + 1).padStart(2, '0');

/**
 * Wrapped lines as text shapes.
 * @param {string[]} lines @param {number} x @param {number} top
 * @param {{ size: number, line: number, weight: number }} font @param {string} fill @param {'left'|'center'|'right'} [align]
 * @returns {SceneItem[]}
 */
export function textLines(lines, x, top, font, fill, align = 'left') {
  return lines.map((text, i) => ({
    kind: 'text', x, y: top + (i + 0.5) * font.line, text, size: font.size, weight: font.weight, fill, align,
  }));
}

/**
 * Width of a badge with this text.
 * @param {string} text @param {number} size @param {Measure} measure @returns {number}
 */
export const badgeWidth = (text, size, measure) => measure(text, size, 600) + 10;

/**
 * A badge: text on a rounded ground.
 * @param {{ x: number, y: number, h: number, text: string, size: number, color: string, bg: string }} badge
 * @param {Measure} measure @returns {SceneItem[]}
 */
export function badgeItems({ x, y, h, text, size, color, bg }, measure) {
  const w = badgeWidth(text, size, measure);
  return [
    { kind: 'rect', x, y, w, h, r: 4, fill: bg },
    { kind: 'text', x: x + w / 2, y: y + h / 2, text, size, weight: 600, fill: color, align: 'center' },
  ];
}

/** A part of the card below its header. @typedef {{ h: number, draw: (x: number, y: number) => SceneItem[] }} Part */

/** @param {string} text @param {CardColors} c @param {Measure} measure @returns {Part|null} */
function descriptionPart(text, c, measure) {
  const lines = wrapText(text, COL_W - 24, BODY.size, measure);
  if (!lines.length) return null;
  return {
    h: lines.length * BODY.line + 2 * DESC_PAD,
    draw: (x, y) => textLines(lines, x + 12, y + DESC_PAD, BODY, c.textSecondary),
  };
}

/**
 * Bar and list of the substeps.
 * @param {CardStep['substeps']} substeps @param {number} number step number without leading zero
 * @param {string} label @param {CardColors} c @param {Measure} measure @returns {Part|null}
 */
function substepsPart(substeps, number, label, c, measure) {
  if (!substeps.length) return null;
  const numbers = substeps.map((_, k) => `${number}.${k + 1}`);
  const textX = 14 + Math.max(...numbers.map((s) => measure(s, BODY.size))) + 8;
  const rows = substeps.map((sub) => {
    const lines = wrapText(sub.title, COL_W - 14 - textX, BODY.size, measure);
    return { lines, h: Math.max(lines.length, 1) * BODY.line + 2 * SUB_PAD };
  });
  return {
    h: BAR_H + rows.reduce((sum, r) => sum + r.h + SUB_GAP, 0) + 6,
    draw: (x, y) => {
      const mid = y + BAR_H / 2;
      /** @type {SceneItem[]} */
      const items = [
        { kind: 'polygon', points: [[x + 10, mid - 2], [x + 17, mid - 2], [x + 13.5, mid + 2.5]], fill: c.accent, role: 'chevron' },
        { kind: 'text', x: x + 21, y: mid, text: `${label} (${substeps.length})`, size: 10, weight: 600, fill: c.accent },
      ];
      let top = y + BAR_H;
      rows.forEach((row, k) => {
        items.push({ kind: 'rect', x: x + 8, y: top, w: COL_W - 16, h: row.h, r: 4, fill: c.bgTertiary });
        items.push(...textLines([numbers[k]], x + 14, top + SUB_PAD, BODY, c.accent));
        items.push(...textLines(row.lines, x + textX, top + SUB_PAD, BODY, c.textPrimary));
        top += row.h + SUB_GAP;
      });
      return items;
    },
  };
}

/**
 * A step as a card.
 * @param {CardStep} step
 * @param {object} opts
 * @param {string} opts.number two-digit step number
 * @param {CardColors} opts.colors @param {Measure} opts.measure
 * @param {string} opts.substepsLabel translated heading of the substeps
 * @param {string} [opts.stripe] colour of the stripe at the left edge
 * @param {{ text: string, color: string, bg: string }} [opts.badge] badge behind the number
 * @returns {Block}
 */
export function cardBlock(step, { number, colors: c, measure, substepsLabel, stripe, badge }) {
  const badgeX = PAD_X + badgeWidth(number, 11, measure) + 6;
  const titleX = badge ? badgeX + badgeWidth(badge.text, 10, measure) + 6 : badgeX;
  const title = wrapText(step.title, COL_W - PAD_X - titleX, TITLE.size, measure, TITLE.weight);
  const headerH = Math.max(BADGE_H, title.length * TITLE.line + 2) + 2 * PAD_Y;
  const parts = [
    descriptionPart(step.description, c, measure),
    substepsPart(step.substeps, Number(number), substepsLabel, c, measure),
  ].filter((part) => part !== null);

  return {
    w: COL_W,
    h: headerH + parts.reduce((sum, part) => sum + part.h, 0),
    draw: (x, y, h) => {
      /** @type {SceneItem[]} */
      const items = [{ kind: 'rect', x, y, w: COL_W, h, r: 8, fill: c.bgSecondary, stroke: c.border, role: 'card' }];
      if (stripe) items.push({ kind: 'line', x1: x + 1.5, y1: y + 6, x2: x + 1.5, y2: y + h - 6, stroke: stripe, width: 3, role: 'stripe' });
      items.push(...badgeItems({ x: x + PAD_X, y: y + PAD_Y, h: BADGE_H, text: number, size: 11, color: c.accent, bg: c.accentBg }, measure));
      if (badge) items.push(...badgeItems({ x: x + badgeX, y: y + PAD_Y, h: BADGE_H, size: 10, ...badge }, measure));
      items.push(...textLines(title, x + titleX, y + PAD_Y + 1, TITLE, c.textPrimary));
      let top = y + headerH;
      for (const part of parts) {
        items.push({ kind: 'line', x1: x, y1: top, x2: x + COL_W, y2: top, stroke: c.border }, ...part.draw(x, top));
        top += part.h;
      }
      return items;
    },
  };
}

/**
 * The arrow between two steps.
 * @param {number} x middle @param {number} y middle
 * @param {{ connector: string }} colors @param {boolean} [back] the flow runs to the left
 * @returns {SceneItem[]}
 */
export function connector(x, y, colors, back = false) {
  return [{ kind: 'text', role: 'connector', x, y, text: back ? '«' : '»', size: 18, fill: colors.connector, align: 'center' }];
}
