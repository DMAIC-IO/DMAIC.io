/**
 * D.Mike — Variance Components Engine (variance-components-engine.js)
 *
 * Estimates variance components for a purely random-effects model with two to
 * four categorical factors, either nested or crossed, via the ANOVA/EMS
 * (Henderson I) method or REML.
 *
 * Deliberately knows nothing about multi-vari charts: it takes a response
 * vector plus factor columns and returns a decomposition. That keeps it
 * independently verifiable against gold-standard reference values and reusable
 * by a future stand-alone variance-components module.
 *
 * Both model forms reduce to one representation: a term is a SET OF FACTOR
 * INDICES. Nested gives the prefixes {0}, {0,1}, {0,1,2}; crossed gives every
 * non-empty subset. Cell keys, sequential sums of squares and EMS coefficients
 * then follow from that set alone, so there is one code path, not two.
 *
 * No DOM, no state — all functions are stateless and testable.
 */

import { mean } from './stats-utils.js';
import { matInverse, matInverseSPD } from './matrix-utils.js';

/** Model bounds, mirrored from the multi-vari engine. */
export const MIN_FACTORS = 2;
export const MAX_FACTORS = 4;

/** Letters used in machine-readable term ids: A, B, C, D. */
const LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Build the term list for a model form.
 *
 * @param {'nested'|'crossed'} modelForm
 * @param {string[]} factorNames — 2..4 names, in the user's chosen order
 * @returns {Array<{id: string, label: string, factorIndices: number[]}>}
 */
export function buildTerms(modelForm, factorNames) {
  const k = factorNames.length;
  if (k < MIN_FACTORS) throw new Error('buildTerms: needs at least two factors');
  if (k > MAX_FACTORS) throw new Error('buildTerms: at most four factors are supported');

  if (modelForm === 'nested') {
    const terms = [];
    for (let i = 0; i < k; i++) {
      const factorIndices = [];
      for (let j = 0; j <= i; j++) factorIndices.push(j);
      const id = i === 0 ? LETTERS[0] : `${LETTERS[i]}(${LETTERS.slice(0, i).join('')})`;
      const label = i === 0
        ? factorNames[0]
        : `${factorNames[i]} (in ${factorNames.slice(0, i).join(', ')})`;
      terms.push({ id, label, factorIndices });
    }
    return terms;
  }

  if (modelForm === 'crossed') {
    const subsets = [];
    for (let mask = 1; mask < (1 << k); mask++) {
      const factorIndices = [];
      for (let j = 0; j < k; j++) if (mask & (1 << j)) factorIndices.push(j);
      subsets.push(factorIndices);
    }
    subsets.sort((a, b) => {
      if (a.length !== b.length) return a.length - b.length;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
      return 0;
    });
    return subsets.map(factorIndices => ({
      id: factorIndices.map(i => LETTERS[i]).join('*'),
      label: factorIndices.map(i => factorNames[i]).join(' × '),
      factorIndices,
    }));
  }

  throw new Error(`buildTerms: unknown model form "${modelForm}"`);
}

/**
 * Separator for composite cell keys. U+001F (unit separator) is a control
 * character that cannot occur in a worksheet cell, so a level label can never
 * forge a key boundary. Built with `String.fromCharCode` on purpose: a literal
 * control character in source is invisible in diffs and gets mangled by
 * tooling.
 */
export const KEY_SEP = String.fromCharCode(31);

/**
 * Cell keys and indicator columns for one term.
 *
 * @param {number[]} factorIndices — the term's factors
 * @param {string[][]} factorValues — one array of level labels per factor, all length n
 * @returns {{keys: string[], cells: string[], columns: Float64Array[]}}
 */
export function termCells(factorIndices, factorValues) {
  const n = factorValues[factorIndices[0]].length;
  const keys = new Array(n);
  const index = new Map();
  const cells = [];

  for (let i = 0; i < n; i++) {
    let key = factorValues[factorIndices[0]][i];
    for (let j = 1; j < factorIndices.length; j++) {
      key += KEY_SEP + factorValues[factorIndices[j]][i];
    }
    keys[i] = key;
    if (!index.has(key)) {
      index.set(key, cells.length);
      cells.push(key);
    }
  }

  const columns = cells.map(() => new Float64Array(n));
  for (let i = 0; i < n; i++) columns[index.get(keys[i])][i] = 1;

  return { keys, cells, columns };
}

/** Relative tolerance below which a column counts as linearly dependent. */
export const RANK_TOL = 1e-10;

/** Euclidean norm of a vector. */
function norm(v) {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  return Math.sqrt(s);
}

/**
 * Append columns to an orthonormal basis, skipping linearly dependent ones.
 *
 * Modified Gram-Schmidt with one re-orthogonalisation pass — the second pass
 * matters here because the indicator columns of a fine term are highly
 * collinear with the coarse terms already in the basis, and a single pass loses
 * orthogonality on exactly that case.
 *
 * @param {Float64Array[]} basis — extended in place
 * @param {Float64Array[]} columns
 * @param {number} [tol=RANK_TOL]
 * @returns {number} how many columns were actually added (the rank increase)
 */
export function appendBlock(basis, columns, tol = RANK_TOL) {
  let added = 0;
  for (const raw of columns) {
    const v = Float64Array.from(raw);
    const n0 = norm(v);
    if (n0 === 0) continue;

    for (let pass = 0; pass < 2; pass++) {
      for (const q of basis) {
        let d = 0;
        for (let i = 0; i < v.length; i++) d += q[i] * v[i];
        for (let i = 0; i < v.length; i++) v[i] -= d * q[i];
      }
    }

    const nv = norm(v);
    if (nv <= tol * n0) continue;          // dependent — no rank increase
    for (let i = 0; i < v.length; i++) v[i] /= nv;
    basis.push(v);
    added++;
  }
  return added;
}

/**
 * Sum of squared projections of `vector` onto basis vectors [from, to).
 *
 * With an orthonormal basis this is the squared norm of the projection onto
 * that slice — exactly a sequential sum of squares when `vector` is the
 * response, and exactly the Frobenius contribution of one indicator column to
 * an EMS coefficient.
 *
 * @param {Float64Array[]} basis
 * @param {number} from — inclusive
 * @param {number} to — exclusive
 * @param {Float64Array} vector
 * @returns {number}
 */
export function projectSquares(basis, from, to, vector) {
  let total = 0;
  for (let c = from; c < to; c++) {
    const q = basis[c];
    let d = 0;
    for (let i = 0; i < vector.length; i++) d += q[i] * vector[i];
    total += d * d;
  }
  return total;
}

/**
 * Sequential (Type I) ANOVA table for the given terms.
 *
 * Builds an orthonormal basis incrementally: intercept first, then each term's
 * indicator columns. A term's sequential sum of squares is the squared
 * projection of the response onto the basis vectors that term contributed; its
 * degrees of freedom are how many vectors that was. The error picks up whatever
 * the full model leaves.
 *
 * @param {{response: number[], factorValues: string[][],
 *          terms: Array<{id: string, factorIndices: number[]}>}} input
 * @returns {{rows: Array<{id: string, df: number, ss: number, ms: number}>,
 *            error: {df: number, ss: number, ms: number},
 *            basis: Float64Array[], ranks: number[],
 *            termColumns: Float64Array[][], n: number}}
 */
export function anovaTable({ response, factorValues, terms }) {
  const n = response.length;
  // The intercept is always in the basis, so subtracting a constant changes no
  // sum of squares. Without it the error is a difference of two sums of size n·ȳ²
  // and loses all digits for data far from zero (107.86815 ± 0.00001).
  const center = mean(response);
  const y = Float64Array.from(response, v => v - center);

  const basis = [];
  const ones = new Float64Array(n).fill(1);
  appendBlock(basis, [ones]);            // intercept — occupies slot 0

  const rows = [];
  const ranks = [];
  const termColumns = [];

  for (const term of terms) {
    const { columns } = termCells(term.factorIndices, factorValues);
    termColumns.push(columns);
    const before = basis.length;
    appendBlock(basis, columns);
    const df = basis.length - before;
    const ss = projectSquares(basis, before, basis.length, y);
    rows.push({ id: term.id, df, ss, ms: df > 0 ? ss / df : NaN });
    ranks.push(basis.length);
  }

  let ySq = 0;
  for (let i = 0; i < n; i++) ySq += y[i] * y[i];
  const fitted = projectSquares(basis, 0, basis.length, y);
  const errDf = n - basis.length;
  const errSs = Math.max(0, ySq - fitted);

  return {
    rows,
    error: { df: errDf, ss: errSs, ms: errDf > 0 ? errSs / errDf : NaN },
    basis,
    ranks,
    termColumns,
    n,
  };
}

/**
 * Expected-mean-square coefficient matrix (Henderson method I).
 *
 * For term i and component j:  E[MS_i] = sum_j c_ij * var_j  with
 *
 *     c_ij = ||P_i Z_j||_F^2 / df_i
 *
 * where Z_j is term j's indicator matrix and P_i the projector onto the basis
 * vectors term i contributed. Computed column-wise via `projectSquares`, so no
 * n x n matrix is ever formed — the cost is O(n * cells).
 *
 * Deriving the coefficients numerically rather than plugging in per-design
 * textbook formulas is what makes unbalanced data work: those formulas hold
 * only under balance and silently produce wrong components otherwise.
 *
 * The last row is the error term, the last column the error variance, whose
 * coefficient is 1 in every row because the expected squared projection
 * contains var_e * df_i.
 *
 * @param {ReturnType<typeof anovaTable>} table
 * @returns {number[][]} (T+1) x (T+1)
 */
export function emsMatrix(table) {
  const { rows, error, basis, ranks, termColumns, n } = table;
  const T = rows.length;
  const C = [];

  for (let i = 0; i < T; i++) {
    const from = i === 0 ? 1 : ranks[i - 1];   // slot 0 is the intercept
    const to = ranks[i];
    const df = rows[i].df;
    const line = new Array(T + 1).fill(0);
    for (let j = 0; j < T; j++) {
      let frob = 0;
      for (const z of termColumns[j]) frob += projectSquares(basis, from, to, z);
      line[j] = df > 0 ? frob / df : 0;
    }
    line[T] = 1;
    C.push(line);
  }

  // Error row: the part of each Z_j orthogonal to the full model. For a
  // hierarchical design this is zero, but computing it keeps the matrix right
  // even when a term is aliased away.
  const errLine = new Array(T + 1).fill(0);
  for (let j = 0; j < T; j++) {
    let frob = 0;
    for (const z of termColumns[j]) {
      let sq = 0;
      for (let i = 0; i < n; i++) sq += z[i] * z[i];
      frob += sq - projectSquares(basis, 0, basis.length, z);
    }
    errLine[j] = error.df > 0 ? Math.max(0, frob) / error.df : 0;
  }
  errLine[T] = 1;
  C.push(errLine);

  return C;
}

/**
 * ANOVA/EMS variance component estimates.
 *
 * Solves C * var = MS, then clamps negatives to zero. The clamping happens
 * AFTER the solve, never during: every component is estimated from the raw mean
 * squares, so a negative estimate for one term does not silently distort its
 * neighbours. Clamped terms are flagged so the UI can say so.
 *
 * @param {ReturnType<typeof anovaTable>} table
 * @returns {{variances: number[], clamped: boolean[]}} length T+1, last = error
 */
export function anovaComponents(table) {
  const C = emsMatrix(table);
  const ms = [...table.rows.map(r => r.ms), table.error.ms];
  const T = table.rows.length;

  // A term with zero df carries no information — reduce it to a unit row so the
  // system stays solvable and its component comes out as 0.
  for (let i = 0; i <= T; i++) {
    if (!Number.isFinite(ms[i])) {
      for (let j = 0; j <= T; j++) C[i][j] = i === j ? 1 : 0;
      ms[i] = 0;
    }
  }

  // matInverse reports a singular matrix by returning null rather than
  // throwing — same contract as at remlP() and aiStep(). Without this check
  // the `inv.map(...)` below would raise a bare TypeError that reaches the UI
  // as an unreadable "cannot read properties of null" message.
  const inv = matInverse(C);
  if (!inv) throw new Error('anovaComponents: singular EMS matrix');

  const raw = inv.map(row => row.reduce((acc, v, j) => acc + v * ms[j], 0));

  const clamped = raw.map(v => v < 0);
  const variances = raw.map(v => (v < 0 ? 0 : v));
  return { variances, clamped };
}

/**
 * Materialise the pieces REML needs: the response and one indicator block per
 * term. The fixed part is the intercept alone — every factor is random, which
 * is the modelling assumption of this tool.
 *
 * @param {{response: number[], factorValues: string[][],
 *          terms: Array<{factorIndices: number[]}>}} input
 * `rows` lists, per term and column, the rows where the indicator is set —
 * the n x n loops over V and P only ever touch those pairs.
 *
 * @returns {{y: Float64Array, Z: Float64Array[][], rows: Int32Array[][], q: number[], n: number}}
 */
export function remlWorkspace({ response, factorValues, terms }) {
  const n = response.length;
  const Z = terms.map(t => termCells(t.factorIndices, factorValues).columns);
  const rows = Z.map(block => block.map(z => {
    const idx = [];
    for (let i = 0; i < n; i++) if (z[i] !== 0) idx.push(i);
    return Int32Array.from(idx);
  }));
  return { y: Float64Array.from(response), Z, rows, q: Z.map(b => b.length), n };
}

/**
 * V = sigma_e I + sum_j theta_j Z_j Z_j', built densely and inverted by Cholesky.
 * V is a covariance matrix — symmetric, and positive definite for any valid
 * theta — so Cholesky is cheaper than Gauss-Jordan and rejects an indefinite V
 * (a negative component) that would still be invertible.
 *
 * @param {ReturnType<typeof remlWorkspace>} ws
 * @param {number[]} theta
 * @returns {Float64Array[]|null} null when V is not positive definite
 */
function denseVInverse(ws, theta) {
  const { rows, n } = ws;
  const V = Array.from({ length: n }, () => new Float64Array(n));
  const sigmaE = theta[theta.length - 1];
  for (let i = 0; i < n; i++) V[i][i] = sigmaE;
  for (let j = 0; j < rows.length; j++) {
    const s = theta[j];
    if (s === 0) continue;
    for (const idx of rows[j]) {
      for (const a of idx) {
        const Va = V[a];
        for (const b of idx) Va[b] += s;
      }
    }
  }
  return matInverseSPD(V);
}

/**
 * V^-1 for V = sigma_e I + Z D Z', D = diag(theta_j per column of Z_j).
 *
 * With every component non-negative and sigma_e > 0, V is positive definite
 * and the Woodbury identity applies:
 *
 *   V^-1 = (I - Z C^-1 Z') / sigma_e,   C = sigma_e D^-1 + Z'Z
 *
 * over the columns of the non-zero components only. C has one row per factor
 * level or cell (tens) instead of one per observation (hundreds), so the cubic
 * work shrinks from n^3 to Q^3. When Q is not smaller than n, or theta leaves
 * the non-negative orthant, the dense Cholesky path decides instead.
 *
 * @param {ReturnType<typeof remlWorkspace>} ws
 * @param {number[]} theta
 * @returns {Float64Array[]|null} null when V is singular or not positive definite
 */
function vInverse(ws, theta) {
  const { rows, n } = ws;
  const T = rows.length;
  const sigmaE = theta[T];
  if (!(sigmaE > 0) || theta.slice(0, T).some(v => v < 0)) return denseVInverse(ws, theta);

  // Active columns: their row lists and component variances.
  const cols = [];
  const colVar = [];
  for (let j = 0; j < T; j++) {
    if (theta[j] === 0) continue;
    for (const idx of rows[j]) { cols.push(idx); colVar.push(theta[j]); }
  }
  const Q = cols.length;
  if (Q >= n) return denseVInverse(ws, theta);

  // Columns covering each row, so Z'Z and Z C^-1 Z' stay sparse.
  const rowCols = Array.from({ length: n }, () => []);
  for (let c = 0; c < Q; c++) for (const a of cols[c]) rowCols[a].push(c);

  const C = Array.from({ length: Q }, () => new Float64Array(Q));
  for (let c = 0; c < Q; c++) C[c][c] = sigmaE / colVar[c];
  for (let a = 0; a < n; a++) {
    const rc = rowCols[a];
    for (const c of rc) for (const d of rc) C[c][d] += 1;
  }
  const Cinv = matInverseSPD(C);
  if (!Cinv) return denseVInverse(ws, theta);

  // M = Z C^-1 (n x Q), then V^-1[a][b] = (delta_ab - sum_{d in cols(b)} M[a][d]) / sigma_e.
  const Vinv = [];
  const m = new Float64Array(Q);
  for (let a = 0; a < n; a++) {
    m.fill(0);
    for (const c of rowCols[a]) {
      const Cc = Cinv[c];
      for (let d = 0; d < Q; d++) m[d] += Cc[d];
    }
    const row = new Float64Array(n);
    for (let b = 0; b < n; b++) {
      let s = 0;
      for (const d of rowCols[b]) s += m[d];
      row[b] = ((a === b ? 1 : 0) - s) / sigmaE;
    }
    Vinv.push(row);
  }
  return Vinv;
}

/**
 * The REML projector P = Vinv - Vinv X (X' Vinv X)inv X' Vinv, for X = 1.
 *
 * @param {ReturnType<typeof remlWorkspace>} ws
 * @param {number[]} theta — components, last entry the error variance
 * @returns {{P: number[][], Py: Float64Array, ok: boolean}} ok=false when V is
 *          singular or not positive definite
 */
export function remlP(ws, theta) {
  const { n } = ws;
  const Vinv = vInverse(ws, theta);
  if (!Vinv) return { P: null, Py: null, ok: false };

  // X = 1, so X' Vinv X is the scalar sum of all entries of Vinv.
  let total = 0;
  const rowSums = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += Vinv[i][j];
    rowSums[i] = s;
    total += s;
  }
  if (!Number.isFinite(total) || total === 0) return { P: null, Py: null, ok: false };

  const P = [];
  for (let i = 0; i < n; i++) {
    const row = new Float64Array(n);
    const Vi = Vinv[i];
    const ri = rowSums[i] / total;
    for (let j = 0; j < n; j++) row[j] = Vi[j] - ri * rowSums[j];
    P.push(row);
  }

  const Py = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const Pi = P[i];
    let s = 0;
    for (let j = 0; j < n; j++) s += Pi[j] * ws.y[j];
    Py[i] = s;
  }

  return { P, Py, ok: true };
}

/**
 * One EM step for REML.
 *
 *   var_j <- var_j + (var_j^2 / q_j) * (||Z_j' P y||^2 - tr(Z_j' P Z_j))
 *   var_e <- var_e + (var_e^2 / n)   * (||P y||^2      - tr(P))
 *
 * Monotone in the likelihood and never leaves the non-negative orthant, which
 * is why it serves as the warm start before AI-REML takes over.
 *
 * @param {ReturnType<typeof remlWorkspace>} ws
 * @param {number[]} theta
 * @param {ReturnType<typeof remlP>} [projector] — reuse an already built P for
 *        this very `theta`; the caller pays for one n x n inversion, not two.
 * @returns {number[]|null} the updated components, or null when V is singular.
 *          Returning the input unchanged would be indistinguishable from a
 *          converged step and would report a failed solve as `converged: true`.
 */
export function emStep(ws, theta, projector) {
  const { Z, q, n } = ws;
  const { P, Py, ok } = projector || remlP(ws, theta);
  if (!ok) return null;

  const next = theta.slice();

  for (let j = 0; j < Z.length; j++) {
    let quad = 0;
    let trace = 0;
    for (let c = 0; c < Z[j].length; c++) {
      const z = Z[j][c];
      const idx = ws.rows[j][c];
      let zPy = 0;
      for (let i = 0; i < n; i++) zPy += z[i] * Py[i];
      quad += zPy * zPy;

      for (const a of idx) {
        const Pa = P[a];
        for (const b of idx) trace += Pa[b];
      }
    }
    const s = theta[j];
    next[j] = Math.max(0, s + (s * s / q[j]) * (quad - trace));
  }

  let quadE = 0;
  for (let i = 0; i < n; i++) quadE += Py[i] * Py[i];
  let trP = 0;
  for (let i = 0; i < n; i++) trP += P[i][i];
  const se = theta[theta.length - 1];
  next[next.length - 1] = Math.max(0, se + (se * se / n) * (quadE - trP));

  return next;
}

/** EM warm-up steps before AI-REML takes over. */
export const REML_EM_WARMUP = 5;
/** Hard iteration budget for the REML loop. */
export const REML_MAX_ITER = 100;
/** Relative change below which the components count as converged. */
export const REML_TOL = 1e-8;
/** Row cap — every iteration builds and inverts an n x n matrix. */
export const REML_MAX_ROWS = 500;
/**
 * Relative threshold below which the response counts as constant. Squared
 * against the data's own scale (`responseIsConstant()`'s `scale`) — but that
 * scale is floored at 1, so the invariance holds only for |mean| >= 1.
 * Measurements in metres and the same measurements in micrometres get the
 * same verdict as long as their mean is at least 1 in the respective unit;
 * below that the floor takes over and the threshold becomes effectively
 * absolute (`REML_CONSTANT_TOL` on a 1-scale), which is deliberate — without
 * it a mean near zero would shrink the scale towards zero too and collapse
 * the threshold with it, making even a response with real variance look
 * constant.
 */
export const REML_CONSTANT_TOL = 1e-12;

/**
 * Score vector and average-information matrix at the current fit.
 *
 *   score_j = -0.5 * (tr(Z_j' P Z_j) - ||Z_j' P y||^2)
 *   AI_jk   =  0.5 * u_j' P u_k        with u_j = Z_j Z_j' P y  (u_e = P y)
 *
 * The error component is handled as an identity design block, so both arrays
 * carry T+1 entries with the error last.
 *
 * @param {ReturnType<typeof remlWorkspace>} ws
 * @param {ReturnType<typeof remlP>} projector
 * @returns {{score: number[], AI: number[][]}}
 */
function aiSystem(ws, projector) {
  const { Z, n } = ws;
  const { P, Py } = projector;
  const T = Z.length;

  const u = [];
  for (let j = 0; j < T; j++) {
    const acc = new Float64Array(n);
    for (const z of Z[j]) {
      let zPy = 0;
      for (let i = 0; i < n; i++) zPy += z[i] * Py[i];
      for (let i = 0; i < n; i++) acc[i] += z[i] * zPy;
    }
    u.push(acc);
  }
  u.push(Float64Array.from(Py));

  const score = new Array(T + 1).fill(0);
  for (let j = 0; j < T; j++) {
    let quad = 0;
    let trace = 0;
    for (let c = 0; c < Z[j].length; c++) {
      const z = Z[j][c];
      const idx = ws.rows[j][c];
      let zPy = 0;
      for (let i = 0; i < n; i++) zPy += z[i] * Py[i];
      quad += zPy * zPy;
      for (const a of idx) {
        const Pa = P[a];
        for (const b of idx) trace += Pa[b];
      }
    }
    score[j] = -0.5 * (trace - quad);
  }
  let quadE = 0;
  for (let i = 0; i < n; i++) quadE += Py[i] * Py[i];
  let trP = 0;
  for (let i = 0; i < n; i++) trP += P[i][i];
  score[T] = -0.5 * (trP - quadE);

  const Pu = u.map(vec => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = 0; k < n; k++) s += P[i][k] * vec[k];
      out[i] = s;
    }
    return out;
  });

  const AI = [];
  for (let j = 0; j <= T; j++) {
    const row = new Array(T + 1);
    for (let k = 0; k <= T; k++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += u[j][i] * Pu[k][i];
      row[k] = 0.5 * s;
    }
    AI.push(row);
  }

  return { score, AI };
}

/**
 * One AI-REML (Fisher scoring) step, constrained to the non-negative orthant.
 *
 *     theta_free <- theta_free + AI[free,free]^-1 * score[free]
 *
 * A variance of exactly zero is the NORMAL outcome for a higher-order
 * interaction, not an exception, and the unconstrained Newton step happily
 * proposes a negative value there. Rejecting the whole step in that case
 * degenerates the loop to pure EM (hundreds of iterations, one n x n inversion
 * each); accepting the proposal and pasting an EM value over the offending
 * components mixes two different directions and oscillates. Both were measured
 * and both failed to converge.
 *
 * So the offending components are PINNED at zero and the step is re-solved on
 * the remaining ones — an active-set method. A pinned component is released
 * again as soon as its score turns positive, i.e. as soon as the likelihood
 * wants to lift it off the boundary, so an early wrong pin cannot stick.
 * Re-solving costs one inversion of a matrix of size at most T+1 = 8; the
 * expensive n x n work already happened when `projector` was built.
 *
 * The error variance is never pinned: a zero there makes V singular.
 *
 * @param {ReturnType<typeof remlWorkspace>} ws
 * @param {number[]} theta
 * @param {ReturnType<typeof remlP>} [projector] — reuse an already built P
 * @returns {number[]|null} null when P or the restricted AI block is singular
 */
function aiStep(ws, theta, projector) {
  const pp = projector || remlP(ws, theta);
  if (!pp.ok) return null;

  const T = ws.Z.length;
  const { score, AI } = aiSystem(ws, pp);

  let free = [];
  for (let j = 0; j <= T; j++) {
    if (j === T || theta[j] > 0 || score[j] > 0) free.push(j);
  }

  // Each pass drops at most one component, so T+2 passes always suffice.
  for (let pass = 0; pass <= T + 1; pass++) {
    const sub = free.map(j => free.map(k => AI[j][k]));
    let inv;
    try {
      inv = matInverse(sub);
    } catch {
      return null;
    }
    if (!inv) return null;

    const next = theta.map((v, j) => (j === T || free.includes(j) ? v : 0));
    for (let a = 0; a < free.length; a++) {
      let delta = 0;
      for (let b = 0; b < free.length; b++) delta += inv[a][b] * score[free[b]];
      next[free[a]] = theta[free[a]] + delta;
      if (!Number.isFinite(next[free[a]])) return null;
    }

    if (next[T] <= 0) return null;         // a zero error variance leaves V singular

    let worst = -1;
    for (const j of free) {
      if (j === T) continue;
      if (next[j] <= 0 && (worst < 0 || next[j] < next[worst])) worst = j;
    }
    if (worst < 0) return next;
    free = free.filter(j => j !== worst);
    if (!free.length) return null;
  }
  return null;
}

/**
 * Is the response constant (to within its own numerical scale)?
 *
 * With zero total variation there is nothing to decompose, and REML must not
 * pretend otherwise: the start floor below is a strictly positive value, and EM
 * has no gradient pushing it back down, so the loop would happily report a
 * fabricated component on noise-free data.
 *
 * @param {number[]} response
 * @returns {boolean}
 */
function responseIsConstant(response) {
  const n = response.length;
  if (n < 2) return true;
  let sum = 0;
  for (const v of response) sum += v;
  const mean = sum / n;
  let ss = 0;
  for (const v of response) ss += (v - mean) * (v - mean);
  const scale = Math.max(Math.abs(mean), 1);
  return ss / (n - 1) <= (REML_CONSTANT_TOL * scale) ** 2;
}

/**
 * REML variance components: EM warm start, then AI-REML.
 *
 * Pure EM is monotone and stays non-negative but needs hundreds of iterations,
 * each costing an n x n inversion — unusable in a browser. AI-REML converges in
 * well under twenty iterations.
 *
 * The AI step (`aiStep()`, above) runs under an ACTIVE SET, not a
 * component-by-component accept/reject: components the unconstrained step
 * would push at or below zero are pinned at 0 and dropped from the linear
 * system, at most one per pass; a pinned component becomes free again on a
 * later iteration as soon as its score turns positive. Only a wholly failed
 * `aiStep` (every pass exhausts the free set, or a projector/AI-block solve
 * is singular — `null`) still costs a full EM step.
 *
 * An earlier version mixed AI and EM per component instead — whichever
 * components the AI proposal put at or below zero took that iteration's EM
 * value, the rest kept the AI value. It was dropped: it does not converge on
 * this module's own example data. A higher-order interaction sitting at
 * variance 0 is the normal case, not the exception, so at least one component
 * falls back to EM on nearly every iteration, and the fit never settles —
 * this is functionally pure EM again, just slower to admit it, which is the
 * exact failure the active-set step above was written to avoid. Do not
 * reintroduce it.
 *
 * Both branches reuse the single projector P built for the current theta, so an
 * iteration inverts one n x n matrix, never two.
 *
 * Convergence is judged per component against a relative OR an absolute bound,
 * the latter scaled by the total variance. A purely relative test never fires
 * here: components pinned near the start floor keep drifting by ~1e-4 relative
 * while contributing nothing, and the loop would burn its full budget long
 * after the components that matter have stopped moving.
 *
 * Deterministic: fixed start (the ANOVA estimate, floored to a small positive
 * value), fixed tolerance, fixed budget.
 *
 * @param {{response: number[], factorValues: string[][],
 *          terms: Array<{id: string, factorIndices: number[]}>, start?: number[]}} input
 * @returns {{variances: number[], converged: boolean, iterations: number}}
 * @throws {Error} when the design exceeds REML_MAX_ROWS
 */
export function remlComponents({ response, factorValues, terms, start }) {
  if (response.length > REML_MAX_ROWS) {
    throw new Error(`remlComponents: row cap of ${REML_MAX_ROWS} exceeded`);
  }

  const T = terms.length;

  // Constant response: every component is exactly zero. Reported with the same
  // `converged` semantics as a cleanly converged fit — there is nothing left to
  // iterate towards.
  if (responseIsConstant(response)) {
    return { variances: new Array(T + 1).fill(0), converged: true, iterations: 0 };
  }

  const ws = remlWorkspace({ response, factorValues, terms });

  let theta = start
    ? start.slice()
    : anovaComponents(anovaTable({ response, factorValues, terms })).variances.slice();

  // A component pinned at exactly zero can never move again — floor the start.
  let startScale = 0;
  for (const v of theta) startScale += v;
  const floor = Math.max(1e-6, (startScale / (T + 1)) * 1e-4);
  theta = theta.map(v => (v > 0 ? v : floor));

  let converged = false;
  let iterations = 0;

  for (let iter = 1; iter <= REML_MAX_ITER; iter++) {
    iterations = iter;
    const prev = theta;

    // One projector per iteration, shared by the AI and the EM branch.
    const projector = remlP(ws, prev);
    // Jeder Zweig darunter schreibt `next`, bevor es gelesen wird — eine
    // Vorbelegung wäre toter Wert.
    let next;

    if (!projector.ok) {
      next = null;
    } else if (iter <= REML_EM_WARMUP) {
      next = emStep(ws, prev, projector);
    } else {
      // The constrained AI step handles the boundary itself, so the EM
      // fallback is reached only when the step is genuinely undefined. The
      // rejection branch no longer pays for a second n x n matrix.
      next = aiStep(ws, prev, projector) || emStep(ws, prev, projector);
    }

    // A failed solve is a failed fit, never a silent convergence.
    if (!next) break;
    theta = next;

    let scale = 0;
    for (let j = 0; j <= T; j++) scale += Math.abs(theta[j]);
    const atol = REML_TOL * Math.max(scale, 1e-12);

    let settled = true;
    for (let j = 0; j <= T; j++) {
      const delta = Math.abs(theta[j] - prev[j]);
      if (delta < atol) continue;
      if (delta / Math.max(Math.abs(prev[j]), 1e-12) < REML_TOL) continue;
      settled = false;
      break;
    }
    if (settled) { converged = true; break; }
  }

  return { variances: theta.map(v => Math.max(0, v)), converged, iterations };
}

/**
 * How many factor-level combinations the design could reach at all.
 *
 * Crossed: the raw product of the level counts — every combination is a cell.
 *
 * Nested: NOT the product. A nested factor's levels live under exactly one
 * parent, and the usual way to label them is globally unique (part serial
 * numbers, batch ids). Three lots with two parts each then read as 3 x 6 = 18
 * possible cells while only 6 exist, and a perfectly balanced plan would be
 * reported as unbalanced with empty cells. Counted depth by depth instead: the
 * widest parent sets the expectation per level, so a parent with fewer children
 * than its siblings still shows up as missing cells.
 *
 * @param {string[][]} factorValues
 * @param {number[]} allIndices — factor positions in nesting/model order
 * @param {'nested'|'crossed'} modelForm
 * @returns {number}
 */
export function expectedCellCount(factorValues, allIndices, modelForm) {
  if (modelForm !== 'nested') {
    let product = 1;
    for (const idx of allIndices) product *= new Set(factorValues[idx]).size;
    return product;
  }

  let expected = new Set(factorValues[allIndices[0]]).size;
  for (let d = 1; d < allIndices.length; d++) {
    const parentKeys = termCells(allIndices.slice(0, d), factorValues).keys;
    const child = factorValues[allIndices[d]];
    const perParent = new Map();
    for (let i = 0; i < parentKeys.length; i++) {
      let set = perParent.get(parentKeys[i]);
      if (!set) { set = new Set(); perParent.set(parentKeys[i], set); }
      set.add(child[i]);
    }
    let widest = 0;
    for (const set of perParent.values()) if (set.size > widest) widest = set.size;
    expected *= widest;
  }
  return expected;
}

/**
 * Is every occupied cell of the finest term the same size, with no cell missing?
 *
 * @param {string[][]} factorValues
 * @param {number[]} allIndices
 * @param {'nested'|'crossed'} modelForm
 * @returns {boolean}
 */
function isBalanced(factorValues, allIndices, modelForm) {
  const { keys } = termCells(allIndices, factorValues);
  const counts = new Map();
  for (const k of keys) counts.set(k, (counts.get(k) || 0) + 1);
  const sizes = [...counts.values()];
  if (!sizes.length) return false;
  if (sizes.some(s => s !== sizes[0])) return false;
  // No cell missing: the occupied cells must fill everything the model form
  // can reach — which is not the raw level product for a nested plan.
  return counts.size === expectedCellCount(factorValues, allIndices, modelForm);
}

/**
 * Full variance decomposition — the engine's public entry point.
 *
 * @param {{response: number[], factorValues: string[][], factorNames: string[],
 *          modelForm: 'nested'|'crossed', estimator: 'anova'|'reml'}} input
 * @returns {object}
 */
export function computeVarianceComponents({
  response, factorValues, factorNames, modelForm, estimator,
}) {
  const warnings = [];
  let terms = buildTerms(modelForm, factorNames);
  const allIndices = factorNames.map((_, i) => i);
  const balanced = isBalanced(factorValues, allIndices, modelForm);
  if (!balanced) warnings.push('unbalanced');

  // No replicates: the finest term has one observation per cell and cannot be
  // separated from the error. Drop it; it becomes the error term.
  let table = anovaTable({ response, factorValues, terms });
  if (table.error.df === 0 && terms.length > 1) {
    warnings.push('noReplicates');
    terms = terms.slice(0, -1);
    table = anovaTable({ response, factorValues, terms });
  }

  let usedEstimator = estimator;
  if (estimator === 'reml' && response.length > REML_MAX_ROWS) {
    warnings.push('rowCapExceeded');
    usedEstimator = 'anova';
  }

  let variances;
  let clamped;
  let converged = null;
  let iterations = null;

  if (usedEstimator === 'reml') {
    // A term with zero degrees of freedom is fully aliased — its indicator
    // columns add nothing the coarser terms do not already span, so its
    // variance component is not estimable. Carried into REML it makes the
    // average-information matrix EXACTLY singular (one zero eigenvalue per
    // aliased term), every AI step is rejected and the loop crawls on pure EM
    // until the budget runs out. Estimate the identifiable terms and report the
    // aliased ones as the zero the ANOVA path already shows for them.
    const estimable = terms.map((t, i) => (table.rows[i].df > 0 ? t : null));
    const fitTerms = estimable.filter(Boolean);
    if (fitTerms.length < estimable.length) warnings.push('aliasedTerms');
    const r = remlComponents({ response, factorValues, terms: fitTerms });
    let k = 0;
    variances = [
      ...estimable.map(t => (t ? r.variances[k++] : 0)),
      r.variances[r.variances.length - 1],
    ];
    clamped = variances.map(() => false);
    converged = r.converged;
    iterations = r.iterations;
    if (!converged) warnings.push('notConverged');
  } else if (responseIsConstant(response)) {
    // Solving the EMS system on rounding noise would hand all of it to one component.
    variances = new Array(terms.length + 1).fill(0);
    clamped = variances.map(() => false);
  } else {
    const r = anovaComponents(table);
    variances = r.variances;
    clamped = r.clamped;
    if (clamped.some(Boolean)) warnings.push('negativeComponent');
  }

  const totalVariance = variances.reduce((a, v) => a + v, 0);
  const isAnova = usedEstimator === 'anova';
  const rows = [
    ...terms.map(t => ({ id: t.id, label: t.label })),
    { id: 'Error', label: 'Error' },
  ];

  const out = rows.map((row, i) => ({
    id: row.id,
    label: row.label,
    df: isAnova ? (i < terms.length ? table.rows[i].df : table.error.df) : null,
    ss: isAnova ? (i < terms.length ? table.rows[i].ss : table.error.ss) : null,
    ms: isAnova ? (i < terms.length ? table.rows[i].ms : table.error.ms) : null,
    variance: variances[i],
    sd: Math.sqrt(variances[i]),
    percent: totalVariance > 0 ? (variances[i] / totalVariance) * 100 : 0,
    clamped: clamped[i],
  }));

  return {
    modelForm,
    estimator: usedEstimator,
    balanced,
    n: response.length,
    terms: out,
    totalVariance,
    converged,
    iterations,
    warnings,
  };
}
