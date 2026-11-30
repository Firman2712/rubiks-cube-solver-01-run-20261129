// Rubik's Cube solver — entrypoint (main.ts)
// Plain JavaScript syntax inside a .ts file (no TypeScript annotations),
// so Node 22 type stripping runs it directly with `node main.ts`.
//
// Flow: read 10 facelet cubes from /input/<id>/cube.txt, build the
// pruning tables once, solve each cube with a fixed node budget, and
// write the move sequence to /output/<id>/solution.txt.
// Fully deterministic: no clock, no Math.random, no env reads.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseFacelet, MOVE_NAMES } from './cube.js';
import { buildTables } from './tables.js';
import { solve } from './search.js';

// Node budget per cube for the IDA* search. Tune here if needed.
const NODE_BUDGET_PER_CUBE = 50000000; // round 2: TT fase-1 dimatikan -> throughput ~2x, budget naik 40M -> 50M

const IDS = [
  'i001', 'i002', 'i003', 'i004', 'i005',
  'i006', 'i007', 'i008', 'i009', 'i010',
];

// True when the cubie state is the solved state:
// every corner/edge in its home slot with zero orientation.
function isSolved(state) {
  for (let i = 0; i < 8; i++) {
    if (state.cp[i] !== i || state.co[i] !== 0) return false;
  }
  for (let i = 0; i < 12; i++) {
    if (state.ep[i] !== i || state.eo[i] !== 0) return false;
  }
  return true;
}

// Solve one cube id. Always writes its output file, even on error,
// so a single bad instance can never abort the other nine.
function solveOne(id, tables) {
  const inputPath = `/input/${id}/cube.txt`;
  const outputDir = `/output/${id}`;
  const outputPath = `${outputDir}/solution.txt`;
  let solution = '';

  try {
    const facelets = readFileSync(inputPath, 'utf8').trim();
    const state = parseFacelet(facelets);
    const result = solve(state, tables, NODE_BUDGET_PER_CUBE);
    const moves = result && Array.isArray(result.moves) ? result.moves : [];

    if (moves.length === 0 && !isSolved(state)) {
      // Should never happen: solve() guarantees a valid solution.
      // Log loudly and keep the (empty) best-effort output.
      console.error(`[${id}] WARNING: solve returned no moves for an unsolved cube`);
    }

    solution = moves.map((m) => MOVE_NAMES[m]).join(' ');
  } catch (err) {
    console.error(`[${id}] ERROR: ${err.message}`);
    // Best effort: still write the (empty) output file below.
  }

  mkdirSync(outputDir, { recursive: true });
  writeFileSync(outputPath, solution ? solution + '\n' : '', 'utf8');
  console.log(`[${id}] -> ${outputPath}: ${solution || '(empty)'}`);
}

function main() {
  // Tables are built once and shared by all ten cubes.
  const tables = buildTables();

  for (const id of IDS) {
    solveOne(id, tables);
  }

  console.log('Done: 10 solutions written.');
}

main();
