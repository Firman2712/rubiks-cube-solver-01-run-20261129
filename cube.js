// cube.js — Model kubus Rubik 3x3 (model cubie, konvensi Kociemba).
// Modul 1 dari 4 untuk entri make.fun rubiks-cube-solver-01
// (rubiks-cube-solver-01-run-20261129). Plain JavaScript, ESM, tanpa dependensi.
//
// Konvensi:
// - Move 0-17: U,U',U2,D,D',D2,R,R',R2,L,L',L2,F,F',F2,B,B',B2.
// - Face: 0=U, 1=D, 2=R, 3=L, 4=F, 5=B.
// - Corner 0-7: URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB.
//   Edge 0-11: UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR. Slice edge: 8-11.
// - State: {cp, co, ep, eo} (Uint8Array). cp[i] = corner di posisi i,
//   co[i] = orientasi corner (0 bila warna U/D ada di face U/D).
//   ep/eo analog untuk edge; orientasi edge 0 bila warna referensi cubie
//   (U/D untuk edge 0-7, F/B untuk edge 8-11) ada di facelet primer
//   posisi itu (face U/D untuk posisi 0-7, face F/B untuk posisi 8-11).
// - Facelet (Kociemba): U 0-8, R 9-17, F 18-26, D 27-35, L 36-44, B 45-53.

export const MOVE_NAMES = ["U", "U'", "U2", "D", "D'", "D2", "R", "R'", "R2", "L", "L'", "L2", "F", "F'", "F2", "B", "B'", "B2"];
export const MOVE_FACE = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];
export const PHASE2_MOVES = [0, 1, 2, 3, 4, 5, 8, 11, 14, 17];

// Facelet tiap posisi corner: [facelet U/D, facelet ke-2, facelet ke-3].
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
// Warna tiap corner (indeks face): [warna U/D, warna ke-2, warna ke-3].
const CORNER_COLOR = [
  [0, 2, 4], [0, 4, 3], [0, 3, 5], [0, 5, 2],
  [1, 4, 2], [1, 3, 4], [1, 5, 3], [1, 2, 5],
];
// Facelet tiap posisi edge: [facelet primer, facelet sekunder].
// Primer = face U/D untuk posisi 0-7, face F/B untuk posisi 8-11.
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
// Warna tiap edge: [warna referensi, warna ke-2].
// Referensi = U/D untuk edge 0-7, F/B untuk edge 8-11.
const EDGE_COLOR = [
  [0, 2], [0, 4], [0, 3], [0, 5],
  [1, 2], [1, 4], [1, 3], [1, 5],
  [4, 2], [4, 3], [5, 3], [5, 2],
];
const FACE_LETTERS = "UDRLFB";

// ---- Tabel move cubie untuk 6 putaran face (searah jarum jam) ----
// Cara baca: cubie di posisi TABEL[i] pindah ke posisi i; orientasi baru
// di posisi i = orientasi lama cubie itu + delta orientasi TABEL[i].
// Tabel ini adalah tabel standar Kociemba; kebenarannya diverifikasi
// melawan simulator 54-facelet geometris independen di /tmp
// (lihat /tmp/cube-report.md). Urutan face tabel dasar: U, D, R, L, F, B.
const CP_BASE = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const CO_BASE = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const EP_BASE = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const EO_BASE = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

// Komposisi move: terapkan a dulu, lalu b. Hasilnya tabel move gabungan.
function composeMove(a, b) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const s = b.cp[i];
    cp[i] = a.cp[s];
    co[i] = (a.co[s] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const s = b.ep[i];
    ep[i] = a.ep[s];
    eo[i] = (a.eo[s] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// Turunkan 18 move dari 6 tabel dasar: X, X' = X^3, X2 = X^2.
// Indeks move = 3 * face + (0: X, 1: X', 2: X2), face 0=U..5=B.
const CP = [];
const CO = [];
const EP = [];
const EO = [];
for (let f = 0; f < 6; f++) {
  const base = { cp: CP_BASE[f], co: CO_BASE[f], ep: EP_BASE[f], eo: EO_BASE[f] };
  const sq = composeMove(base, base);
  const cb = composeMove(sq, base);
  const derived = [base, cb, sq]; // X, X', X2
  for (let k = 0; k < 3; k++) {
    CP.push(derived[k].cp);
    CO.push(derived[k].co);
    EP.push(derived[k].ep);
    EO.push(derived[k].eo);
  }
}

// ---- State ----

// Buat state dari array biasa atau Uint8Array (disalin, tidak dibagikan).
export function makeState({ cp, co, ep, eo }) {
  return {
    cp: Uint8Array.from(cp),
    co: Uint8Array.from(co),
    ep: Uint8Array.from(ep),
    eo: Uint8Array.from(eo),
  };
}

// Terapkan move m (indeks 0-17) ke state; mengembalikan state BARU,
// input tidak dimutasi.
export function applyMove(s, m) {
  const cpm = CP[m];
  const com = CO[m];
  const epm = EP[m];
  const eom = EO[m];
  const cp = new Uint8Array(8);
  const co = new Uint8Array(8);
  const ep = new Uint8Array(12);
  const eo = new Uint8Array(12);
  for (let i = 0; i < 8; i++) {
    const src = cpm[i];
    cp[i] = s.cp[src];
    co[i] = (s.co[src] + com[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const src = epm[i];
    ep[i] = s.ep[src];
    eo[i] = (s.eo[src] + eom[i]) % 2;
  }
  return { cp, co, ep, eo };
}

export function isSolved(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

// ---- Facelet <-> cubie ----

// Cari corner dari tiga warna faceletnya (urutan tidak penting).
function findCorner(a, b, c) {
  for (let k = 0; k < 8; k++) {
    const cc = CORNER_COLOR[k];
    if ((cc[0] === a || cc[0] === b || cc[0] === c) &&
        (cc[1] === a || cc[1] === b || cc[1] === c) &&
        (cc[2] === a || cc[2] === b || cc[2] === c)) return k;
  }
  return -1;
}

// Cari edge dari dua warna faceletnya.
function findEdge(a, b) {
  for (let k = 0; k < 12; k++) {
    const ec = EDGE_COLOR[k];
    if ((ec[0] === a && ec[1] === b) || (ec[0] === b && ec[1] === a)) return k;
  }
  return -1;
}

// String 54 huruf (U/D/F/B/L/R) -> state cubie.
export function parseFacelet(str) {
  if (typeof str !== "string" || str.length !== 54) {
    throw new Error("parseFacelet: string harus 54 huruf");
  }
  const f = new Uint8Array(54);
  const count = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 54; i++) {
    const idx = FACE_LETTERS.indexOf(str[i]);
    if (idx < 0) throw new Error("parseFacelet: huruf tidak dikenal: " + str[i]);
    f[i] = idx;
    count[idx]++;
  }
  for (let k = 0; k < 6; k++) {
    if (count[k] !== 9) throw new Error("parseFacelet: tiap warna harus muncul 9 kali");
  }
  const cp = new Uint8Array(8);
  const co = new Uint8Array(8);
  const ep = new Uint8Array(12);
  const eo = new Uint8Array(12);
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELET[i];
    const c = findCorner(f[fl[0]], f[fl[1]], f[fl[2]]);
    if (c < 0) throw new Error("parseFacelet: corner tidak valid di posisi " + i);
    cp[i] = c;
    // Orientasi corner = indeks facelet yang memegang warna U/D.
    let ori = -1;
    for (let j = 0; j < 3; j++) {
      if (f[fl[j]] === 0 || f[fl[j]] === 1) { ori = j; break; }
    }
    if (ori < 0) throw new Error("parseFacelet: orientasi corner tidak valid di posisi " + i);
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELET[i];
    const c = findEdge(f[fl[0]], f[fl[1]]);
    if (c < 0) throw new Error("parseFacelet: edge tidak valid di posisi " + i);
    ep[i] = c;
    // Orientasi edge 0 bila warna referensi cubie ada di facelet primer.
    eo[i] = (f[fl[0]] === EDGE_COLOR[c][0]) ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

// State cubie -> string 54 huruf (kebalikan parseFacelet).
export function faceletString(s) {
  const f = new Array(54);
  // Center: facelet i milik blok floor(i/9) (urutan blok U,R,F,D,L,B);
  // peta blok -> nomor face (0=U,1=D,2=R,3=L,4=F,5=B).
  const BLOCK_FACE = [0, 2, 4, 1, 3, 5];
  for (let i = 0; i < 54; i++) f[i] = BLOCK_FACE[Math.floor(i / 9)];
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELET[i];
    const cc = CORNER_COLOR[s.cp[i]];
    const o = s.co[i];
    for (let j = 0; j < 3; j++) f[fl[j]] = cc[(j - o + 3) % 3];
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELET[i];
    const ec = EDGE_COLOR[s.ep[i]];
    const o = s.eo[i];
    for (let j = 0; j < 2; j++) f[fl[j]] = ec[(j - o + 2) % 2];
  }
  let out = "";
  for (let i = 0; i < 54; i++) out += FACE_LETTERS[f[i]];
  return out;
}

// ---- Koordinat (dua fase Kociemba) ----
// Basis yang dipakai (konsisten internal; encode/decode saling invers):
// - twist: base-3 dari co[0..6]; co[7] dari jumlah mod 3 (0-2186).
// - flip: base-2 dari eo[0..10]; eo[11] dari paritas (0-2047).
// - slice: ranking kombinatorial posisi 4 slice edge di 12 slot (0-494),
//   dengan posisi dicerminkan (11-p) supaya solved = 0 (konvensi Kociemba).
// - cornerPerm / edgePerm / slicePos: factorial number system / Lehmer code.

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function binom(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

export function encodeTwist(co) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}

export function decodeTwist(t) {
  const co = new Uint8Array(8);
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    co[i] = t % 3;
    sum += co[i];
    t = (t - co[i]) / 3;
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}

export function encodeFlip(eo) {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}

export function decodeFlip(f) {
  const eo = new Uint8Array(12);
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    eo[i] = f % 2;
    sum += eo[i];
    f = (f - eo[i]) / 2;
  }
  eo[11] = sum % 2;
  return eo;
}

export function encodeSlice(ep) {
  const pos = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) pos.push(p);
  // Cerminkan posisi (11-p) lalu ranking kombinatorial standar,
  // sehingga solved (slice di 8,9,10,11) = 0.
  return binom(11 - pos[3], 1) + binom(11 - pos[2], 2) + binom(11 - pos[1], 3) + binom(11 - pos[0], 4);
}

export function decodeSlice(s) {
  const t = [0, 0, 0, 0];
  let rem = s;
  for (let k = 3; k >= 0; k--) {
    let n = k;
    while (binom(n + 1, k + 1) <= rem) n++;
    t[k] = n;
    rem -= binom(n, k + 1);
  }
  return [11 - t[3], 11 - t[2], 11 - t[1], 11 - t[0]];
}

function encodePerm(arr) {
  const n = arr.length;
  let p = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    p += c * FACT[n - 1 - i];
  }
  return p;
}

function decodePerm(p, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const arr = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = Math.floor(p / f);
    p %= f;
    arr[i] = avail.splice(idx, 1)[0];
  }
  return arr;
}

export function encodeCornerPerm(cp) {
  return encodePerm(cp);
}

export function decodeCornerPerm(p) {
  return Uint8Array.from(decodePerm(p, 8));
}

// ep8: 8 edge non-slice (0-7) dalam urutan posisi kemunculannya.
export function encodeEdgePerm(ep8) {
  return encodePerm(ep8);
}

export function decodeEdgePerm(p) {
  return decodePerm(p, 8);
}

// arr4: 4 slice edge (nilai 0-3 = edge 8-11) dalam urutan kemunculannya.
export function encodeSlicePos(arr4) {
  return encodePerm(arr4);
}

export function decodeSlicePos(pos) {
  return decodePerm(pos, 4);
}

// Semua koordinat dua fase dari sebuah state.
export function coords(s) {
  const nonSlice = [];
  const sliceOrder = [];
  for (let p = 0; p < 12; p++) {
    if (s.ep[p] < 8) nonSlice.push(s.ep[p]);
    else sliceOrder.push(s.ep[p] - 8);
  }
  return {
    twist: encodeTwist(s.co),
    flip: encodeFlip(s.eo),
    slice: encodeSlice(s.ep),
    cornerPerm: encodeCornerPerm(s.cp),
    edgePerm: encodeEdgePerm(nonSlice),
    slicePos: encodeSlicePos(sliceOrder),
  };
}
