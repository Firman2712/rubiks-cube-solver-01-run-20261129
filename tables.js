// tables.js — move tables & pruning tables untuk Rubik's Cube solver (two-phase).
//
// Modul ini HANYA memakai interface publik cube.js (lihat import di bawah):
// applyMove / makeState / decode* / encode* / PHASE2_MOVES.
// Semua tabel dibangun sekali oleh buildTables() — deterministik, tanpa RNG.
//
// Konvensi indeks (sesuai spec interface):
//   twistMove[twist*18+m], flipMove[flip*18+m], sliceMove[slice*18+m]  (m = 0..17)
//   cornerMove[cp*10+j], edgeMove[ep*10+j], sliceMove2[pos*10+j]       (j = 0..9,
//     move = PHASE2_MOVES[j])
//   cornerSlicePrune[cp*24+slicePos], edgeSlicePrune[ep*24+slicePos]
//   twistSlicePrune[twist*495+slice], flipSlicePrune[flip*495+slice]
//     (tabel gabungan fase-1, jarak eksak pasangan)

import {
  applyMove,
  makeState,
  decodeTwist,
  decodeFlip,
  decodeSlice,
  decodeCornerPerm,
  decodeEdgePerm,
  decodeSlicePos,
  encodeTwist,
  encodeFlip,
  encodeSlice,
  encodeCornerPerm,
  encodeEdgePerm,
  encodeSlicePos,
  PHASE2_MOVES,
} from './cube.js';

export { PHASE2_MOVES };

// ---- Ukuran koordinat -------------------------------------------------------
const N_TWIST = 2187; // 3^7
const N_FLIP = 2048; // 2^11
const N_SLICE = 495; // C(12,4)
const N_PERM = 40320; // 8!
const N_SLICEPOS = 24; // 4!
const N_MOVES = 18; // semua move
const N_MOVES2 = 10; // move phase-2

// ---- Komponen state identitas ----------------------------------------------
const ID_CP = [0, 1, 2, 3, 4, 5, 6, 7];
const ID_EP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const ZERO_CO = [0, 0, 0, 0, 0, 0, 0, 0];
const ZERO_EO = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const SLICE_EDGES = [8, 9, 10, 11]; // edge slice: FR, FL, BL, BR

// ---- Move tables ------------------------------------------------------------
// Pola umum: decode koordinat -> susun state -> applyMove -> encode hasil.

function buildTwistMove() {
  const table = new Uint16Array(N_TWIST * N_MOVES);
  for (let twist = 0; twist < N_TWIST; twist++) {
    const co = decodeTwist(twist);
    const st = makeState({ cp: [...ID_CP], co, ep: [...ID_EP], eo: [...ZERO_EO] });
    const base = twist * N_MOVES;
    for (let m = 0; m < N_MOVES; m++) {
      table[base + m] = encodeTwist(applyMove(st, m).co);
    }
  }
  return table;
}

function buildFlipMove() {
  const table = new Uint16Array(N_FLIP * N_MOVES);
  for (let flip = 0; flip < N_FLIP; flip++) {
    const eo = decodeFlip(flip);
    const st = makeState({ cp: [...ID_CP], co: [...ZERO_CO], ep: [...ID_EP], eo });
    const base = flip * N_MOVES;
    for (let m = 0; m < N_MOVES; m++) {
      table[base + m] = encodeFlip(applyMove(st, m).eo);
    }
  }
  return table;
}

function buildSliceMove() {
  const table = new Uint16Array(N_SLICE * N_MOVES);
  for (let slice = 0; slice < N_SLICE; slice++) {
    const pos = decodeSlice(slice); // array 4 posisi edge slice
    // Susun ep yang valid: edge slice di posisinya, edge 0..7 di sisa posisi.
    const ep = new Array(12);
    let e = 0;
    for (let i = 0; i < 12; i++) {
      const k = pos.indexOf(i);
      ep[i] = k >= 0 ? SLICE_EDGES[k] : e++;
    }
    const st = makeState({ cp: [...ID_CP], co: [...ZERO_CO], ep, eo: [...ZERO_EO] });
    const base = slice * N_MOVES;
    for (let m = 0; m < N_MOVES; m++) {
      table[base + m] = encodeSlice(applyMove(st, m).ep);
    }
  }
  return table;
}

function buildCornerMove() {
  const table = new Uint16Array(N_PERM * N_MOVES2);
  for (let p = 0; p < N_PERM; p++) {
    const cp = decodeCornerPerm(p);
    // State phase-2-valid: slice di tempatnya, orientasi nol.
    const st = makeState({ cp, co: [...ZERO_CO], ep: [...ID_EP], eo: [...ZERO_EO] });
    const base = p * N_MOVES2;
    for (let j = 0; j < N_MOVES2; j++) {
      table[base + j] = encodeCornerPerm(applyMove(st, PHASE2_MOVES[j]).cp);
    }
  }
  return table;
}

function buildEdgeMove() {
  const table = new Uint16Array(N_PERM * N_MOVES2);
  for (let p = 0; p < N_PERM; p++) {
    const ep8 = decodeEdgePerm(p); // array 8 edge non-slice
    const ep = [...ep8, ...SLICE_EDGES];
    const st = makeState({ cp: [...ID_CP], co: [...ZERO_CO], ep, eo: [...ZERO_EO] });
    const base = p * N_MOVES2;
    for (let j = 0; j < N_MOVES2; j++) {
      const epAfter = applyMove(st, PHASE2_MOVES[j]).ep;
      table[base + j] = encodeEdgePerm(Array.from(epAfter).filter((e) => e < 8));
    }
  }
  return table;
}

function buildSliceMove2() {
  const table = new Uint8Array(N_SLICEPOS * N_MOVES2);
  for (let pos = 0; pos < N_SLICEPOS; pos++) {
    const arr = decodeSlicePos(pos); // array 4 edge slice, urutan posisi slice
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, arr[0] + 8, arr[1] + 8, arr[2] + 8, arr[3] + 8];
    const st = makeState({ cp: [...ID_CP], co: [...ZERO_CO], ep, eo: [...ZERO_EO] });
    const base = pos * N_MOVES2;
    for (let j = 0; j < N_MOVES2; j++) {
      const epAfter2 = applyMove(st, PHASE2_MOVES[j]).ep;
      table[base + j] = encodeSlicePos(Array.from(epAfter2).filter((e) => e >= 8).map((e) => e - 8));
    }
  }
  return table;
}

// ---- Corner-perm PDB (bound total, bukan hanya fase-1) -----------------------
// cornerMove18[cp*18+m]: permutasi corner sesudah move m (18 move penuh).
// cornerPermPrune[cp]: jarak eksak (BFS, 18 move) untuk mengembalikan
// permutasi corner ke identitas — lower bound yang admissibel untuk
// TOTAL sisa langkah dari node mana pun (sisa langkah harus memperbaiki
// permutasi corner). Dibangun sekali; 40320 state, murah.
function buildCornerMove18() {
  const table = new Uint16Array(N_PERM * N_MOVES);
  for (let p = 0; p < N_PERM; p++) {
    const cp = decodeCornerPerm(p);
    const st = makeState({ cp, co: [...ZERO_CO], ep: [...ID_EP], eo: [...ZERO_EO] });
    const base = p * N_MOVES;
    for (let m = 0; m < N_MOVES; m++) {
      table[base + m] = encodeCornerPerm(applyMove(st, m).cp);
    }
  }
  return table;
}

// ---- Pruning tables (BFS) ---------------------------------------------------
// BFS dari koordinat solved (0). Urutan move tetap -> hasil deterministik.
// next(s, m) mengembalikan koordinat tetangga; dist 255 = belum dikunjungi.

function bfs(size, nMoves, next) {
  const dist = new Uint8Array(size);
  dist.fill(255);
  dist[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s];
    for (let m = 0; m < nMoves; m++) {
      const ns = next(s, m);
      if (dist[ns] === 255) {
        dist[ns] = d + 1;
        queue[tail++] = ns;
      }
    }
  }
  return dist;
}

function checkComplete(name, dist) {
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] === 255) {
      throw new Error(`pruning table ${name} tidak lengkap (state ${i} tak terjangkau)`);
    }
  }
}

// BFS pasangan gabungan fase-1: state = a * N_SLICE + slice, dengan a = twist
// (2187) atau flip (2048). Jarak eksak dari (a, slice) ke (0, 0) dalam 18 move
// fase-1, memakai move table yang sudah dibangun (twistMove/flipMove +
// sliceMove). Decode dilakukan sekali per state yang dikeluarkan dari antrean,
// bukan sekali per move — itu yang membuat BFS ~1 juta state ini tetap cepat.
function bfsPair(moveA, nA, sliceMove) {
  const size = nA * N_SLICE;
  const dist = new Uint8Array(size);
  dist.fill(255);
  dist[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s];
    const a = (s / N_SLICE) | 0;
    const sl = s % N_SLICE;
    const baseA = a * N_MOVES;
    const baseS = sl * N_MOVES;
    for (let m = 0; m < N_MOVES; m++) {
      const ns = moveA[baseA + m] * N_SLICE + sliceMove[baseS + m];
      if (dist[ns] === 255) {
        dist[ns] = d + 1;
        queue[tail++] = ns;
      }
    }
  }
  return dist;
}

// ---- Entry point ------------------------------------------------------------

export function buildTables() {
  const twistMove = buildTwistMove();
  const flipMove = buildFlipMove();
  const sliceMove = buildSliceMove();
  const cornerMove = buildCornerMove();
  const edgeMove = buildEdgeMove();
  const sliceMove2 = buildSliceMove2();

  const twistPrune = bfs(N_TWIST, N_MOVES, (s, m) => twistMove[s * N_MOVES + m]);
  const flipPrune = bfs(N_FLIP, N_MOVES, (s, m) => flipMove[s * N_MOVES + m]);
  const slicePrune = bfs(N_SLICE, N_MOVES, (s, m) => sliceMove[s * N_MOVES + m]);

  // Tabel gabungan fase-1 (Kociemba): jarak eksak pasangan (twist, slice)
  // dan (flip, slice). Dibangun SETELAH move table di atas, memakai move
  // table yang sudah ada — bukan applyMove.
  const twistSlicePrune = bfsPair(twistMove, N_TWIST, sliceMove);
  const flipSlicePrune = bfsPair(flipMove, N_FLIP, sliceMove);

  const cornerMove18 = buildCornerMove18();
  const cornerPermPrune = bfs(N_PERM, N_MOVES, (s, m) => cornerMove18[s * N_MOVES + m]);

  const cornerSlicePrune = bfs(N_PERM * N_SLICEPOS, N_MOVES2, (s, j) => {
    const cp = (s / N_SLICEPOS) | 0;
    const pos = s % N_SLICEPOS;
    return cornerMove[cp * N_MOVES2 + j] * N_SLICEPOS + sliceMove2[pos * N_MOVES2 + j];
  });
  const edgeSlicePrune = bfs(N_PERM * N_SLICEPOS, N_MOVES2, (s, j) => {
    const ep = (s / N_SLICEPOS) | 0;
    const pos = s % N_SLICEPOS;
    return edgeMove[ep * N_MOVES2 + j] * N_SLICEPOS + sliceMove2[pos * N_MOVES2 + j];
  });

  checkComplete('twistPrune', twistPrune);
  checkComplete('flipPrune', flipPrune);
  checkComplete('slicePrune', slicePrune);
  checkComplete('twistSlicePrune', twistSlicePrune);
  checkComplete('flipSlicePrune', flipSlicePrune);
  checkComplete('cornerPermPrune', cornerPermPrune);
  checkComplete('cornerSlicePrune', cornerSlicePrune);
  checkComplete('edgeSlicePrune', edgeSlicePrune);

  return {
    twistMove,
    flipMove,
    sliceMove,
    cornerMove,
    edgeMove,
    sliceMove2,
    cornerMove18,
    cornerPermPrune,
    twistPrune,
    flipPrune,
    slicePrune,
    twistSlicePrune,
    flipSlicePrune,
    cornerSlicePrune,
    edgeSlicePrune,
  };
}
