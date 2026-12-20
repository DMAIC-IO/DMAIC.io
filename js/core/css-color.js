/**
 * D.Mike — CSS colour grammar for stored chart settings (css-color.js)
 *
 * Pure. Says whether a text is a colour the chart framework can draw:
 * `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()`/`hsl()`/`hsla()`
 * (comma or space syntax), the keywords `transparent`, `none`, `currentColor`,
 * a CSS named colour, a theme token `var(--name)` with optional fallback, and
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

/**
 * Whether `value` is a colour a chart setting may hold.
 * @param {any} value
 * @returns {boolean}
 */
export function isCssColor(value) {
  if (typeof value !== 'string') return false;
  if (value === '') return true;
  if (HEX.test(value) || FUNC.test(value) || NAMED.has(value.toLowerCase())) return true;
  const v = VAR.exec(value);
  return v !== null && (v[1] === undefined || isCssColor(v[1].trim()));
}

/** The allowed forms, for a rejection (`allowed: …`). */
export const CSS_COLOR_FORMS = 'a colour: #rgb, #rrggbb(aa), rgb()/rgba()/hsl()/hsla(), a CSS colour name, transparent, none, currentColor, var(--token) or empty for the theme colour';
