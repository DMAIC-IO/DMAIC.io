/**
 * D.Mike — Flowchart scene (scene.js)
 *
 * Image export of the flowchart modules: a module describes its picture as a
 * flat list of shapes in paint order, `renderSceneToSVG` writes them as a
 * standalone SVG document. Pure; the file, PNG and message come from
 * `core/exporter.js`. Every text and attribute value passes `escXml`.
 */

/** Font family of all texts in the picture (also for measuring). */
export const FONT = 'DM Sans, system-ui, sans-serif';

/**
 * Shapes: `rect {x,y,w,h,r?,fill?,stroke?,dash?}`,
 * `line {x1,y1,x2,y2,stroke,width?,dash?}`, `polygon {points:[[x,y],…],fill,stroke?,width?}`,
 * `circle {cx,cy,r,fill}`, `text {x,y,text,size,weight?,fill,align?}` (y is the
 * vertical middle of the text). `role` names a shape for tests; it is not drawn.
 * @typedef {{ kind: string, role?: string, [key: string]: any }} SceneItem
 * @typedef {{ width: number, height: number, items: SceneItem[] }} Scene
 */

/** Characters XML 1.0 forbids: control characters, lone surrogates, U+FFFE and U+FFFF. */
// eslint-disable-next-line no-control-regex -- exactly these characters make an SVG unreadable
const FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * A value as XML text or attribute value: forbidden characters removed, markup masked.
 * @param {unknown} s @returns {string}
 */
export function escXml(s) {
  return String(s ?? '').replace(FORBIDDEN, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Colour attribute; rgb()/rgba() become hex plus opacity, which more viewers understand.
 * @param {string} attr @param {string|undefined} color @returns {string}
 */
function paint(attr, color) {
  if (!color) return `${attr}="none"`;
  const m = color.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*([\d.]+)(%?))?\s*\)$/);
  if (!m) return `${attr}="${escXml(color)}"`;
  const hex = `#${[m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
  const alpha = m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1);
  return alpha < 1 ? `${attr}="${hex}" ${attr}-opacity="${alpha}"` : `${attr}="${hex}"`;
}

const ANCHOR = Object.freeze({ left: 'start', center: 'middle', right: 'end' });

/** One writer per shape kind. @type {Record<string, (it: SceneItem) => string>} */
const WRITERS = {
  rect: (it) => `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}"${it.r ? ` rx="${it.r}"` : ''} ${paint('fill', it.fill)}${outline(it)}${dashed(it)}/>`,
  line: (it) => `<line x1="${it.x1}" y1="${it.y1}" x2="${it.x2}" y2="${it.y2}" ${paint('stroke', it.stroke)} stroke-width="${it.width || 1}"${dashed(it)}/>`,
  polygon: (it) => `<polygon points="${it.points.map((/** @type {number[]} */ p) => p.join(',')).join(' ')}" ${paint('fill', it.fill)}${outline(it)}/>`,
  circle: (it) => `<circle cx="${it.cx}" cy="${it.cy}" r="${it.r}" ${paint('fill', it.fill)}/>`,
  text: (it) => `<text x="${it.x}" y="${it.y}" ${paint('fill', it.fill)} font-size="${it.size}" font-weight="${it.weight || 400}" font-family="${FONT}" text-anchor="${ANCHOR[/** @type {keyof typeof ANCHOR} */ (it.align || 'left')]}" dominant-baseline="central">${escXml(it.text)}</text>`,
};

/** @param {SceneItem} it @returns {string} */
function outline(it) {
  if (!it.stroke) return '';
  return ` ${paint('stroke', it.stroke)}${it.width ? ` stroke-width="${it.width}"` : ''}`;
}

/** @param {SceneItem} it @returns {string} */
function dashed(it) { return it.dash ? ' stroke-dasharray="4 3"' : ''; }

/**
 * A scene as a standalone SVG document.
 * @param {Scene} scene @returns {string}
 */
export function renderSceneToSVG({ width, height, items }) {
  const body = items.map((it) => WRITERS[it.kind](it)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}
