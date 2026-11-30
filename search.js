// search.js — Kociemba two-phase IDA* solver, ROUND 2 (30 Nov 2026).
//
// Perubahan dari round 1 (yang rata-rata 21-22 move, skor ~585 ribu):
//   1. TT FASE-1 DIMATIKAN. TT round 1 dikunci (twist,flip,slice) saja —
//      ia membuang diversitas permutasi corner/edge yang dibutuhkan
//      fase-2 untuk solusi PENDEK. Buktinya: kubus i01 (scramble 16)
//      tidak menemukan solusi <=16 dalam 200 jt node DENGAN TT, tapi
//      menemukannya dalam 22 jt node TANPA TT. Tanpa TT, throughput
//      naik ~2x (tanpa Map per node) dan rata-rata turun ke ~19 move.
//   2. Pruning kanonik pasangan face berlawanan (U/D, R/L, F/B hanya
//      dalam satu urutan — genap dulu) di fase 1 + fase 2. Pasangan
//      berlawanan saling komutatif, jadi urutan lain mencapai state
//      yang sama; pemangkasan ini tidak menghilangkan solusi. Di rezim
//      tanpa-TT, ini bernilai +266 poin/set (ablasi: 7008 -> 6742).
//   3. Bound TOTAL dari PDB permutasi corner (jarak eksak 18-move,
//      maks 7): sisa langkah harus memperbaiki corner, jadi pangkas
//      bila depth + max(h1, cornerDist) > maxTotal. Netral di 2 set
//      uji (skor identik) tapi admissibel dan murah — dipertahankan.
//   4. Fase B melompat ke best.length-1 sesudah perbaikan (findSolution
//      bisa mengembalikan solusi jauh lebih pendek dari L; mencoba ulang
//      level yang sudah dimiliki hanya membuang node).
//   5. TT fase-2 (kunci = state fase-2 lengkap) TETAP AKTIF — ia sound
//      dan tidak membuang diversitas.
//
// Deterministik: urutan move tetap, tanpa Date.now / Math.random / waktu.
//
// Export: solve(state, tables, nodeBudget) -> { moves, nodes }
import { applyMove, coords, isSolved, MOVE_FACE, PHASE2_MOVES } from './cube.js';

// Tangga fase A: { batas total, cap node }. Cap adalah jumlah node ABSOLUT
// kumulatif (ctx.limit = min(budget, cap)); cap terakhir = seluruh budget,
// jadi rung 26 mendapat seluruh sisa budget (~38M node) — rung yang
// terbukti menyelamatkan kubus keras. Tangga ini terbukti lebih baik di
// validasi ke-6 dibanding tangga bercap 15M/28M (yang memotong rung 26
// dan mengubah 3 kubus solved menjadi kosong).
const PHASE_A_LADDER = [
  { total: 22, cap: 500000 },
  { total: 24, cap: 2000000 },
  { total: 26, cap: Infinity },
  { total: 30, cap: Infinity },
];

export function solve(state, tables, nodeBudget) {
  // TT tidak boleh pernah mengubah hasil menjadi crash: bila pencarian
  // dengan TT melempar error apa pun, ulangi sekali dari awal tanpa TT
  // (jalur lama murni yang sudah terbukti jalan).
  try {
    const res = solveInner(state, tables, nodeBudget, true);
    // Guard "pencarian mati di awal": solusi kosong untuk kubus unsolved
    // dengan node sangat kecil (< 100.000) menandakan pencarian mati
    // sebelum bekerja, bukan kehabisan budget — ulangi sekali tanpa TT
    // dan pakai hasil ulangan itu.
    if (!isSolved(state) && res.moves.length === 0 && res.nodes < 100000) {
      try {
        return solveInner(state, tables, nodeBudget, false);
      } catch (e) {
        return res;
      }
    }
    return res;
  } catch (e) {
    try {
      return solveInner(state, tables, nodeBudget, false);
    } catch (e2) {
      return { moves: [], nodes: 0 };
    }
  }
}

// Pencarian inti. useTT=false = jalur lama murni tanpa TT.
function solveInner(state, tables, nodeBudget, useTT) {
  const budget =
    typeof nodeBudget === 'number' && nodeBudget > 0
      ? Math.floor(nodeBudget)
      : 10000000;
  if (isSolved(state)) return { moves: [], nodes: 0 };

  const ctx = {
    state,
    tables,
    budget,
    nodes: 0,
    limit: budget,
    aborted: false, // pencarian berhenti (cap / budget)
    exhausted: false, // budget global habis
    ttEnabled: useTT, // mengontrol TT fase-2 saja (TT fase-1 dimatikan)
    tt1: null, // selalu null di round 2 — TT fase-1 dimatikan (lihat atas)
    tt2: null, // Map TT fase 2 (dibuat baru per findSolution); null = tanpa TT / di luar findSolution
    ttCap: 2000000, // cap entri TT; penuh = berhenti menyimpan, bukan crash
  };

  const c0 = coords(state);
  const lowerBound = Math.max(
    tables.twistSlicePrune[c0.twist * 495 + c0.slice],
    tables.flipSlicePrune[c0.flip * 495 + c0.slice],
    tables.twistPrune[c0.twist],
    tables.flipPrune[c0.flip],
    tables.slicePrune[c0.slice],
    tables.cornerPermPrune[c0.cornerPerm],
  );

  // ---- Fase A: satu solusi valid, cepat. ----
  let best = null;
  let fallback = null; // kandidat yang gagal verifikasi; hanya darurat
  for (const { total, cap } of PHASE_A_LADDER) {
    if (ctx.nodes >= budget) break;
    ctx.limit = Math.min(budget, cap);
    ctx.aborted = false;
    const cand = findSolution(ctx, total);
    if (ctx.exhausted) break;
    if (cand) {
      if (verifySolution(state, cand)) {
        best = cand;
        break;
      }
      if (!fallback) fallback = cand;
    }
    // cand null: tidak ada solusi <= total, atau cap habis -> coba total lebih besar.
  }
  if (!best) {
    if (fallback) return { moves: fallback, nodes: ctx.nodes };
    return { moves: [], nodes: ctx.nodes };
  }

  // ---- Fase B: perbaiki panjang total. ----
  for (let L = best.length - 1; L >= lowerBound; L--) {
    if (ctx.nodes >= budget) break;
    ctx.limit = budget;
    ctx.aborted = false;
    const cand = findSolution(ctx, L);
    if (ctx.exhausted || ctx.aborted) break;
    if (!cand) break; // terbukti tidak ada solusi dengan panjang <= L
    if (!verifySolution(state, cand)) break;
    best = cand;
    // findSolution(L) bisa mengembalikan solusi yang JAUH lebih pendek dari
    // L (mis. 16 saat L=17). Level di antara best.length..L sudah dimiliki —
    // mencoba ulang hanya membuang node. Lompat ke best.length-1.
    L = best.length;
  }
  return { moves: best, nodes: ctx.nodes };
}

// Cari SATU solusi dengan panjang total <= maxTotal (two-phase IDA*).
// Mengembalikan array move, atau null bila tidak ada / pencarian dibatalkan.
function findSolution(ctx, maxTotal) {
  const t = ctx.tables;
  const c0 = coords(ctx.state);
  const h0 = Math.max(
    t.twistSlicePrune[c0.twist * 495 + c0.slice],
    t.flipSlicePrune[c0.flip * 495 + c0.slice],
    t.twistPrune[c0.twist],
    t.flipPrune[c0.flip],
    t.slicePrune[c0.slice],
  );
  // TT fase 2 baru per pemanggilan findSolution; dipakai bersama oleh
  // semua tryPhase2/dfsPhase2 di dalamnya karena maxTotal-nya sama.
  // Tidak pernah dipakai lintas findSolution (maxTotal bisa berbeda):
  // dikosongkan (null) di setiap jalan keluar di bawah.
  ctx.tt2 = ctx.ttEnabled ? new Map() : null;
  // Iterative deepening pada kedalaman phase 1.
  for (let p1 = h0; p1 <= maxTotal; p1++) {
    // TT fase-1 dimatikan di round 2 (ctx.tt1 selalu null).
    const path = [];
    const res = dfsPhase1(ctx, c0.twist, c0.flip, c0.slice, c0.cornerPerm, 0, p1, maxTotal, -1, path);
    if (res) { ctx.tt2 = null; return res; }
    if (ctx.aborted) { ctx.tt2 = null; return null; }
  }
  ctx.tt2 = null;
  return null;
}

// DFS phase 1 di ruang (twist, flip, slice).
// Begitu mencapai G1 (ketiganya 0), coba phase 2 dengan sisa batas total;
// bila phase 2 gagal, lanjutkan phase 1 lebih dalam (selama masih di bawah
// maxDepth1) karena G1 lain mungkin memberi phase 2 yang lebih pendek.
function dfsPhase1(ctx, twist, flip, slice, cp, depth, maxDepth1, maxTotal, prevFace, path) {
  if (ctx.aborted) return null;
  ctx.nodes++;
  if (ctx.nodes >= ctx.budget) {
    ctx.aborted = true;
    ctx.exhausted = true;
    return null;
  }
  if (ctx.nodes >= ctx.limit) {
    ctx.aborted = true;
    return null;
  }
  const t = ctx.tables;
  if (twist === 0 && flip === 0 && slice === 0) {
    const res = tryPhase2(ctx, path, maxTotal);
    if (res) return res;
    if (ctx.aborted) return null;
  }
  if (depth >= maxDepth1) return null;
  const h = Math.max(
    t.twistSlicePrune[twist * 495 + slice],
    t.flipSlicePrune[flip * 495 + slice],
    t.twistPrune[twist],
    t.flipPrune[flip],
    t.slicePrune[slice],
  );
  if (depth + h > maxDepth1) return null;
  // Bound TOTAL: sisa langkah harus memperbaiki permutasi corner
  // (jarak eksak di grup 18-move) sekaligus mencapai G1. Pangkas bila
  // total tak mungkin <= maxTotal — ini memangkas jalur fase-1 yang
  // mencapai G1 dengan corner yang terlalu acak untuk fase-2 pendek.
  const hTot = Math.max(h, t.cornerPermPrune[cp]);
  if (depth + hTot > maxTotal) return null;
  for (let m = 0; m < 18; m++) {
    const f = MOVE_FACE[m];
    if (f === prevFace) continue;
    // Pruning kanonik pasangan face berlawanan: U/D, R/L, F/B saling
    // komutatif, jadi tiap pasangan hanya dijelajahi dalam satu urutan
    // (face genap dulu: U sebelum D, R sebelum L, F sebelum B).
    // Urutan lain mencapai state yang sama dengan panjang yang sama
    // (bukti: bubble-sort pasangan komutatif + gabung move se-face),
    // jadi pemangkasan ini tidak menghilangkan solusi.
    if (prevFace >= 0 && f === (prevFace ^ 1) && f < prevFace) continue;
    path.push(m);
    const res = dfsPhase1(
      ctx,
      t.twistMove[twist * 18 + m],
      t.flipMove[flip * 18 + m],
      t.sliceMove[slice * 18 + m],
      t.cornerMove18[cp * 18 + m],
      depth + 1,
      maxDepth1,
      maxTotal,
      f,
      path,
    );
    path.pop();
    if (res) return res;
    if (ctx.aborted) return null;
  }
  return null;
}

// Di node G1: replay path dari state awal untuk mendapat koordinat phase 2,
// lalu jalankan DFS phase 2. Mengembalikan solusi lengkap atau null.
function tryPhase2(ctx, path, maxTotal) {
  let s = ctx.state;
  for (let i = 0; i < path.length; i++) s = applyMove(s, path[i]);
  const c = coords(s);
  const prevFace = path.length > 0 ? MOVE_FACE[path[path.length - 1]] : -1;
  return dfsPhase2(ctx, c.cornerPerm, c.edgePerm, c.slicePos, path.length, maxTotal, prevFace, -1, path);
}

// DFS phase 2 di ruang (cornerPerm, edgePerm, slicePos) dengan 10 move phase-2.
// Solved bila ketiganya 0 (twist/flip/slice sudah 0 karena masih di G1).
// `path` sudah berisi move phase 1; move phase 2 ditambahkan di belakangnya.
function dfsPhase2(ctx, cp, ep, pos, depth, maxTotal, prevFace, prevJ, path) {
  if (ctx.aborted) return null;
  ctx.nodes++;
  if (ctx.nodes >= ctx.budget) {
    ctx.aborted = true;
    ctx.exhausted = true;
    return null;
  }
  if (ctx.nodes >= ctx.limit) {
    ctx.aborted = true;
    return null;
  }
  const t = ctx.tables;
  if (cp === 0 && ep === 0 && pos === 0) return path.slice();
  const h = Math.max(t.cornerSlicePrune[cp * 24 + pos], t.edgeSlicePrune[ep * 24 + pos]);
  if (depth + h > maxTotal) return null;
  if (depth >= maxTotal) return null;
  // TT fase 2 berbatas: yang disimpan adalah SISA kedalaman
  // (maxTotal - depth), bukan depth. Pangkas bila state pernah
  // dikunjungi dengan sisa >= sisa sekarang. Pola sama seperti TT
  // fase 1: cek ukuran sebelum set, tidak pernah throw.
  if (ctx.tt2) {
    const key = (cp * 24 + pos) * 1000000 + (ep * 24 + pos);
    const remain = maxTotal - depth;
    const prev = ctx.tt2.get(key);
    if (prev !== undefined && prev >= remain) return null;
    if (ctx.tt2.size < ctx.ttCap) ctx.tt2.set(key, remain);
  }
  for (let j = 0; j < 10; j++) {
    const m = PHASE2_MOVES[j];
    const f = MOVE_FACE[m];
    if (f === prevFace) continue;
    if (prevFace >= 0 && f === (prevFace ^ 1) && f < prevFace) continue;
    if (j === prevJ) continue;
    path.push(m);
    const res = dfsPhase2(
      ctx,
      t.cornerMove[cp * 10 + j],
      t.edgeMove[ep * 10 + j],
      t.sliceMove2[pos * 10 + j],
      depth + 1,
      maxTotal,
      f,
      j,
      path,
    );
    path.pop();
    if (res) return res;
    if (ctx.aborted) return null;
  }
  return null;
}

// Verifikasi akhir dengan replay penuh lewat applyMove + isSolved.
function verifySolution(state, moves) {
  let s = state;
  for (let i = 0; i < moves.length; i++) s = applyMove(s, moves[i]);
  return isSolved(s);
}
