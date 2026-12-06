// Six-axis two-phase Rubik's Cube solver: answers every instance of a set.
// Reads /input/<id>/cube.txt, writes /output/<id>/solution.txt.
// Local run on the practice set:
//   mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromFacelets, solveCube, moveName, applyMoves, cloneState, isSolved } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  let text = '\n';
  try {
    const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const moves = solveCube(cube);
    if (moves === null) throw new Error(`${id}: no solution found`);
    const check = cloneState(cube);
    applyMoves(check, moves);
    if (!isSolved(check)) throw new Error(`${id}: solution does not solve the cube`);
    text = moves.map(moveName).join(' ') + '\n';
  } catch (e) {
    // A failed instance still gets a well-formed (empty) answer so the rest of
    // the set is scored; the failure is visible as 0 points for that instance.
    text = '\n';
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), text);
}
