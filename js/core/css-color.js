/**
 * D.Mike — CSS colour grammar for stored chart settings (css-color.js)
 *
 * Pure. Says whether a text is a colour the chart framework can draw:
 * `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()`/`hsl()`/`hsla()`
 * (comma or space syntax), the keywords `transparent`, `none`, `currentColor`,
 * a CSS named colour, a theme token `var(--name)` with optional fallback,
 * `color-mix(in <space>, <colour> <share>%, <colour> <share>%)` of these, and
 * `''` (no colour set: the theme colour applies). Used by the field kind
 * `color()` (core/model.js); anything else never reaches an SVG attribute.
 */

/** CSS Color Module Level 4 named colours, lower case. */
const NAMED = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue '
  + 'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan '
  + 'darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen '
  + 'darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey '
  + 'darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite '
  + 'forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink '
  + 'indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral '
  + 'lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen '
  + 'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta '
  + 'maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue '
  + 'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin '
  + 'navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen '
  + 'paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red '
  + 'rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue '
  + 'slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white '
  + 'whitesmoke yellow yellowgreen transparent none currentcolor').split(' '));

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NUM = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?';
const CHANNEL = `${NUM}(?:%|deg|rad|grad|turn)?`;
// Three channels separated by commas (optional fourth) or by spaces (optional `/ alpha`).
const FUNC = new RegExp(
  `^(?:rgba?|hsla?)\\(\\s*(?:${CHANNEL}\\s*,\\s*${CHANNEL}\\s*,\\s*${CHANNEL}(?:\\s*,\\s*${CHANNEL})?`
  + `|${CHANNEL}\\s+${CHANNEL}\\s+${CHANNEL}(?:\\s*\\/\\s*${CHANNEL})?)\\s*\\)$`, 'i');
const VAR = /^var\(\s*--[a-z0-9_-]+\s*(?:,\s*([^;{}]*))?\)$/i;

const MIX = /^color-mix\((.*)\)$/i;
const MIX_SPACE = /^in\s+[a-z][a-z0-9-]*(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?$/i;
const MIX_SHARE = /^\d+(?:\.\d+)?%\s+|\s+\d+(?:\.\d+)?%$/;

/**
 * Split at the commas outside parentheses; null when the parentheses do not match.
 * @param {string} s @returns {string[]|null}
 */
function splitArgs(s) {
  const parts = [''];
  let depth = 0;
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')' && --depth < 0) return null;
    if (ch === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += ch;
  }
  return depth === 0 ? parts.map((p) => p.trim()) : null;
}

/** @param {string} value @returns {boolean} `color-mix()` of two accepted colours, each with an optional share */
function isColorMix(value) {
  const m = MIX.exec(value);
  const args = m ? splitArgs(m[1]) : null;
  if (args?.length !== 3 || !MIX_SPACE.test(args[0])) return false;
  return args.slice(1).every((arg) => {
    const c = arg.replace(MIX_SHARE, '');
    return c !== '' && isCssColor(c);
  });
}

/**
 * Whether `value` is a colour a chart setting may hold.
 * @param {any} value
 * @returns {boolean}
 */
export function isCssColor(value) {
  if (typeof value !== 'string') return false;
  if (value === '') return true;
  if (HEX.test(value) || FUNC.test(value) || NAMED.has(value.toLowerCase()) || isColorMix(value)) return true;
  const v = VAR.exec(value);
  return v !== null && (v[1] === undefined || isCssColor(v[1].trim()));
}

/** The allowed forms, for a rejection (`allowed: …`). */
export const CSS_COLOR_FORMS = 'a colour: #rgb, #rrggbb(aa), rgb()/rgba()/hsl()/hsla(), a CSS colour name, transparent, none, currentColor, var(--token), color-mix() of these or empty for the theme colour';
