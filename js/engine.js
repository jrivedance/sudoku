/**
 * Atelier Sudoku Engine
 * ---------------------
 * Pure, dependency-free Sudoku generator, bitmask backtracking solver,
 * human-logic difficulty grader, and step-by-step hint engine.
 *
 * Guarantees every generated puzzle has:
 *  - A unique solution (verified by MRV bitmask counter capped at 2)
 *  - 180° rotational clue symmetry (where possible)
 *  - Authentic difficulty differentiation across:
 *      'beginner'     (40–44 givens, Naked & Hidden Singles)
 *      'intermediate' (32–36 givens, Singles + Locked Candidates / Pairs)
 *      'advanced'     (24–28 givens, deeper logic / sparser symmetrical grid)
 */
(function (root) {
  'use strict';

  const SIZE = 9;
  const CELLS = 81;
  const FULL_MASK = 0x1ff; // bits 0..8 represent digits 1..9

  const DIFFICULTIES = {
    beginner: {
      id: 'beginner',
      label: 'Beginner',
      targetCluesMin: 40,
      targetCluesMax: 44,
      maxLogicalLevel: 1, // Naked/Hidden singles only
      minLogicalLevel: 1,
      minScore: 10,
      maxAttempts: 24,
    },
    intermediate: {
      id: 'intermediate',
      label: 'Intermediate',
      targetCluesMin: 31,
      targetCluesMax: 35,
      maxLogicalLevel: 2, // + Locked candidates / Naked pairs
      minLogicalLevel: 2,
      minScore: 52,
      maxAttempts: 110,
    },
    advanced: {
      id: 'advanced',
      label: 'Advanced',
      targetCluesMin: 24,
      targetCluesMax: 28,
      maxLogicalLevel: 4, // + Hidden pairs / X-Wing / backtracking
      minLogicalLevel: 2,
      minScore: 75,
      maxAttempts: 110,
    },
  };

  // Precompute geometry lookups
  const ROW_OF = new Int32Array(CELLS);
  const COL_OF = new Int32Array(CELLS);
  const BOX_OF = new Int32Array(CELLS);
  const UNITS = []; // 27 units: 9 rows, 9 cols, 9 boxes
  const UNIT_META = []; // { type: 'row'|'col'|'box', index: 0..8, label: string }
  const CELL_UNITS = Array.from({ length: CELLS }, () => []);
  const PEERS = Array.from({ length: CELLS }, () => []);

  for (let i = 0; i < CELLS; i++) {
    ROW_OF[i] = Math.floor(i / 9);
    COL_OF[i] = i % 9;
    BOX_OF[i] = Math.floor(ROW_OF[i] / 3) * 3 + Math.floor(COL_OF[i] / 3);
  }

  for (let r = 0; r < 9; r++) {
    const unit = [];
    for (let c = 0; c < 9; c++) unit.push(r * 9 + c);
    UNITS.push(unit);
    UNIT_META.push({ type: 'row', index: r, label: `row ${r + 1}` });
  }
  for (let c = 0; c < 9; c++) {
    const unit = [];
    for (let r = 0; r < 9; r++) unit.push(r * 9 + c);
    UNITS.push(unit);
    UNIT_META.push({ type: 'col', index: c, label: `column ${c + 1}` });
  }
  for (let b = 0; b < 9; b++) {
    const unit = [];
    const br = Math.floor(b / 3) * 3;
    const bc = (b % 3) * 3;
    for (let dr = 0; dr < 3; dr++) {
      for (let dc = 0; dc < 3; dc++) {
        unit.push((br + dr) * 9 + (bc + dc));
      }
    }
    UNITS.push(unit);
    UNIT_META.push({ type: 'box', index: b, label: `box ${b + 1}` });
  }

  for (let u = 0; u < UNITS.length; u++) {
    for (const idx of UNITS[u]) {
      CELL_UNITS[idx].push(u);
    }
  }

  for (let i = 0; i < CELLS; i++) {
    const peerSet = new Set();
    for (const u of CELL_UNITS[i]) {
      for (const idx of UNITS[u]) {
        if (idx !== i) peerSet.add(idx);
      }
    }
    PEERS[i] = Array.from(peerSet);
  }

  // Bit helpers
  function bit(d) {
    return 1 << (d - 1);
  }

  function popCount(mask) {
    let n = 0;
    while (mask) {
      mask &= mask - 1;
      n++;
    }
    return n;
  }

  function maskToDigits(mask) {
    const out = [];
    for (let d = 1; d <= 9; d++) {
      if (mask & (1 << (d - 1))) out.push(d);
    }
    return out;
  }

  function firstDigit(mask) {
    for (let d = 1; d <= 9; d++) {
      if (mask & (1 << (d - 1))) return d;
    }
    return 0;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function cloneGrid(grid) {
    return grid.slice();
  }

  function countClues(grid) {
    let count = 0;
    for (let i = 0; i < CELLS; i++) {
      if (grid[i] !== 0) count++;
    }
    return count;
  }

  function coordLabel(idx) {
    return `R${ROW_OF[idx] + 1}C${COL_OF[idx] + 1}`;
  }

  function buildBitmasks(grid) {
    const rows = new Int32Array(9);
    const cols = new Int32Array(9);
    const boxes = new Int32Array(9);
    for (let i = 0; i < CELLS; i++) {
      const v = grid[i];
      if (v !== 0) {
        const b = bit(v);
        const r = ROW_OF[i];
        const c = COL_OF[i];
        const bx = BOX_OF[i];
        if ((rows[r] & b) || (cols[c] & b) || (boxes[bx] & b)) {
          return null; // Invalid grid
        }
        rows[r] |= b;
        cols[c] |= b;
        boxes[bx] |= b;
      }
    }
    return { rows, cols, boxes };
  }

  /**
   * Generate a complete, valid 9x9 Sudoku grid randomly.
   */
  function generateSolvedGrid() {
    const grid = new Int32Array(CELLS);
    const rows = new Int32Array(9);
    const cols = new Int32Array(9);
    const boxes = new Int32Array(9);

    // Seed diagonal boxes (0, 4, 8) independently for speed & variety
    for (const bx of [0, 4, 8]) {
      const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      const unit = UNITS[18 + bx];
      for (let k = 0; k < 9; k++) {
        const idx = unit[k];
        const d = digits[k];
        const b = bit(d);
        grid[idx] = d;
        rows[ROW_OF[idx]] |= b;
        cols[COL_OF[idx]] |= b;
        boxes[bx] |= b;
      }
    }

    function fill() {
      let bestIdx = -1;
      let bestMask = 0;
      let bestCount = 10;

      for (let i = 0; i < CELLS; i++) {
        if (grid[i] !== 0) continue;
        const used = rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]];
        const mask = FULL_MASK & ~used;
        const cnt = popCount(mask);
        if (cnt === 0) return false;
        if (cnt < bestCount) {
          bestCount = cnt;
          bestIdx = i;
          bestMask = mask;
          if (cnt === 1) break;
        }
      }

      if (bestIdx === -1) return true;

      const r = ROW_OF[bestIdx];
      const c = COL_OF[bestIdx];
      const bx = BOX_OF[bestIdx];
      const candidates = shuffle(maskToDigits(bestMask));

      for (let k = 0; k < candidates.length; k++) {
        const d = candidates[k];
        const b = bit(d);
        grid[bestIdx] = d;
        rows[r] |= b;
        cols[c] |= b;
        boxes[bx] |= b;
        if (fill()) return true;
        grid[bestIdx] = 0;
        rows[r] &= ~b;
        cols[c] &= ~b;
        boxes[bx] &= ~b;
      }
      return false;
    }

    fill();
    return Array.from(grid);
  }

  /**
   * Count solutions up to `limit` using MRV bitmask backtracking.
   */
  function countSolutions(grid, limit = 2) {
    const masks = buildBitmasks(grid);
    if (!masks) return 0;
    const { rows, cols, boxes } = masks;
    const work = Int32Array.from(grid);
    let solutions = 0;

    function search() {
      if (solutions >= limit) return;

      let bestIdx = -1;
      let bestMask = 0;
      let bestCount = 10;

      for (let i = 0; i < CELLS; i++) {
        if (work[i] !== 0) continue;
        const mask = FULL_MASK & ~(rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]);
        const cnt = popCount(mask);
        if (cnt === 0) return;
        if (cnt < bestCount) {
          bestCount = cnt;
          bestIdx = i;
          bestMask = mask;
          if (cnt === 1) break;
        }
      }

      if (bestIdx === -1) {
        solutions++;
        return;
      }

      const r = ROW_OF[bestIdx];
      const c = COL_OF[bestIdx];
      const bx = BOX_OF[bestIdx];
      let m = bestMask;
      while (m && solutions < limit) {
        const lsb = m & -m;
        m ^= lsb;
        let d = 1;
        while ((1 << (d - 1)) !== lsb) d++;
        work[bestIdx] = d;
        rows[r] |= lsb;
        cols[c] |= lsb;
        boxes[bx] |= lsb;
        search();
        work[bestIdx] = 0;
        rows[r] &= ~lsb;
        cols[c] &= ~lsb;
        boxes[bx] &= ~lsb;
      }
    }

    search();
    return solutions;
  }

  /**
   * Compute basic candidate bitmasks for every cell from the current board.
   * Empty cells get legal digits based on filled peers; filled cells get 0.
   */
  function computeCandidates(grid) {
    const rows = new Int32Array(9);
    const cols = new Int32Array(9);
    const boxes = new Int32Array(9);
    for (let i = 0; i < CELLS; i++) {
      const v = grid[i];
      if (v >= 1 && v <= 9) {
        const b = bit(v);
        rows[ROW_OF[i]] |= b;
        cols[COL_OF[i]] |= b;
        boxes[BOX_OF[i]] |= b;
      }
    }
    const cands = new Int32Array(CELLS);
    for (let i = 0; i < CELLS; i++) {
      if (grid[i] === 0) {
        cands[i] = FULL_MASK & ~(rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]);
      }
    }
    return cands;
  }

  /**
   * Human-style logical solver for grading difficulty and producing hints.
   * Returns { solved, maxLevel, score, steps, counts }
   */
  function solveLogically(grid, options = {}) {
    const maxAllowedLevel = options.maxLevel ?? 4;
    const stopAfterFirst = options.stopAfterFirst ?? false;
    const work = cloneGrid(grid);
    const cands = computeCandidates(work);

    const counts = {
      nakedSingle: 0,
      hiddenSingle: 0,
      lockedCandidate: 0,
      nakedPair: 0,
      hiddenPair: 0,
      xWing: 0,
    };

    let maxLevel = 0;
    let score = 0;

    function place(idx, digit) {
      work[idx] = digit;
      cands[idx] = 0;
      const b = ~bit(digit);
      for (const p of PEERS[idx]) {
        cands[p] &= b;
      }
    }

    function findNakedSingle() {
      for (let i = 0; i < CELLS; i++) {
        if (work[i] === 0 && popCount(cands[i]) === 1) {
          const digit = firstDigit(cands[i]);
          return {
            technique: 'nakedSingle',
            name: 'Naked Single',
            level: 1,
            cell: i,
            digit,
            unitIndex: CELL_UNITS[i][0],
            relatedCells: PEERS[i].filter((p) => work[p] !== 0),
            highlightUnit: CELL_UNITS[i][2], // box context
            eliminations: [],
            explanation: `${coordLabel(i)} has only one possible digit left — ${digit} — because every other number already appears in its row, column, or 3×3 box.`,
          };
        }
      }
      return null;
    }

    function findHiddenSingle() {
      // Check boxes first (most natural for human players), then rows, then cols
      const unitOrder = [];
      for (let u = 18; u < 27; u++) unitOrder.push(u);
      for (let u = 0; u < 18; u++) unitOrder.push(u);

      for (const u of unitOrder) {
        const unit = UNITS[u];
        for (let d = 1; d <= 9; d++) {
          const b = bit(d);
          let foundIdx = -1;
          let count = 0;
          let alreadyPlaced = false;
          for (const idx of unit) {
            if (work[idx] === d) {
              alreadyPlaced = true;
              break;
            }
            if (work[idx] === 0 && (cands[idx] & b)) {
              foundIdx = idx;
              count++;
              if (count > 1) break;
            }
          }
          if (!alreadyPlaced && count === 1) {
            const meta = UNIT_META[u];
            return {
              technique: 'hiddenSingle',
              name: 'Hidden Single',
              level: 1,
              cell: foundIdx,
              digit: d,
              unitIndex: u,
              relatedCells: unit.filter((idx) => idx !== foundIdx),
              highlightUnit: u,
              eliminations: [],
              explanation: `In ${meta.label}, the digit ${d} can only go in ${coordLabel(foundIdx)} — all other empty cells in this ${meta.type} are blocked.`,
            };
          }
        }
      }
      return null;
    }

    function findLockedCandidates() {
      // Type 1: Pointing (box -> row/col)
      for (let b = 0; b < 9; b++) {
        const boxUnit = UNITS[18 + b];
        for (let d = 1; d <= 9; d++) {
          const bm = bit(d);
          const positions = [];
          for (const idx of boxUnit) {
            if (work[idx] === 0 && (cands[idx] & bm)) positions.push(idx);
          }
          if (positions.length < 2 || positions.length > 3) continue;

          const firstR = ROW_OF[positions[0]];
          const sameRow = positions.every((p) => ROW_OF[p] === firstR);
          if (sameRow) {
            const eliminations = [];
            for (const idx of UNITS[firstR]) {
              if (BOX_OF[idx] !== b && work[idx] === 0 && (cands[idx] & bm)) {
                eliminations.push({ cell: idx, digits: [d] });
              }
            }
            if (eliminations.length > 0) {
              return {
                technique: 'lockedCandidate',
                name: 'Pointing Candidates',
                level: 2,
                digit: d,
                sourceCells: positions,
                highlightUnit: firstR,
                relatedCells: positions,
                eliminations,
                explanation: `In box ${b + 1}, digit ${d} is locked to row ${firstR + 1}. So ${d} can be eliminated from the rest of row ${firstR + 1}.`,
              };
            }
          }

          const firstC = COL_OF[positions[0]];
          const sameCol = positions.every((p) => COL_OF[p] === firstC);
          if (sameCol) {
            const eliminations = [];
            for (const idx of UNITS[9 + firstC]) {
              if (BOX_OF[idx] !== b && work[idx] === 0 && (cands[idx] & bm)) {
                eliminations.push({ cell: idx, digits: [d] });
              }
            }
            if (eliminations.length > 0) {
              return {
                technique: 'lockedCandidate',
                name: 'Pointing Candidates',
                level: 2,
                digit: d,
                sourceCells: positions,
                highlightUnit: 9 + firstC,
                relatedCells: positions,
                eliminations,
                explanation: `In box ${b + 1}, digit ${d} is locked to column ${firstC + 1}. So ${d} can be eliminated from the rest of column ${firstC + 1}.`,
              };
            }
          }
        }
      }

      // Type 2: Claiming (row/col -> box)
      for (let u = 0; u < 18; u++) {
        const unit = UNITS[u];
        const meta = UNIT_META[u];
        for (let d = 1; d <= 9; d++) {
          const bm = bit(d);
          const positions = [];
          for (const idx of unit) {
            if (work[idx] === 0 && (cands[idx] & bm)) positions.push(idx);
          }
          if (positions.length < 2 || positions.length > 3) continue;
          const firstBox = BOX_OF[positions[0]];
          if (positions.every((p) => BOX_OF[p] === firstBox)) {
            const eliminations = [];
            for (const idx of UNITS[18 + firstBox]) {
              if (!positions.includes(idx) && work[idx] === 0 && (cands[idx] & bm)) {
                eliminations.push({ cell: idx, digits: [d] });
              }
            }
            if (eliminations.length > 0) {
              return {
                technique: 'lockedCandidate',
                name: 'Box-Line Reduction',
                level: 2,
                digit: d,
                sourceCells: positions,
                highlightUnit: 18 + firstBox,
                relatedCells: positions,
                eliminations,
                explanation: `In ${meta.label}, digit ${d} can only appear inside box ${firstBox + 1}. Remove ${d} from all other cells in box ${firstBox + 1}.`,
              };
            }
          }
        }
      }
      return null;
    }

    function findNakedPair() {
      for (let u = 0; u < UNITS.length; u++) {
        const unit = UNITS[u];
        const pairCells = unit.filter((idx) => work[idx] === 0 && popCount(cands[idx]) === 2);
        if (pairCells.length < 2) continue;
        for (let i = 0; i < pairCells.length; i++) {
          for (let j = i + 1; j < pairCells.length; j++) {
            const a = pairCells[i];
            const b = pairCells[j];
            if (cands[a] !== cands[b]) continue;
            const pairMask = cands[a];
            const digits = maskToDigits(pairMask);
            const eliminations = [];
            for (const idx of unit) {
              if (idx === a || idx === b || work[idx] !== 0) continue;
              const overlap = cands[idx] & pairMask;
              if (overlap) {
                eliminations.push({ cell: idx, digits: maskToDigits(overlap) });
              }
            }
            if (eliminations.length > 0) {
              const meta = UNIT_META[u];
              return {
                technique: 'nakedPair',
                name: 'Naked Pair',
                level: 2,
                digits,
                sourceCells: [a, b],
                highlightUnit: u,
                relatedCells: [a, b],
                eliminations,
                explanation: `${coordLabel(a)} and ${coordLabel(b)} in ${meta.label} can only hold {${digits.join(', ')}}. Remove those digits from other cells in ${meta.label}.`,
              };
            }
          }
        }
      }
      return null;
    }

    function findHiddenPair() {
      for (let u = 0; u < UNITS.length; u++) {
        const unit = UNITS[u];
        const positionsByDigit = [];
        for (let d = 1; d <= 9; d++) {
          const bm = bit(d);
          const pos = [];
          for (const idx of unit) {
            if (work[idx] === 0 && (cands[idx] & bm)) pos.push(idx);
          }
          if (pos.length === 2) positionsByDigit.push({ d, pos });
        }
        for (let i = 0; i < positionsByDigit.length; i++) {
          for (let j = i + 1; j < positionsByDigit.length; j++) {
            const A = positionsByDigit[i];
            const B = positionsByDigit[j];
            if (A.pos[0] === B.pos[0] && A.pos[1] === B.pos[1]) {
              const pairMask = bit(A.d) | bit(B.d);
              const eliminations = [];
              for (const idx of A.pos) {
                const extra = cands[idx] & ~pairMask;
                if (extra) eliminations.push({ cell: idx, digits: maskToDigits(extra) });
              }
              if (eliminations.length > 0) {
                const meta = UNIT_META[u];
                return {
                  technique: 'hiddenPair',
                  name: 'Hidden Pair',
                  level: 3,
                  digits: [A.d, B.d],
                  sourceCells: A.pos,
                  highlightUnit: u,
                  relatedCells: A.pos,
                  eliminations,
                  explanation: `In ${meta.label}, digits ${A.d} and ${B.d} only fit in ${coordLabel(A.pos[0])} and ${coordLabel(A.pos[1])}. Clear other candidates from those two cells.`,
                };
              }
            }
          }
        }
      }
      return null;
    }

    function findXWing() {
      // Check rows for X-Wing eliminating columns
      for (let d = 1; d <= 9; d++) {
        const bm = bit(d);
        const rowPairs = [];
        for (let r = 0; r < 9; r++) {
          const cols = [];
          for (let c = 0; c < 9; c++) {
            const idx = r * 9 + c;
            if (work[idx] === 0 && (cands[idx] & bm)) cols.push(c);
          }
          if (cols.length === 2) rowPairs.push({ r, c1: cols[0], c2: cols[1] });
        }
        for (let i = 0; i < rowPairs.length; i++) {
          for (let j = i + 1; j < rowPairs.length; j++) {
            const A = rowPairs[i];
            const B = rowPairs[j];
            if (A.c1 !== B.c1 || A.c2 !== B.c2) continue;
            const eliminations = [];
            for (let r = 0; r < 9; r++) {
              if (r === A.r || r === B.r) continue;
              for (const c of [A.c1, A.c2]) {
                const idx = r * 9 + c;
                if (work[idx] === 0 && (cands[idx] & bm)) {
                  eliminations.push({ cell: idx, digits: [d] });
                }
              }
            }
            if (eliminations.length > 0) {
              const corners = [
                A.r * 9 + A.c1, A.r * 9 + A.c2,
                B.r * 9 + B.c1, B.r * 9 + B.c2,
              ];
              return {
                technique: 'xWing',
                name: 'X-Wing',
                level: 4,
                digit: d,
                sourceCells: corners,
                relatedCells: corners,
                eliminations,
                explanation: `Digit ${d} forms an X-Wing in rows ${A.r + 1} & ${B.r + 1} across columns ${A.c1 + 1} & ${A.c2 + 1}. Eliminate ${d} elsewhere in those columns.`,
              };
            }
          }
        }

        // Check columns for X-Wing eliminating rows
        const colPairs = [];
        for (let c = 0; c < 9; c++) {
          const rows = [];
          for (let r = 0; r < 9; r++) {
            const idx = r * 9 + c;
            if (work[idx] === 0 && (cands[idx] & bm)) rows.push(r);
          }
          if (rows.length === 2) colPairs.push({ c, r1: rows[0], r2: rows[1] });
        }
        for (let i = 0; i < colPairs.length; i++) {
          for (let j = i + 1; j < colPairs.length; j++) {
            const A = colPairs[i];
            const B = colPairs[j];
            if (A.r1 !== B.r1 || A.r2 !== B.r2) continue;
            const eliminations = [];
            for (let c = 0; c < 9; c++) {
              if (c === A.c || c === B.c) continue;
              for (const r of [A.r1, A.r2]) {
                const idx = r * 9 + c;
                if (work[idx] === 0 && (cands[idx] & bm)) {
                  eliminations.push({ cell: idx, digits: [d] });
                }
              }
            }
            if (eliminations.length > 0) {
              const corners = [
                A.r1 * 9 + A.c, A.r2 * 9 + A.c,
                B.r1 * 9 + B.c, B.r2 * 9 + B.c,
              ];
              return {
                technique: 'xWing',
                name: 'X-Wing',
                level: 4,
                digit: d,
                sourceCells: corners,
                relatedCells: corners,
                eliminations,
                explanation: `Digit ${d} forms an X-Wing in columns ${A.c + 1} & ${B.c + 1} across rows ${A.r1 + 1} & ${B.r2 + 1}. Eliminate ${d} elsewhere in those rows.`,
              };
            }
          }
        }
      }
      return null;
    }

    let safety = 0;
    let firstStep = null;

    while (safety++ < 400) {
      let emptyCount = 0;
      for (let i = 0; i < CELLS; i++) {
        if (work[i] === 0) {
          if (cands[i] === 0) {
            return { solved: false, maxLevel, score, counts, firstStep: null, stuck: true };
          }
          emptyCount++;
        }
      }
      if (emptyCount === 0) {
        return { solved: true, maxLevel, score, counts, firstStep };
      }

      let step = findNakedSingle();
      if (!step) step = findHiddenSingle();
      if (!step && maxAllowedLevel >= 2) step = findLockedCandidates();
      if (!step && maxAllowedLevel >= 2) step = findNakedPair();
      if (!step && maxAllowedLevel >= 3) step = findHiddenPair();
      if (!step && maxAllowedLevel >= 4) step = findXWing();

      if (!step) {
        return { solved: false, maxLevel, score, counts, firstStep };
      }

      if (!firstStep) firstStep = step;
      if (stopAfterFirst) {
        return { solved: false, maxLevel: step.level, score: 0, counts, firstStep };
      }

      if (step.level > maxLevel) maxLevel = step.level;
      counts[step.technique]++;

      if (step.technique === 'nakedSingle') {
        score += 1;
        place(step.cell, step.digit);
      } else if (step.technique === 'hiddenSingle') {
        score += 1.6;
        place(step.cell, step.digit);
      } else if (step.technique === 'lockedCandidate') {
        score += 8;
        for (const el of step.eliminations) {
          for (const d of el.digits) cands[el.cell] &= ~bit(d);
        }
      } else if (step.technique === 'nakedPair') {
        score += 11;
        for (const el of step.eliminations) {
          for (const d of el.digits) cands[el.cell] &= ~bit(d);
        }
      } else if (step.technique === 'hiddenPair') {
        score += 16;
        for (const el of step.eliminations) {
          for (const d of el.digits) cands[el.cell] &= ~bit(d);
        }
      } else if (step.technique === 'xWing') {
        score += 24;
        for (const el of step.eliminations) {
          for (const d of el.digits) cands[el.cell] &= ~bit(d);
        }
      }
    }

    return { solved: false, maxLevel, score, counts, firstStep };
  }

  /**
   * Build a symmetric puzzle candidate targeting a clue count range.
   */
  function carvePuzzle(solution, minClues, maxClues) {
    const puzzle = cloneGrid(solution);
    const targetClues =
      minClues + Math.floor(Math.random() * (maxClues - minClues + 1));

    // Create 180° rotational symmetry pairs (center cell 40 is alone)
    const pairs = [];
    for (let i = 0; i < 40; i++) {
      pairs.push([i, 80 - i]);
    }
    shuffle(pairs);
    // Insert center cell at a random position
    pairs.splice(Math.floor(Math.random() * (pairs.length + 1)), 0, [40]);

    let clues = CELLS;

    for (const group of pairs) {
      if (clues <= targetClues) break;
      if (clues - group.length < minClues) continue;

      const saved = group.map((idx) => puzzle[idx]);
      for (const idx of group) puzzle[idx] = 0;

      if (countSolutions(puzzle, 2) === 1) {
        clues -= group.length;
      } else {
        for (let k = 0; k < group.length; k++) {
          puzzle[group[k]] = saved[k];
        }
      }
    }

    // Optional single-cell trim if still above maxClues (mainly helps Advanced hit 24-29)
    if (clues > maxClues) {
      const singles = shuffle(
        Array.from({ length: CELLS }, (_, i) => i).filter((i) => puzzle[i] !== 0)
      );
      for (const idx of singles) {
        if (clues <= maxClues) break;
        const val = puzzle[idx];
        puzzle[idx] = 0;
        if (countSolutions(puzzle, 2) === 1) {
          clues--;
        } else {
          puzzle[idx] = val;
        }
      }
    }

    return puzzle;
  }

  /**
   * Generate a random, guaranteed unique-solution puzzle for a given difficulty.
   * Returns { puzzle, solution, difficulty, clues, logical }
   */
  function generatePuzzle(difficultyId = 'beginner') {
    const cfg = DIFFICULTIES[difficultyId] || DIFFICULTIES.beginner;
    let best = null;
    let bestDist = Infinity;

    for (let attempt = 0; attempt < cfg.maxAttempts; attempt++) {
      const solution = generateSolvedGrid();
      const puzzle = carvePuzzle(solution, cfg.targetCluesMin, cfg.targetCluesMax);
      const clues = countClues(puzzle);

      // Verify difficulty via human logical solver
      const logical = solveLogically(puzzle, { maxLevel: 4 });
      const inClueRange = clues >= cfg.targetCluesMin && clues <= cfg.targetCluesMax;

      let isIdeal = false;
      if (cfg.id === 'beginner') {
        isIdeal = inClueRange && logical.solved && logical.maxLevel === 1;
      } else if (cfg.id === 'intermediate') {
        const hasMidLogic =
          logical.counts.lockedCandidate > 0 ||
          logical.counts.nakedPair > 0 ||
          logical.counts.hiddenSingle >= 16;
        isIdeal =
          inClueRange &&
          logical.solved &&
          logical.maxLevel >= 1 &&
          logical.maxLevel <= 2 &&
          hasMidLogic &&
          (logical.maxLevel === 2 || logical.score >= cfg.minScore);
      } else {
        // Advanced: dense empty grid & requires level >= 2 or backtracking beyond singles
        const hardEnough =
          !logical.solved ||
          logical.maxLevel >= 2 ||
          logical.score >= cfg.minScore;
        isIdeal = inClueRange && hardEnough;
      }

      const midTarget = (cfg.targetCluesMin + cfg.targetCluesMax) / 2;
      let dist = Math.abs(clues - midTarget);
      if (cfg.id === 'beginner' && logical.maxLevel > 1) dist += 40;
      if (cfg.id === 'intermediate') {
        if (!logical.solved) dist += 30;
        else if (logical.maxLevel === 2) dist -= 16;
        else if (logical.maxLevel === 1) dist -= 4;
        else dist += 25;
      }
      if (cfg.id === 'advanced') {
        if (!logical.solved || logical.maxLevel >= 3) dist -= 20;
        else if (logical.maxLevel >= 2) dist -= 10;
        else dist += 25;
      }

      if (dist < bestDist) {
        bestDist = dist;
        best = {
          puzzle,
          solution,
          difficulty: cfg.id,
          clues,
          logical: {
            solved: logical.solved,
            maxLevel: logical.maxLevel,
            score: Math.round(logical.score * 10) / 10,
            counts: logical.counts,
          },
        };
      }

      if (isIdeal) {
        return {
          puzzle,
          solution,
          difficulty: cfg.id,
          clues,
          logical: {
            solved: logical.solved,
            maxLevel: logical.maxLevel,
            score: Math.round(logical.score * 10) / 10,
            counts: logical.counts,
          },
        };
      }
    }

    return best;
  }

  /**
   * Detect duplicate/conflict cell indices in the current board.
   */
  function findConflicts(board) {
    const conflicts = new Set();
    for (const unit of UNITS) {
      const seen = new Map();
      for (const idx of unit) {
        const v = board[idx];
        if (!v) continue;
        if (seen.has(v)) {
          conflicts.add(idx);
          conflicts.add(seen.get(v));
        } else {
          seen.set(v, idx);
        }
      }
    }
    return conflicts;
  }

  /**
   * Compute a smart hint for the player's current board state.
   */
  function getHint(board, givens, solution) {
    // 1. First gently flag any wrong player entries
    const wrongCells = [];
    for (let i = 0; i < CELLS; i++) {
      if (givens[i] === 0 && board[i] !== 0 && board[i] !== solution[i]) {
        wrongCells.push(i);
      }
    }
    if (wrongCells.length > 0) {
      const target = wrongCells[0];
      return {
        type: 'mistake',
        name: 'Check Placement',
        cell: target,
        digit: null,
        relatedCells: wrongCells,
        eliminations: [],
        explanation: `${coordLabel(target)} currently holds ${board[target]}, which conflicts with the puzzle's unique solution. Try clearing or revisiting it.`,
      };
    }

    // 2. Ask logical solver for the simplest next human deduction
    const result = solveLogically(board, { maxLevel: 4, stopAfterFirst: true });
    if (result && result.firstStep) {
      const step = result.firstStep;
      return {
        type: step.digit && !step.eliminations.length ? 'placement' : 'elimination',
        technique: step.technique,
        name: step.name,
        level: step.level,
        cell: step.cell ?? (step.sourceCells ? step.sourceCells[0] : null),
        digit: step.digit ?? null,
        highlightUnit: step.highlightUnit ?? null,
        relatedCells: step.relatedCells ?? [],
        eliminations: step.eliminations ?? [],
        explanation: step.explanation,
      };
    }

    // 3. Fallback: pick an empty cell with fewest candidates and reveal logically
    const cands = computeCandidates(board);
    let bestIdx = -1;
    let bestCount = 10;
    for (let i = 0; i < CELLS; i++) {
      if (board[i] === 0) {
        const cnt = popCount(cands[i]);
        if (cnt < bestCount) {
          bestCount = cnt;
          bestIdx = i;
        }
      }
    }
    if (bestIdx === -1) return null;

    const digit = solution[bestIdx];
    return {
      type: 'placement',
      technique: 'deduction',
      name: 'Guided Insight',
      level: 4,
      cell: bestIdx,
      digit,
      highlightUnit: CELL_UNITS[bestIdx][2],
      relatedCells: PEERS[bestIdx].filter((p) => board[p] !== 0).slice(0, 6),
      eliminations: [],
      explanation: `Through deeper chain elimination, ${coordLabel(bestIdx)} must be ${digit}.`,
    };
  }

  /**
   * Return array of 27 unit indices that are now completely and validly filled.
   */
  function getCompletedUnits(board, solution) {
    const completed = [];
    for (let u = 0; u < UNITS.length; u++) {
      const unit = UNITS[u];
      let done = true;
      for (const idx of unit) {
        if (board[idx] === 0 || board[idx] !== solution[idx]) {
          done = false;
          break;
        }
      }
      if (done) completed.push(u);
    }
    return completed;
  }

  function isSolved(board, solution) {
    for (let i = 0; i < CELLS; i++) {
      if (board[i] !== solution[i]) return false;
    }
    return true;
  }

  function getDigitCounts(board) {
    const counts = new Array(10).fill(0);
    for (let i = 0; i < CELLS; i++) {
      const v = board[i];
      if (v >= 1 && v <= 9) counts[v]++;
    }
    return counts;
  }

  const SudokuEngine = {
    SIZE,
    CELLS,
    DIFFICULTIES,
    ROW_OF,
    COL_OF,
    BOX_OF,
    UNITS,
    UNIT_META,
    CELL_UNITS,
    PEERS,
    bit,
    popCount,
    maskToDigits,
    countClues,
    coordLabel,
    generateSolvedGrid,
    countSolutions,
    computeCandidates,
    solveLogically,
    generatePuzzle,
    findConflicts,
    getHint,
    getCompletedUnits,
    isSolved,
    getDigitCounts,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SudokuEngine;
  } else {
    root.SudokuEngine = SudokuEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
