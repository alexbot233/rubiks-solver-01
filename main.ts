import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Deterministic node-budgeted driver: no wall clock, no env randomness.
const FIRST_PASS_NODES = 3_000_000;
const TOTAL_DEEPEN_NODES = 100_000_000;
const MIN_CHUNK = 10_000_000;
const MAX_CHUNK = 25_000_000;
const MAX_NODES_PER_TARGET = 40_000_000; // bail a depth if it ate this many nodes without improvement

type Entry = { id: string; cube: Cube; moves: number[]; nodesUsed: number; exhaustedAt: number; targetNodes: number };

function writeSolution(id: string, moves: number[]): void {
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}

function gainWeight(m: number): number {
  const par = 15;
  const share = (x: number) => {
    const r = x <= 0 ? 1 : Math.min(1, par / x);
    return r * r;
  };
  return (share(m - 1) - share(m)) * 1_000_000 + m;
}

initTables();

const ids = readdirSync(I).sort();
const entries: Entry[] = [];

for (const id of ids) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let r = solve(cube, { maxLength: 22, nodes: FIRST_PASS_NODES, first: true });
  if (r.moves === null) r = solve(cube, { maxLength: 24, nodes: FIRST_PASS_NODES * 10, first: true });
  if (r.moves === null) throw new Error(`${id}: no solution found`);
  entries.push({ id, cube, moves: r.moves, nodesUsed: r.nodes, exhaustedAt: 999, targetNodes: 0 });
  writeSolution(id, r.moves);
}

let remaining = TOTAL_DEEPEN_NODES;

while (remaining > 0) {
  const active = entries.filter((e) => e.moves.length - 1 < e.exhaustedAt && e.moves.length > 0);
  if (active.length === 0) break;

  const weights = active.map((e) => gainWeight(e.moves.length));
  const totalW = weights.reduce((a, b) => a + b, 0) || 1;
  const roundBudget = Math.min(remaining, Math.max(MIN_CHUNK * active.length, Math.floor(TOTAL_DEEPEN_NODES / 3)));

  let spentThisRound = 0;
  for (let ai = 0; ai < active.length; ai++) {
    const e = active[ai];
    if (remaining <= 0) break;
    const share = Math.max(MIN_CHUNK, Math.min(MAX_CHUNK, Math.floor((roundBudget * weights[ai]) / totalW)));
    const chunk = Math.min(share, remaining);
    if (chunk <= 0) continue;
    remaining -= chunk;
    spentThisRound += chunk;

    const targetLen = e.moves.length - 1;
    if (targetLen < 0) { e.exhaustedAt = 0; continue; }
    if (e.targetNodes >= MAX_NODES_PER_TARGET) { e.exhaustedAt = targetLen; continue; }
    const cap = Math.min(chunk, MAX_NODES_PER_TARGET - e.targetNodes);
    if (cap <= 0) { e.exhaustedAt = targetLen; continue; }
    const r = solve(e.cube, { maxLength: targetLen, nodes: cap, first: false });
    e.nodesUsed += r.nodes;
    e.targetNodes += r.nodes;
    if (r.moves !== null && r.moves.length < e.moves.length) {
      e.moves = r.moves;
      e.targetNodes = 0;
      writeSolution(e.id, e.moves);
    } else if (r.nodes < cap) {
      e.exhaustedAt = targetLen;
      e.targetNodes = 0;
    }
  }
  if (spentThisRound === 0) break;
}

for (const e of entries) writeSolution(e.id, e.moves);
