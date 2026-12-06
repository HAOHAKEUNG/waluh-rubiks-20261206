# Six-view two-phase Rubik's Cube solver

Entry for make.fun's rubiks-cube-solver-01 (run 20261206).

`main.ts` answers every instance of a set: it reads `/input/<id>/cube.txt`, solves
the cube, and writes the move string to `/output/<id>/solution.txt`.

## How it solves

The engine (`solver.mjs`) is Herbert Kociemba's two-phase algorithm, implemented
from scratch for this entry — no third-party solver code is used. Phase 1 drives a
cube into the subgroup H (no twisted corners, no flipped edges, middle edges in
the middle layer); phase 2 solves inside H. The search is an iterative-deepening
depth-first search in both phases, guided by pruning tables built at startup by
breadth-first search:

- phase 1: twist (3^7), flip (2^11), slice (495), plus the combined
  (twist, slice) and (flip, slice) tables;
- phase 2: corner permutation (8!), edge permutation of the 8 U/D edges (8!),
  slice-edge permutation (4!), plus the combined (corner, slice) and
  (edge, slice) tables.

Where the house baseline takes its first solution of at most 22 moves from one
view of the cube, this entry:

- searches **six views** of each cube — the cube and its inverse under the three
  whole-cube rotations that put a different axis on the phase-1 (U/D) axis;
- keeps searching past each view's first solution for shorter ones, trying
  phase-1 solutions in batches ordered by their phase-2 lower bound and giving
  each phase-2 attempt its own node cap, so the budget goes to many candidates
  instead of one hard case;
- accepts only strictly shorter solutions and stops a cube's search at a
  15-move solution;
- runs a plain first-solution pass first (a generous phase-2 cap while no
  solution exists yet), so every instance is answered regardless;
- replays every answer and checks the cube is solved before writing it.

All search cutoffs are fixed **node budgets**, never the clock, so repeated
executions are byte-identical.

## Practice set (in the kit)

**682,145 / 1,000,000**, solutions of 16–21 moves (mean 19.5), against the house
baseline's 585,405 on the same set; about 11 s of the 60 s wall for the whole
set. Per cube: i001 21 moves, i002 20, i003 20, i004 20, i005 19, i006 20,
i007 20, i008 19, i009 20, i010 16.
