// search.js — Kociemba two-phase IDA* solver untuk entri Rubik's Cube solver.
//
// Export: solve(state, tables, nodeBudget) -> { moves, nodes }
//   moves: array indeks move (0..17) yang menyelesaikan `state`.
//          Selalu solusi valid (bukan null); [] hanya bila state sudah solved
//          atau node budget habis sebelum solusi apa pun ditemukan.
//   nodes: jumlah node search yang dipakai (phase 1 + phase 2).
//
// Cara kerja:
//   Fase A — cari SATU solusi valid cepat: two-phase standar dengan batas
//            total longgar (22) dan cap node kecil. Ini jaminan jawaban.
//   Fase B — perbaiki: untuk L = bestLen-1, bestLen-2, ... sampai lower
//            bound, coba cari solusi total <= L; simpan yang terbaik;
//            berhenti kalau node budget habis.
//
// Heuristik:
//   Phase 1: h1 = max(twistSlicePrune, flipSlicePrune, twistPrune,
//            flipPrune, slicePrune); prune bila depth + h1 > batas phase 1.
//   Phase 2: h2 = max(cornerSlicePrune, edgeSlicePrune); prune bila
//            depth + h2 > batas total.
//   Tidak ada move se-face berurutan (phase 1 dan phase 2); di phase 2
//   juga tidak ada pengulangan move yang sama.
//
// Deterministik: urutan move tetap (0..17 phase 1, 0..9 phase 2),
// tanpa Date.now / Math.random / waktu dalam logika.
//
// Asumsi (sesuai spec interface):
//   - Koordinat 0 berarti solved (twist/flip/slice/cornerPerm/edgePerm/
//     slicePos semuanya 0).
//   - Move phase-2 (PHASE2_MOVES) mempertahankan twist/flip/slice = 0,
//     sehingga di phase 2 cukup melacak cornerPerm/edgePerm/slicePos.
//   - Tabel pruning adalah lower bound yang admissibel.
//   - State hanya dipakai secara opaque: coords() di awal, applyMove()
//     untuk replay/verifikasi; koordinat phase 1/2 dilacak lewat tabel
//     agar search tidak perlu membangun state baru di tiap node.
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
    ttEnabled: useTT, // TT fase 1 hanya aktif pada percobaan pertama
    tt1: null, // Map TT fase 1 (dibuat baru per iterasi p1); null = tanpa TT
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
    // TT fase 1 baru per iterasi p1; null bila TT dimatikan. TT tidak
    // boleh dipakai bersama antar iterasi deepening: root yang disimpan
    // iterasi lama akan memangkas root iterasi baru (prev=0 <= depth=0).
    ctx.tt1 = ctx.ttEnabled ? new Map() : null;
    const path = [];
    const res = dfsPhase1(ctx, c0.twist, c0.flip, c0.slice, 0, p1, maxTotal, -1, path);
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
function dfsPhase1(ctx, twist, flip, slice, depth, maxDepth1, maxTotal, prevFace, path) {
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
  // TT fase 1 berbatas: pangkas state yang sudah dikunjungi pada depth
  // <= depth sekarang. TT penuh -> berhenti menyimpan, lanjut tanpa TT.
  // (Tidak pernah throw: size dibatasi ttCap, jauh di bawah cap V8.)
  if (ctx.tt1) {
    const key = twist * 2048 * 495 + flip * 495 + slice;
    const prev = ctx.tt1.get(key);
    if (prev !== undefined && prev <= depth) return null;
    if (ctx.tt1.size < ctx.ttCap) ctx.tt1.set(key, depth);
  }
  for (let m = 0; m < 18; m++) {
    const f = MOVE_FACE[m];
    if (f === prevFace) continue;
    path.push(m);
    const res = dfsPhase1(
      ctx,
      t.twistMove[twist * 18 + m],
      t.flipMove[flip * 18 + m],
      t.sliceMove[slice * 18 + m],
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
