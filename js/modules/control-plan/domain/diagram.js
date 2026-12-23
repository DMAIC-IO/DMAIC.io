/**
 * D.Mike — Control plan: the reaction plan of a row as a flowchart (OCAP).
 *
 * Pure function from the steps to the nodes and links of the `node-diagram`
 * widget. The column runs "signal", the steps in list order, "end". "Yes" of a
 * check goes on down the column; "no" leaves it to the right, runs in a lane
 * of its own beside the column and enters its target from the right, so no
 * line crosses a node. The branches are derived, never stored.
 */

/**
 * A missing `kind` is an action, a missing `noTo` the end.
 * @typedef {{ id: string, text: string, responsible: string, kind?: string, noTo?: string|null }} Step
 */
/** @typedef {{ x: number, y: number, w: number, h: number, shape: string }} Box */

const ACTION_W = 240;
const CHECK_W = 300;
const TERMINAL = Object.freeze({ w: 120, h: 36 });
/** Vertical space between two nodes; holds the label "yes". */
const GAP = 36;
/** From the column to the first lane; holds the label "no". */
const LANE_START = 48;
const LANE_STEP = 16;
const LINE_H = 16;
const PAD_Y = 8;
const MIN_CHECK_H = 56;
/** Characters per line that fit the node at the label size. */
const ACTION_CHARS = 34;
const CHECK_CHARS = 28;
/** Entries into a check stay this far above the height of its own "no". */
const EXIT_CLEARANCE = 12;

const CHECK_STYLE = Object.freeze({
  fill: 'var(--color-node-target-fill)', stroke: 'var(--color-node-target-stroke)', strokeWidth: 2,
});
/** Outline of the other nodes and the links: the default border colour is too faint for a flow. */
const LINE_COLOR = 'var(--color-text-secondary)';
const CHECK_TEXT = 'var(--color-node-target-text)';

const r2 = (/** @type {number} */ v) => Math.round(v * 100) / 100;

/**
 * Break a text into lines of at most `max` characters, at spaces where
 * possible; a longer word is split, nothing is dropped.
 * @param {string} text @param {number} max @returns {string[]}
 */
function wrap(text, max) {
  /** @type {string[]} */
  const lines = [];
  let line = '';
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length <= max) { line += ` ${word}`; continue; }
    if (line) lines.push(line);
    while (word.length > max) { lines.push(word.slice(0, max)); word = word.slice(max); }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * The x of the right outline of a node at height `y`.
 * @param {Box} n @param {number} y @returns {number}
 */
function rightEdge(n, y) {
  const fromMiddle = Math.abs(y - (n.y + n.h / 2)) / (n.h / 2);
  if (n.shape === 'ellipse') return r2(n.x + n.w / 2 + (n.w / 2) * Math.sqrt(1 - fromMiddle ** 2));
  if (n.shape === 'hexagon') return r2(n.x + n.w - Math.min(n.h / 2, n.w / 4) * fromMiddle);
  return n.x + n.w;
}

/**
 * The node of a step at the top `y` of the column centred on 0.
 * @param {Step} step @param {number} index @param {number} y @returns {any}
 */
function stepNode(step, index, y) {
  const check = step.kind === 'check';
  const chars = check ? CHECK_CHARS : ACTION_CHARS;
  const w = check ? CHECK_W : ACTION_W;
  const lines = [
    ...wrap(`${index + 1}. ${step.text}`, chars).map((text) => ({ text, weight: 600, ...(check ? { color: CHECK_TEXT } : {}) })),
    ...wrap(step.responsible, chars).map((text) => ({ text, muted: true })),
  ];
  const textH = lines.length * LINE_H;
  const h = Math.max(textH + 2 * PAD_Y, check ? MIN_CHECK_H : 0);
  return {
    id: `step-${step.id}`, x: -w / 2, y, w, h, shape: check ? 'hexagon' : 'rect',
    align: 'center', padY: (h - textH) / 2, lines, ...(check ? CHECK_STYLE : { stroke: LINE_COLOR }),
  };
}

/**
 * The "no" branches: one lane each, short branches inside, long ones outside.
 * @param {ReadonlyArray<Step>} steps @param {any[]} nodes @param {string} label @returns {any[]}
 */
function noLinks(steps, nodes, label) {
  const end = nodes.length - 1;
  const branches = steps.flatMap((step, i) => {
    if (step.kind !== 'check') return [];
    const target = (step.noTo ?? null) === null ? end : steps.findIndex((s) => s.id === step.noTo) + 1;
    return [{ step, from: i + 1, target }];
  }).sort((a, b) => Math.abs(a.target - a.from) - Math.abs(b.target - b.from) || a.from - b.from);
  const laneStart = Math.max(...nodes.map((n) => n.x + n.w)) + LANE_START;

  return branches.flatMap(({ step, from, target }, lane) => {
    const a = nodes[from], b = nodes[target];
    const incoming = branches.filter((o) => o.target === target);
    const room = b.shape === 'hexagon' ? b.h / 2 - EXIT_CLEARANCE : b.h;
    const y1 = a.y + a.h / 2;
    const y2 = r2(b.y + (room * (incoming.findIndex((o) => o.step === step) + 1)) / (incoming.length + 1));
    const x = laneStart + lane * LANE_STEP;
    const points = [[a.x + a.w, y1], [laneStart, y1], [x, y1], [x, y2], [rightEdge(b, y2), y2]]
      .filter(([px, py], i, all) => i === 0 || px !== all[i - 1][0] || py !== all[i - 1][1]);
    return points.slice(1).map(([x2, y], i) => ({
      id: `no-${step.id}-${i}`, from: a.id, to: b.id, shape: 'straight', color: LINE_COLOR,
      x1: points[i][0], y1: points[i][1], x2, y2: y,
      ...(i === 0 ? { label } : {}), ...(i === points.length - 2 ? { arrow: 'end' } : {}),
    }));
  });
}

/**
 * The flowchart of a reaction plan, `null` without a step.
 * @param {ReadonlyArray<Step>} steps the steps of one row
 * @param {{ start: string, end: string, yes: string, no: string }} labels
 * @returns {{ nodes: any[], links: any[], padding: number }|null}
 */
export function ocapDiagram(steps, labels) {
  if (steps.length === 0) return null;
  const terminal = (/** @type {string} */ id, /** @type {string} */ text, /** @type {number} */ y) => ({
    id, x: -TERMINAL.w / 2, y, ...TERMINAL, shape: 'ellipse', align: 'center', stroke: LINE_COLOR,
    padY: (TERMINAL.h - LINE_H) / 2, lines: [{ text, weight: 600 }],
  });
  /** @type {any[]} */
  const nodes = [terminal('start', labels.start, 0)];
  const nextY = () => nodes[nodes.length - 1].y + nodes[nodes.length - 1].h + GAP;
  steps.forEach((s, i) => nodes.push(stepNode(s, i, nextY())));
  nodes.push(terminal('end', labels.end, nextY()));

  const next = nodes.slice(1).map((node, i) => ({
    id: `next-${nodes[i].id}`, from: nodes[i].id, to: node.id, shape: 'straight', arrow: 'end', color: LINE_COLOR,
    ...(steps[i - 1]?.kind === 'check' ? { label: labels.yes } : {}),
  }));
  return { nodes, links: [...next, ...noLinks(steps, nodes, labels.no)], padding: 12 };
}
