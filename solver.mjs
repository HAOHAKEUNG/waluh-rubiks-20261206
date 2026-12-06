// Six-axis two-phase Rubik's Cube solver.
// Written from scratch for the rubiks-cube-solver-01 run of 6 December 2026.
// The algorithm is Herbert Kociemba's two-phase algorithm: phase 1 drives a cube
// into the subgroup H (no twisted corners, no flipped edges, middle edges in the
// middle layer); phase 2 solves inside H. The face-turn tables below are the
// standard published definitions of the cube's six quarter turns (the same
// definitions the kit's subject file states); every other line here — coordinates,
// pruning tables, search, views, budgets — is original code written for this entry.
//
// Determinism: every search is cut off by a fixed node budget, never by the clock.
// The program reads no clock, no environment and no file outside /input and /bot.

const FACES = 'URFDLB';

// ---------------------------------------------------------------------------
// Cubie model
// ---------------------------------------------------------------------------
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF,
// DL, DB, FR, FL, BL, BR. A state is { cp, co, ep, eo }.
// Facelet triples/pairs in Kociemba's order (faces U, R, F, D, L, B).
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six quarter turns, as cubie permutations and orientation changes. For a
// turn t, the cubie now at position i came from position t.cp[i] / t.ep[i], and
// its orientation grew by t.co[i] / t.eo[i].
const QUARTER = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

// The 18 moves: move m is face (m / 3 | 0), power m % 3 (0 quarter, 1 half,
// 2 counter-quarter). Each entry is the composed turn table.
const MOVE = [];
for (let face = 0; face < 6; face++) {
  const q = QUARTER[face];
  for (let power = 0; power < 3; power++) {
    const cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k <= power; k++) {
      const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
      for (let to = 0; to < 8; to++) { const from = q.cp[to]; ncp[to] = cp[from]; nco[to] = (co[from] + q.co[to]) % 3; }
      for (let to = 0; to < 12; to++) { const from = q.ep[to]; nep[to] = ep[from]; neo[to] = (eo[from] + q.eo[to]) % 2; }
      for (let i = 0; i < 8; i++) { cp[i] = ncp[i]; co[i] = nco[i]; }
      for (let i = 0; i < 12; i++) { ep[i] = nep[i]; eo[i] = neo[i]; }
    }
    MOVE.push({ cp, co, ep, eo });
  }
}
export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const FACE_OF = (m) => (m / 3) | 0;
const OPPOSITE = [3, 4, 5, 0, 1, 2]; // U<->D, R<->L, F<->B

export function solvedState() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
           ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
export function cloneState(s) {
  return { cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() };
}
export function isSolved(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}
// Applies move m to state s in place.
export function applyMove(s, m) {
  const t = MOVE[m];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const from = t.cp[to]; cp[to] = s.cp[from]; co[to] = (s.co[from] + t.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = t.ep[to]; ep[to] = s.ep[from]; eo[to] = (s.eo[from] + t.eo[to]) % 2; }
  s.cp = cp; s.co = co; s.ep = ep; s.eo = eo;
  return s;
}
export function applyMoves(s, moves) { for (const m of moves) applyMove(s, m); return s; }

// The cube a 54-letter facelet string names, or null when it names none.
export function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedState();
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] &&
      cc[1] === s[CORNER_FACELET[i][(ori + 1) % 3]] && cc[2] === s[CORNER_FACELET[i][(ori + 2) % 3]]);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}
export function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++)
    out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++)
    out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// The inverse cube: the state whose moves undo this one.
export function invertState(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[s.cp[i]] = i; co[s.cp[i]] = (3 - s.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[s.ep[i]] = i; eo[s.ep[i]] = s.eo[i]; }
  return { cp, co, ep, eo };
}
// Inverts a move list: reverse order, each move inverted (quarter <-> counter).
export function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    out[i] = m % 3 === 1 ? m : m - (m % 3) + (2 - (m % 3));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Whole-cube relabelings (views that put another axis on U/D)
// ---------------------------------------------------------------------------
// Rotation A puts F on U (letters U->B, R->R, F->U, D->F, L->L, B->D);
// rotation B puts R on U (letters U->L, R->U, F->F, D->R, L->D, B->B).
// src[i]: the old facelet index a relabeled string takes its letter from.
// back[g]: the old face a new-frame move on face g answers to.
const ROT_A_SRC = [18, 19, 20, 21, 22, 23, 24, 25, 26, 15, 12, 9, 16, 13, 10, 17, 14, 11, 27, 28, 29, 30, 31, 32, 33, 34, 35, 53, 52, 51, 50, 49, 48, 47, 46, 45, 38, 41, 44, 37, 40, 43, 36, 39, 42, 8, 7, 6, 5, 4, 3, 2, 1, 0];
const ROT_A_LETTER = [5, 1, 0, 2, 4, 3]; // by old face index: U->B R->R F->U D->F L->L B->D
const ROT_A_BACK = [2, 1, 3, 5, 4, 0];   // by new face index: U->F R->R F->D D->B L->L B->U
const ROT_B_SRC = [11, 14, 17, 10, 13, 16, 9, 12, 15, 29, 32, 35, 28, 31, 34, 27, 30, 33, 20, 23, 26, 19, 22, 25, 18, 21, 24, 38, 41, 44, 37, 40, 43, 36, 39, 42, 2, 5, 8, 1, 4, 7, 0, 3, 6, 51, 48, 45, 52, 49, 46, 53, 50, 47];
const ROT_B_LETTER = [4, 0, 2, 1, 3, 5]; // U->L R->U F->F D->R L->D B->B
const ROT_B_BACK = [1, 3, 2, 4, 0, 5];   // U->R R->D F->F D->L L->U B->B

function relabelFacelets(s, src, letter) {
  let out = '';
  for (let i = 0; i < 54; i++) out += FACES[letter[FACES.indexOf(s[src[i]])]];
  return out;
}
function relabelState(s, src, letter) {
  const relabeled = fromFacelets(relabelFacelets(toFacelets(s), src, letter));
  if (relabeled === null) throw new Error('relabeling produced no cube');
  return relabeled;
}
function remapMoves(moves, back) {
  return moves.map((m) => back[(m / 3) | 0] * 3 + (m % 3));
}

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------
// Phase 1: twist (3^7), flip (2^11), slice (C(12,4) = 495).
// Phase 2: corner permutation (8!), edge permutation of the 8 U/D edges (8!),
// slice-edge permutation (4!).
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= 4; k++) {
    if (k === 0) BINOM[n][k] = 1;
    else if (k > n) BINOM[n][k] = 0;
    else BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function twistOf(co) {
  let v = 0;
  for (let i = 6; i >= 0; i--) v = v * 3 + co[i];
  return v;
}
function flipOf(eo) {
  let v = 0;
  for (let i = 10; i >= 0; i--) v = v * 2 + eo[i];
  return v;
}
function sliceOf(ep) {
  // Rank of the combination of the 4 slots holding slice edges (values 8..11),
  // counted down from 494 so the solved slice (slots 8,9,10,11) is coordinate 0.
  let rank = 0, seen = 0;
  for (let slot = 0; slot < 12; slot++) {
    if (ep[slot] >= 8) { rank += BINOM[slot][seen + 1]; seen++; }
  }
  return 494 - rank;
}
function unrankSlice(v) {
  const rank = 494 - v;
  const slots = [];
  let r = rank;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (BINOM[p + 1][k] <= r) p++;
    slots.push(p); r -= BINOM[p][k];
  }
  return slots.sort((a, b) => a - b);
}
function permIndex(perm) {
  // Lehmer code of a permutation of 0..n-1.
  let idx = 0;
  for (let i = 0; i < perm.length; i++) {
    let smaller = 0;
    for (let j = i + 1; j < perm.length; j++) if (perm[j] < perm[i]) smaller++;
    idx += smaller * FACT[perm.length - 1 - i];
  }
  return idx;
}
function unpermIndex(idx, n) {
  const pool = [];
  for (let i = 0; i < n; i++) pool.push(i);
  const perm = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    perm[i] = pool.splice(q, 1)[0];
    idx -= q * f;
  }
  return perm;
}
const cpermOf = (cp) => permIndex(cp);
const eperm8Of = (ep) => permIndex(ep.slice(0, 8));
const spermOf = (ep) => permIndex(ep.slice(8).map((v) => v - 8));

// ---------------------------------------------------------------------------
// Tables (built once, lazily, deterministically)
// ---------------------------------------------------------------------------
let T = null;
function buildTables() {
  if (T) return T;
  // Coordinate move tables, computed from the cubie moves.
  const twMv = [], flMv = [], slMv = [];
  for (let m = 0; m < 18; m++) {
    const tw = new Uint16Array(2187), fl = new Uint16Array(2048), sl = new Uint16Array(495);
    for (let v = 0; v < 2187; v++) {
      const co = new Array(8).fill(0);
      let x = v, sum = 0;
      for (let i = 0; i < 7; i++) { co[i] = x % 3; sum += co[i]; x = (x / 3) | 0; }
      co[7] = (3 - (sum % 3)) % 3;
      const s = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co, ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) };
      applyMove(s, m);
      tw[v] = twistOf(s.co);
    }
    for (let v = 0; v < 2048; v++) {
      const eo = new Array(12).fill(0);
      let sum = 0;
      for (let i = 0; i < 11; i++) { eo[i] = (v >> i) & 1; sum += eo[i]; }
      eo[11] = sum % 2;
      const s = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo };
      applyMove(s, m);
      fl[v] = flipOf(s.eo);
    }
    for (let v = 0; v < 495; v++) {
      const slots = unrankSlice(v);
      const ep = new Array(12);
      let a = 0, b = 8;
      for (let slot = 0; slot < 12; slot++) ep[slot] = slots.includes(slot) ? b++ : a++;
      const s = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep, eo: new Array(12).fill(0) };
      applyMove(s, m);
      sl[v] = sliceOf(s.ep);
    }
    twMv.push(tw); flMv.push(fl); slMv.push(sl);
  }
  // Phase-2 move tables. Phase-2 moves: U, U2, U', D, D2, D', R2, L2, F2, B2.
  const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
  const cpMv = [], e8Mv = [], spMv = [];
  for (const m of P2) {
    const cpT = new Uint16Array(40320), e8T = new Uint16Array(40320), spT = new Uint16Array(24);
    for (let v = 0; v < 40320; v++) {
      const cp = unpermIndex(v, 8);
      const s = { cp, co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) };
      applyMove(s, m);
      cpT[v] = cpermOf(s.cp);
    }
    for (let v = 0; v < 40320; v++) {
      const p8 = unpermIndex(v, 8);
      const ep = p8.concat([8, 9, 10, 11]);
      const s = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep, eo: new Array(12).fill(0) };
      applyMove(s, m);
      e8T[v] = eperm8Of(s.ep);
    }
    for (let v = 0; v < 24; v++) {
      const sp = unpermIndex(v, 4).map((x) => x + 8);
      const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(sp);
      const s = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep, eo: new Array(12).fill(0) };
      applyMove(s, m);
      spT[v] = spermOf(s.ep);
    }
    cpMv.push(cpT); e8Mv.push(e8T); spMv.push(spT);
  }
  // Pruning tables by breadth-first search from the solved coordinate.
  const bfs = (moveTables, size, nMoves) => {
    const dist = new Int8Array(size).fill(-1);
    const queue = new Int32Array(size);
    dist[0] = 0;
    let head = 0, tail = 1;
    while (head < tail) {
      const cur = queue[head++];
      const d = dist[cur];
      for (let m = 0; m < nMoves; m++) {
        const nxt = moveTables[m][cur];
        if (dist[nxt] < 0) { dist[nxt] = d + 1; queue[tail++] = nxt; }
      }
    }
    return dist;
  };
  const pT = bfs(twMv, 2187, 18);
  const pF = bfs(flMv, 2048, 18);
  const pS = bfs(slMv, 495, 18);
  const pCP = bfs(cpMv, 40320, 10);
  const pE8 = bfs(e8Mv, 40320, 10);
  const pSP = bfs(spMv, 24, 10);
  // Combined tables: (twist, slice) and (flip, slice) for phase 1;
  // (corner perm, slice perm) and (edge perm, slice perm) for phase 2.
  const bfsCombined = (moveA, moveB, sizeA, sizeB, nMoves) => {
    const size = sizeA * sizeB;
    const dist = new Int8Array(size).fill(-1);
    const queue = new Int32Array(size);
    dist[0] = 0;
    let head = 0, tail = 1;
    while (head < tail) {
      const cur = queue[head++];
      const a = (cur / sizeB) | 0, b = cur % sizeB;
      const d = dist[cur];
      for (let m = 0; m < nMoves; m++) {
        const nxt = moveA[m][a] * sizeB + moveB[m][b];
        if (dist[nxt] < 0) { dist[nxt] = d + 1; queue[tail++] = nxt; }
      }
    }
    return dist;
  };
  const pTS = bfsCombined(twMv, slMv, 2187, 495, 18);
  const pFS = bfsCombined(flMv, slMv, 2048, 495, 18);
  const pCPS = bfsCombined(cpMv, spMv, 40320, 24, 10);
  const pE8S = bfsCombined(e8Mv, spMv, 40320, 24, 10);
  T = { twMv, flMv, slMv, cpMv, e8Mv, spMv, pT, pF, pS, pCP, pE8, pSP, pTS, pFS, pCPS, pE8S, P2 };
  return T;
}

const h1 = (tw, fl, sl) => {
  const t = T;
  let h = t.pT[tw];
  if (t.pF[fl] > h) h = t.pF[fl];
  if (t.pS[sl] > h) h = t.pS[sl];
  const ts = t.pTS[tw * 495 + sl];
  if (ts > h) h = ts;
  const fs = t.pFS[fl * 495 + sl];
  if (fs > h) h = fs;
  return h;
};
const h2 = (cp, e8, sp) => {
  const t = T;
  let h = t.pCP[cp];
  if (t.pE8[e8] > h) h = t.pE8[e8];
  if (t.pSP[sp] > h) h = t.pSP[sp];
  const cs = t.pCPS[cp * 24 + sp];
  if (cs > h) h = cs;
  const es = t.pE8S[e8 * 24 + sp];
  if (es > h) h = es;
  return h;
};

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------
// One shared node budget per cube; the counter is the only cutoff, so two runs
// of the same input take the same path and write the same bytes. Budgets are
// plain objects (no accessors) so the per-node check stays cheap.
function makeBudget(total) { return { used: 0, total }; }

// Phase-1 depth-first search. Finds move sequences of exactly maxDepth that
// land in H, in batches of up to 20, most promising first inside a batch
// (smallest phase-2 lower bound). `onBatch(batch)` is called per batch and
// returns true to stop the search. Each solution carries the phase-2
// coordinates of the state it reaches (replayed from `start`).
function searchPhase1(start, maxDepth, vb, onBatch) {
  const tw0 = twistOf(start.co), fl0 = flipOf(start.eo), sl0 = sliceOf(start.ep);
  const stack = new Array(maxDepth);
  let stopped = false;
  let batch = [];
  const flush = () => {
    if (batch.length === 0) return false;
    batch.sort((a, c) => h2(a.cp, a.e8, a.sp) - h2(c.cp, c.e8, c.sp));
    const stop = onBatch(batch);
    batch = [];
    return stop;
  };
  const dfs = (depth, tw, fl, sl, lastFace) => {
    if (stopped) return;
    if (++vb.used > vb.total) { stopped = true; return; }
    const h = h1(tw, fl, sl);
    if (depth + h > maxDepth) return;
    if (h === 0) return; // a shorter phase-1 solution: found at its own depth
    if (depth === maxDepth) return;
    for (let m = 0; m < 18; m++) {
      const face = FACE_OF(m);
      if (face === lastFace) continue;
      if (OPPOSITE[face] === lastFace && face < lastFace) continue;
      stack[depth] = m;
      if (depth + 1 === maxDepth) {
        // Leaf: land in H only.
        const ntw = T.twMv[m][tw], nfl = T.flMv[m][fl], nsl = T.slMv[m][sl];
        if (ntw === 0 && nfl === 0 && nsl === 0) {
          const moves = stack.slice(0, maxDepth);
          const s = cloneState(start);
          applyMoves(s, moves);
          batch.push({ moves, cp: cpermOf(s.cp), e8: eperm8Of(s.ep), sp: spermOf(s.ep) });
          if (batch.length >= 20) { if (flush()) { stopped = true; return; } }
        }
      } else {
        dfs(depth + 1, T.twMv[m][tw], T.flMv[m][fl], T.slMv[m][sl], face);
        if (stopped) return;
      }
    }
  };
  dfs(0, tw0, fl0, sl0, -1);
  if (!stopped) flush();
  return !stopped;
}

// Phase-2 depth-first search for a solution of exactly maxDepth moves, under a
// node cap of its own: a phase-1 solution whose phase 2 needs more than the cap
// is abandoned in favour of the next phase-1 solution. Returns
// { moves, used } with moves null when nothing was found within the cap.
function searchPhase2(cp0, e80, sp0, maxDepth, cap) {
  const stack = new Array(maxDepth);
  let found = null, stopped = false, used = 0;
  const dfs = (depth, cp, e8, sp, lastFace) => {
    if (found || stopped) return;
    if (++used > cap) { stopped = true; return; }
    const h = h2(cp, e8, sp);
    if (depth + h > maxDepth) return;
    if (h === 0) return; // found at its own depth
    if (depth === maxDepth) return;
    for (let k = 0; k < 10; k++) {
      const m = T.P2[k];
      const face = FACE_OF(m);
      if (face === lastFace) continue;
      if (OPPOSITE[face] === lastFace && face < lastFace) continue;
      stack[depth] = m;
      if (depth + 1 === maxDepth) {
        if (T.cpMv[k][cp] === 0 && T.e8Mv[k][e8] === 0 && T.spMv[k][sp] === 0) {
          found = stack.slice(0, maxDepth);
          return;
        }
      } else {
        dfs(depth + 1, T.cpMv[k][cp], T.e8Mv[k][e8], T.spMv[k][sp], face);
        if (found || stopped) return;
      }
    }
  };
  dfs(0, cp0, e80, sp0, -1);
  return { moves: found, used };
}

// Solves one view of a cube. bestLen is the length to beat (starts at 23: any
// solution of at most 22 moves counts at first, then only strictly shorter).
// Always returns { moves, len, used }; moves is null when nothing was found.
// `st` (optional) collects run statistics.
function solveView(start, shared, viewCap, st) {
  buildTables();
  const vb = { used: 0, total: viewCap };
  if (isSolved(start)) return { moves: [], len: 0, used: 0 };
  const h0 = h1(twistOf(start.co), flipOf(start.eo), sliceOf(start.ep));
  let best = null, bestLen = 23;
  const seen = new Set();
  // Tries phase 2 for one phase-1 solution. Returns true when the view is done
  // (a 15-move solution, or the view's node budget spent).
  const tryPhase2 = (p1, d1) => {
    const key = p1.cp * 40320 * 24 + p1.e8 * 24 + p1.sp;
    if (seen.has(key)) return false;
    seen.add(key);
    const lb = h2(p1.cp, p1.e8, p1.sp);
    if (d1 + lb >= bestLen) return false;
    if (lb === 0) { // phase 1 alone solved it
      best = p1.moves;
      bestLen = best.length;
      return bestLen <= 15;
    }
    const limit = Math.min(bestLen - d1 - 1, 12);
    // A generous cap while no solution exists yet (the first answer must land);
    // a tight cap once one exists, so the budget goes to many candidates.
    const cap = best ? 60000 : 300000;
    for (let d2 = lb; d2 <= limit; d2++) {
      if (vb.used >= vb.total) return true;
      const r = searchPhase2(p1.cp, p1.e8, p1.sp, d2, cap);
      vb.used += r.used;
      if (st) st.p2nodes += r.used;
      if (r.moves) {
        best = p1.moves.concat(r.moves);
        bestLen = best.length;
        if (st) st.p2found++;
        return bestLen <= 15;
      }
      if (vb.used >= vb.total) return true;
    }
    return false;
  };
  for (let d1 = h0; d1 <= 12; d1++) {
    if (vb.used >= vb.total) break;
    if (d1 >= bestLen) break; // phase 1 alone already too long
    if (d1 === 0 && h0 === 0) {
      // Already in H: the empty phase-1 solution.
      if (st) st.p1found++;
      if (tryPhase2({ moves: [], cp: cpermOf(start.cp), e8: eperm8Of(start.ep), sp: spermOf(start.ep) }, 0)) break;
      continue;
    }
    let tried = 0;
    // Depth 12 holds the most phase-1 solutions and the best tails, so it gets
    // the largest share of the examination budget; shallow depths rarely improve.
    const triedCap = d1 <= 10 ? 200 : d1 === 11 ? 300 : 900;
    const onBatch = (batch) => {
      for (const p1 of batch) {
        tried++;
        if (st) st.p1found++;
        if (tryPhase2(p1, d1)) return true;
        if (tried >= triedCap) return true;
        if (vb.used >= vb.total) return true;
      }
      return false;
    };
    searchPhase1(start, d1, vb, onBatch);
    if (bestLen <= 15) break;
  }
  shared.used += vb.used;
  return best ? { moves: best, len: bestLen, used: vb.used } : { moves: null, len: null, used: vb.used };
}

// Solves a cube from all six views (three axes, cube and inverse), under one
// node budget shared across the views. Returns the shortest move list found.
// `st` (optional) collects run statistics.
export function solveCube(start, totalBudget = 15000000, st) {
  buildTables();
  const budget = makeBudget(totalBudget);
  const viewCap = Math.ceil(totalBudget / 6);
  let best = null, bestLen = 23;
  const rotStates = [
    { relabel: [ROT_A_SRC, ROT_A_LETTER], back: ROT_A_BACK },
    { relabel: [ROT_B_SRC, ROT_B_LETTER], back: ROT_B_BACK },
  ];
  const viewList = [{ state: start, back: null, inv: false }];
  for (const r of rotStates) {
    viewList.push({ state: relabelState(start, r.relabel[0], r.relabel[1]), back: r.back, inv: false });
  }
  for (const base of viewList) {
    for (const inv of [false, true]) {
      if (budget.used >= budget.total) break;
      if (bestLen <= 15) break;
      const state = inv ? invertState(base.state) : base.state;
      const viewStart = budget.used;
      const res = solveView(state, budget, viewCap, st);
      if (st) st.views.push({ len: res.len, nodes: budget.used - viewStart });
      if (!res.moves) continue;
      let mv = res.moves;
      if (inv) mv = invertMoves(mv);
      if (base.back) mv = remapMoves(mv, base.back);
      if (res.len < bestLen) { best = mv; bestLen = res.len; }
      if (bestLen <= 15) break;
    }
    if (bestLen <= 15) break;
  }
  if (st) { st.nodes = budget.used; st.bestLen = bestLen; }
  return best;
}
