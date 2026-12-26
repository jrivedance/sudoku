/**
 * Atelier Sudoku — Gameplay Controller
 * Handles UI rendering, input, notes, undo/redo, smart hints, timer,
 * animations, confetti celebration, modals, themes, and persistence.
 */
(function () {
  'use strict';

  const E = window.SudokuEngine;
  const AudioFX = window.SudokuAudio;
  const Store = window.SudokuStorage;

  const DIFF_ORDER = ['beginner', 'intermediate', 'advanced'];
  const NEXT_DIFF = {
    beginner: 'intermediate',
    intermediate: 'advanced',
    advanced: 'beginner',
  };

  // Theme palettes for celebratory confetti
  const CONFETTI_PALETTES = {
    atelier: ['#224cb5', '#b8842e', '#1a1d22', '#6488e5', '#e4c27a'],
    sage: ['#1b6d59', '#b86c43', '#49917e', '#e3b091', '#172720'],
    obsidian: ['#e2b45a', '#82adff', '#53c995', '#f2eee6', '#c8953b'],
  };

  // Mutable application state
  const state = {
    difficulty: 'beginner',
    givens: new Array(81).fill(0),
    board: new Array(81).fill(0),
    solution: new Array(81).fill(0),
    notes: new Array(81).fill(0), // bitmask per cell
    clues: 0,
    selected: -1,
    notesMode: false,
    mistakes: 0,
    hintsUsed: 0,
    elapsed: 0,
    paused: false,
    won: false,
    undoStack: [],
    redoStack: [],
    completedUnits: new Set(),
    activeHint: null,
    prefs: Store.loadPrefs(),
    statsTab: 'beginner',
    statsRecordedForGame: false,
  };

  let timerHandle = null;
  let toastHandle = null;
  let confettiRaf = null;
  let autoPausedByVisibility = false;

  // Cached DOM references
  const dom = {};
  const cellEls = new Array(81);
  const cellValueEls = new Array(81);
  const cellNoteEls = Array.from({ length: 81 }, () => new Array(10));
  const numBtnEls = new Array(10);
  const numRemEls = new Array(10);

  function cacheDom() {
    dom.html = document.documentElement;
    dom.board = document.getElementById('sudoku-board');
    dom.boardSlab = document.getElementById('board-slab');
    dom.numpad = document.getElementById('numpad');
    dom.subtitle = document.getElementById('puzzle-subtitle');

    dom.diffIndicator = document.getElementById('diff-indicator');
    dom.diffBtns = Array.from(document.querySelectorAll('.diff-btn'));
    dom.themeDots = Array.from(document.querySelectorAll('.theme-dot'));

    dom.metaClues = document.getElementById('meta-clues');
    dom.metaMistakes = document.getElementById('meta-mistakes');
    dom.metaTimer = document.getElementById('meta-timer');
    dom.btnPause = document.getElementById('btn-pause');

    dom.panelLevel = document.getElementById('panel-level-label');
    dom.panelTimer = document.getElementById('panel-timer');
    dom.btnPauseDesktop = document.getElementById('btn-pause-desktop');
    dom.pauseDesktopLabel = document.getElementById('pause-desktop-label');
    dom.progressFill = document.getElementById('progress-fill');
    dom.progressText = document.getElementById('progress-text');
    dom.progressBest = document.getElementById('progress-best');

    dom.pauseOverlay = document.getElementById('pause-overlay');
    dom.btnResume = document.getElementById('btn-resume');

    dom.victoryOverlay = document.getElementById('victory-overlay');
    dom.victoryBadge = document.getElementById('victory-badge');
    dom.vTime = document.getElementById('v-time');
    dom.vDiff = document.getElementById('v-diff');
    dom.vMistakes = document.getElementById('v-mistakes');
    dom.vHints = document.getElementById('v-hints');
    dom.btnPlayAgain = document.getElementById('btn-play-again');
    dom.btnNextLevel = document.getElementById('btn-next-level');

    dom.hintCard = document.getElementById('hint-card');
    dom.hintTag = document.getElementById('hint-tag');
    dom.hintBody = document.getElementById('hint-body');
    dom.btnHintApply = document.getElementById('btn-hint-apply');
    dom.btnHintDismiss = document.getElementById('btn-hint-dismiss');
    dom.btnHintClose = document.getElementById('btn-hint-close');

    dom.btnUndo = document.getElementById('btn-undo');
    dom.btnRedo = document.getElementById('btn-redo');
    dom.btnErase = document.getElementById('btn-erase');
    dom.btnNotes = document.getElementById('btn-notes');
    dom.notesBadge = document.getElementById('notes-badge');
    dom.btnHint = document.getElementById('btn-hint');

    dom.btnNewGame = document.getElementById('btn-new-game');
    dom.btnAutoNotes = document.getElementById('btn-auto-notes');
    dom.btnRestart = document.getElementById('btn-restart');

    dom.btnStats = document.getElementById('btn-stats');
    dom.btnSettings = document.getElementById('btn-settings');
    dom.modalStats = document.getElementById('modal-stats');
    dom.modalSettings = document.getElementById('modal-settings');
    dom.statsTabs = Array.from(document.querySelectorAll('.stats-tab'));
    dom.statsGrid = document.getElementById('stats-grid');
    dom.btnResetStats = document.getElementById('btn-reset-stats');

    dom.optSound = document.getElementById('opt-sound');
    dom.optMistakes = document.getElementById('opt-mistakes');
    dom.optAutoNotes = document.getElementById('opt-auto-notes');
    dom.optMatching = document.getElementById('opt-matching');

    dom.toast = document.getElementById('toast');
    dom.confetti = document.getElementById('confetti-canvas');
  }

  /* ---------- Build Static DOM Grid & Numpad ---------- */
  function buildBoardDOM() {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 81; i++) {
      const r = E.ROW_OF[i];
      const c = E.COL_OF[i];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.dataset.index = String(i);
      cell.dataset.row = String(r);
      cell.dataset.col = String(c);
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('aria-label', `Row ${r + 1}, Column ${c + 1}`);

      const val = document.createElement('span');
      val.className = 'cell-value';
      cell.appendChild(val);

      const notes = document.createElement('div');
      notes.className = 'cell-notes';
      for (let d = 1; d <= 9; d++) {
        const nd = document.createElement('span');
        nd.className = 'note-digit';
        notes.appendChild(nd);
        cellNoteEls[i][d] = nd;
      }
      cell.appendChild(notes);

      cell.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        selectCell(i, true);
      });

      cellEls[i] = cell;
      cellValueEls[i] = val;
      frag.appendChild(cell);
    }
    dom.board.innerHTML = '';
    dom.board.appendChild(frag);
  }

  function buildNumpadDOM() {
    const frag = document.createDocumentFragment();
    for (let d = 1; d <= 9; d++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'num-btn';
      btn.dataset.digit = String(d);
      btn.setAttribute('aria-label', `Enter ${d}`);

      const digitSpan = document.createElement('span');
      digitSpan.className = 'num-digit';
      digitSpan.textContent = String(d);

      const remSpan = document.createElement('span');
      remSpan.className = 'num-remaining';
      remSpan.textContent = '9';

      btn.appendChild(digitSpan);
      btn.appendChild(remSpan);

      btn.addEventListener('click', () => {
        handleDigitInput(d, false);
      });

      numBtnEls[d] = btn;
      numRemEls[d] = remSpan;
      frag.appendChild(btn);
    }
    dom.numpad.innerHTML = '';
    dom.numpad.appendChild(frag);
  }

  /* ---------- Utilities ---------- */
  function formatTime(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = String(secs).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.add('is-visible');
    clearTimeout(toastHandle);
    toastHandle = setTimeout(() => {
      dom.toast.classList.remove('is-visible');
    }, 2400);
  }

  const THEME_COLORS = {
    atelier: { bg: '#f3eee5', status: 'default' },
    sage: { bg: '#eaf0eb', status: 'default' },
    obsidian: { bg: '#0e1116', status: 'black' },
  };

  function applyTheme(themeName) {
    const valid = ['atelier', 'sage', 'obsidian'].includes(themeName) ? themeName : 'atelier';
    state.prefs.theme = valid;
    dom.html.setAttribute('data-theme', valid);
    dom.themeDots.forEach((dot) => {
      dot.classList.toggle('is-active', dot.dataset.themeChoice === valid);
    });
    const themeMeta = document.getElementById('meta-theme-color');
    const statusMeta = document.getElementById('meta-status-bar');
    if (themeMeta) themeMeta.setAttribute('content', THEME_COLORS[valid].bg);
    if (statusMeta) statusMeta.setAttribute('content', THEME_COLORS[valid].status);
    Store.savePrefs(state.prefs);
  }

  function syncPrefsUI() {
    AudioFX.setEnabled(state.prefs.sound);
    dom.optSound.checked = state.prefs.sound;
    dom.optMistakes.checked = state.prefs.showMistakes;
    dom.optAutoNotes.checked = state.prefs.autoRemoveNotes;
    dom.optMatching.checked = state.prefs.highlightMatching;
    applyTheme(state.prefs.theme);
  }

  function updateDiffSwitcher() {
    const idx = Math.max(0, DIFF_ORDER.indexOf(state.difficulty));
    dom.diffIndicator.style.transform = `translateX(${idx * 100}%)`;
    dom.diffBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.diff === state.difficulty);
    });
    const label = E.DIFFICULTIES[state.difficulty].label;
    dom.panelLevel.textContent = label;
    dom.btnNextLevel.textContent = `Try ${E.DIFFICULTIES[NEXT_DIFF[state.difficulty]].label}`;
  }

  function persistCurrentGame() {
    if (state.won) {
      Store.clearGame();
      return;
    }
    Store.saveGame({
      difficulty: state.difficulty,
      givens: state.givens,
      board: state.board,
      solution: state.solution,
      notes: state.notes,
      clues: state.clues,
      mistakes: state.mistakes,
      hintsUsed: state.hintsUsed,
      elapsed: state.elapsed,
      statsRecordedForGame: state.statsRecordedForGame,
    });
  }

  /* ---------- Timer ---------- */
  function startTimer() {
    stopTimer();
    timerHandle = setInterval(() => {
      if (state.paused || state.won) return;
      state.elapsed += 1;
      updateTimerUI();
      if (state.elapsed % 5 === 0) {
        persistCurrentGame();
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function updateTimerUI() {
    const formatted = formatTime(state.elapsed);
    dom.metaTimer.textContent = formatted;
    dom.panelTimer.textContent = formatted;
  }

  function setPaused(val) {
    if (state.won) return;
    state.paused = Boolean(val);
    dom.pauseOverlay.classList.toggle('is-visible', state.paused);
    dom.pauseOverlay.setAttribute('aria-hidden', String(!state.paused));
    dom.btnPause.classList.toggle('is-paused', state.paused);
    dom.pauseDesktopLabel.textContent = state.paused ? 'Resume' : 'Pause';
    dom.btnPause.setAttribute('aria-label', state.paused ? 'Resume game' : 'Pause game');
    persistCurrentGame();
  }

  /* ---------- Undo / Redo ---------- */
  function pushUndoSnapshot() {
    state.undoStack.push({
      board: state.board.slice(),
      notes: state.notes.slice(),
    });
    if (state.undoStack.length > 150) state.undoStack.shift();
    state.redoStack = [];
    updateToolbarButtons();
  }

  function undo() {
    if (state.paused || state.won || state.undoStack.length === 0) return;
    state.redoStack.push({
      board: state.board.slice(),
      notes: state.notes.slice(),
    });
    const prev = state.undoStack.pop();
    state.board = prev.board;
    state.notes = prev.notes;
    state.completedUnits = new Set(E.getCompletedUnits(state.board, state.solution));
    dismissHint();
    AudioFX.erase();
    renderBoard();
    updateToolbarButtons();
    persistCurrentGame();
  }

  function redo() {
    if (state.paused || state.won || state.redoStack.length === 0) return;
    state.undoStack.push({
      board: state.board.slice(),
      notes: state.notes.slice(),
    });
    const next = state.redoStack.pop();
    state.board = next.board;
    state.notes = next.notes;
    state.completedUnits = new Set(E.getCompletedUnits(state.board, state.solution));
    dismissHint();
    AudioFX.place();
    renderBoard();
    updateToolbarButtons();
    persistCurrentGame();
  }

  /* ---------- Game Lifecycle ---------- */
  function startNewGame(difficulty = state.difficulty, animate = true) {
    // If abandoning an unfinished game with progress, break streak politely
    if (!state.won && state.statsRecordedForGame && hasUserProgress()) {
      Store.recordAbandon(state.difficulty);
    }

    stopConfetti();
    dismissHint();
    state.difficulty = E.DIFFICULTIES[difficulty] ? difficulty : 'beginner';

    const generated = E.generatePuzzle(state.difficulty);
    state.givens = generated.puzzle.slice();
    state.board = generated.puzzle.slice();
    state.solution = generated.solution.slice();
    state.notes = new Array(81).fill(0);
    state.clues = generated.clues;
    state.selected = -1;
    state.mistakes = 0;
    state.hintsUsed = 0;
    state.elapsed = 0;
    state.paused = false;
    state.won = false;
    state.undoStack = [];
    state.redoStack = [];
    state.completedUnits = new Set(E.getCompletedUnits(state.board, state.solution));
    state.statsRecordedForGame = true;

    Store.recordStart(state.difficulty);

    dom.victoryOverlay.classList.remove('is-visible');
    dom.victoryOverlay.setAttribute('aria-hidden', 'true');
    dom.pauseOverlay.classList.remove('is-visible');
    dom.pauseOverlay.setAttribute('aria-hidden', 'true');
    dom.btnPause.classList.remove('is-paused');
    dom.pauseDesktopLabel.textContent = 'Pause';

    updateDiffSwitcher();
    updateSubtitle();
    updateTimerUI();
    updateToolbarButtons();
    renderBoard();

    if (animate) {
      triggerBoardReveal();
      AudioFX.newGame();
    }

    persistCurrentGame();
    startTimer();
  }

  function hasUserProgress() {
    for (let i = 0; i < 81; i++) {
      if (state.givens[i] === 0 && (state.board[i] !== 0 || state.notes[i] !== 0)) {
        return true;
      }
    }
    return false;
  }

  function restartPuzzle() {
    if (!hasUserProgress() && state.mistakes === 0 && state.elapsed < 2) {
      showToast('Board is already fresh');
      return;
    }
    stopConfetti();
    dismissHint();
    pushUndoSnapshot();
    state.board = state.givens.slice();
    state.notes = new Array(81).fill(0);
    state.mistakes = 0;
    state.won = false;
    state.paused = false;
    state.completedUnits = new Set(E.getCompletedUnits(state.board, state.solution));
    dom.victoryOverlay.classList.remove('is-visible');
    dom.pauseOverlay.classList.remove('is-visible');
    renderBoard();
    triggerBoardReveal();
    showToast('Puzzle reset');
    persistCurrentGame();
  }

  function loadSavedOrStartFresh() {
    const saved = Store.loadGame();
    if (saved) {
      state.difficulty = E.DIFFICULTIES[saved.difficulty] ? saved.difficulty : 'beginner';
      state.givens = saved.givens;
      state.board = saved.board;
      state.solution = saved.solution;
      state.notes = Array.isArray(saved.notes) && saved.notes.length === 81 ? saved.notes : new Array(81).fill(0);
      state.clues = saved.clues || E.countClues(saved.givens);
      state.mistakes = saved.mistakes || 0;
      state.hintsUsed = saved.hintsUsed || 0;
      state.elapsed = saved.elapsed || 0;
      state.statsRecordedForGame = Boolean(saved.statsRecordedForGame);
      state.completedUnits = new Set(E.getCompletedUnits(state.board, state.solution));
      state.won = E.isSolved(state.board, state.solution);
      updateDiffSwitcher();
      updateSubtitle();
      updateTimerUI();
      updateToolbarButtons();
      renderBoard();
      startTimer();
      return;
    }
    startNewGame('beginner', true);
  }

  function updateSubtitle() {
    const cfg = E.DIFFICULTIES[state.difficulty];
    dom.subtitle.textContent = `${cfg.label} · ${state.clues} Clues · Unique`;
    dom.metaClues.textContent = String(state.clues);
  }

  /* ---------- Selection & Input ---------- */
  function selectCell(idx, playSound = false) {
    if (state.paused || idx < 0 || idx >= 81) return;
    if (state.selected !== idx) {
      state.selected = idx;
      if (playSound) AudioFX.select();
    }
    renderBoard();
  }

  function moveSelection(dr, dc) {
    if (state.paused) return;
    if (state.selected === -1) {
      selectCell(40, true); // Start in center cell
      return;
    }
    const r = (E.ROW_OF[state.selected] + dr + 9) % 9;
    const c = (E.COL_OF[state.selected] + dc + 9) % 9;
    selectCell(r * 9 + c, true);
  }

  function setNotesMode(val) {
    state.notesMode = Boolean(val);
    dom.btnNotes.classList.toggle('is-active', state.notesMode);
    dom.btnNotes.setAttribute('aria-pressed', String(state.notesMode));
    dom.notesBadge.textContent = state.notesMode ? 'ON' : 'OFF';
    for (let d = 1; d <= 9; d++) {
      numBtnEls[d].classList.toggle('is-notes-mode', state.notesMode);
    }
  }

  function handleDigitInput(digit, forceNote = false) {
    if (state.paused || state.won) return;
    if (state.selected === -1) {
      showToast('Select a cell first');
      return;
    }

    const idx = state.selected;
    if (state.givens[idx] !== 0) {
      pulseCellShake(idx);
      return;
    }

    const useNote = forceNote || state.notesMode;

    if (useNote) {
      if (state.board[idx] !== 0) return; // Can't add notes to a filled cell
      pushUndoSnapshot();
      const mask = E.bit(digit);
      state.notes[idx] ^= mask;
      dismissHint();
      AudioFX.note();
      renderBoard();
      persistCurrentGame();
      return;
    }

    // Regular digit entry
    if (state.board[idx] === digit) {
      // Pressing same digit toggles it off cleanly
      eraseSelected();
      return;
    }

    pushUndoSnapshot();
    state.board[idx] = digit;
    state.notes[idx] = 0;

    const isMistake = digit !== state.solution[idx];
    if (isMistake && state.prefs.showMistakes) {
      state.mistakes += 1;
      AudioFX.error();
      pulseCellShake(idx);
    } else {
      AudioFX.place();
      pulseDigitPop(idx);
      if (state.prefs.autoRemoveNotes && !isMistake) {
        const clearBit = ~E.bit(digit);
        for (const p of E.PEERS[idx]) {
          state.notes[p] &= clearBit;
        }
      }
    }

    dismissHint();
    checkUnitCompletions();
    renderBoard();
    updateToolbarButtons();

    if (E.isSolved(state.board, state.solution)) {
      handleVictory();
    } else {
      persistCurrentGame();
    }
  }

  function eraseSelected() {
    if (state.paused || state.won || state.selected === -1) return;
    const idx = state.selected;
    if (state.givens[idx] !== 0) return;
    if (state.board[idx] === 0 && state.notes[idx] === 0) return;

    pushUndoSnapshot();
    state.board[idx] = 0;
    state.notes[idx] = 0;
    dismissHint();
    AudioFX.erase();
    renderBoard();
    updateToolbarButtons();
    persistCurrentGame();
  }

  function fillAutoNotes() {
    if (state.paused || state.won) return;
    pushUndoSnapshot();
    const cands = E.computeCandidates(state.board);
    let updated = 0;
    for (let i = 0; i < 81; i++) {
      if (state.board[i] === 0) {
        if (state.notes[i] !== cands[i]) updated++;
        state.notes[i] = cands[i];
      } else {
        state.notes[i] = 0;
      }
    }
    if (updated === 0) {
      state.undoStack.pop();
      showToast('Notes are already up to date');
      return;
    }
    AudioFX.note();
    renderBoard();
    updateToolbarButtons();
    showToast('Pencil candidates updated');
    persistCurrentGame();
  }

  /* ---------- Smart Hints ---------- */
  function requestHint() {
    if (state.paused || state.won) return;
    const hint = E.getHint(state.board, state.givens, state.solution);
    if (!hint) return;

    state.activeHint = hint;
    state.hintsUsed += 1;
    if (hint.cell !== null && hint.cell !== undefined) {
      state.selected = hint.cell;
    }

    dom.hintTag.textContent = hint.name || 'Logical Hint';
    dom.hintBody.textContent = hint.explanation;
    dom.btnHintApply.textContent =
      hint.type === 'mistake'
        ? 'Clear Cell'
        : hint.type === 'elimination'
          ? 'Eliminate Notes'
          : `Place ${hint.digit}`;
    dom.hintCard.hidden = false;

    AudioFX.hint();
    renderBoard();
    persistCurrentGame();
  }

  function applyActiveHint() {
    const hint = state.activeHint;
    if (!hint || state.won) return;

    if (hint.type === 'mistake' && hint.cell !== null) {
      pushUndoSnapshot();
      state.board[hint.cell] = 0;
      AudioFX.erase();
    } else if (hint.type === 'placement' && hint.cell !== null && hint.digit) {
      pushUndoSnapshot();
      const idx = hint.cell;
      state.board[idx] = hint.digit;
      state.notes[idx] = 0;
      if (state.prefs.autoRemoveNotes) {
        const clearBit = ~E.bit(hint.digit);
        for (const p of E.PEERS[idx]) {
          state.notes[p] &= clearBit;
        }
      }
      state.selected = idx;
      AudioFX.place();
      pulseDigitPop(idx);
      checkUnitCompletions();
    } else if (hint.type === 'elimination' && hint.eliminations.length > 0) {
      pushUndoSnapshot();
      // Ensure notes exist on target cells first if empty
      const cands = E.computeCandidates(state.board);
      for (const el of hint.eliminations) {
        if (state.notes[el.cell] === 0 && state.board[el.cell] === 0) {
          state.notes[el.cell] = cands[el.cell];
        }
        for (const d of el.digits) {
          state.notes[el.cell] &= ~E.bit(d);
        }
      }
      AudioFX.note();
      showToast('Candidates eliminated');
    }

    dismissHint();
    renderBoard();
    updateToolbarButtons();

    if (E.isSolved(state.board, state.solution)) {
      handleVictory();
    } else {
      persistCurrentGame();
    }
  }

  function dismissHint() {
    state.activeHint = null;
    dom.hintCard.hidden = true;
    renderHighlightsOnly();
  }

  /* ---------- Completions & Victory ---------- */
  function checkUnitCompletions() {
    const nowDone = E.getCompletedUnits(state.board, state.solution);
    const newlyDone = nowDone.filter((u) => !state.completedUnits.has(u));
    if (newlyDone.length > 0) {
      newlyDone.forEach((u) => {
        state.completedUnits.add(u);
        E.UNITS[u].forEach((idx, step) => {
          const el = cellEls[idx];
          el.classList.remove('is-unit-flash');
          el.style.animationDelay = `${step * 28}ms`;
          void el.offsetWidth;
          el.classList.add('is-unit-flash');
        });
      });
      if (!E.isSolved(state.board, state.solution)) {
        AudioFX.unitComplete();
      }
    }
  }

  function handleVictory() {
    state.won = true;
    stopTimer();
    Store.clearGame();

    const { isNewRecord } = Store.recordWin(state.difficulty, state.elapsed);
    dom.victoryBadge.textContent = isNewRecord ? 'New Best Time!' : 'Puzzle Solved';
    dom.vTime.textContent = formatTime(state.elapsed);
    dom.vDiff.textContent = E.DIFFICULTIES[state.difficulty].label;
    dom.vMistakes.textContent = String(state.mistakes);
    dom.vHints.textContent = String(state.hintsUsed);

    setTimeout(() => {
      dom.victoryOverlay.classList.add('is-visible');
      dom.victoryOverlay.setAttribute('aria-hidden', 'false');
      AudioFX.victory();
      launchConfetti();
    }, 320);

    updateProgressUI();
  }

  /* ---------- Visual Animation Helpers ---------- */
  function pulseDigitPop(idx) {
    const el = cellEls[idx];
    el.classList.remove('is-pop');
    void el.offsetWidth;
    el.classList.add('is-pop');
  }

  function pulseCellShake(idx) {
    const el = cellEls[idx];
    el.classList.remove('is-shake');
    void el.offsetWidth;
    el.classList.add('is-shake');
  }

  function triggerBoardReveal() {
    for (let i = 0; i < 81; i++) {
      const el = cellEls[i];
      el.classList.remove('is-reveal');
      if (state.givens[i] !== 0) {
        const delay = (E.ROW_OF[i] + E.COL_OF[i]) * 18;
        cellValueEls[i].style.animationDelay = `${delay}ms`;
        void el.offsetWidth;
        el.classList.add('is-reveal');
      }
    }
  }

  /* ---------- Rendering ---------- */
  function renderBoard() {
    const conflicts = state.prefs.showMistakes ? E.findConflicts(state.board) : new Set();
    const selVal = state.selected !== -1 ? state.board[state.selected] : 0;
    const hintElimMap = getHintElimMap();

    for (let i = 0; i < 81; i++) {
      const el = cellEls[i];
      const v = state.board[i];
      const isGiven = state.givens[i] !== 0;

      el.classList.toggle('is-given', isGiven);
      el.classList.toggle('is-user', !isGiven && v !== 0);
      el.classList.toggle('is-conflict', conflicts.has(i));
      el.classList.toggle(
        'is-mistake',
        state.prefs.showMistakes && !isGiven && v !== 0 && v !== state.solution[i]
      );

      cellValueEls[i].textContent = v !== 0 ? String(v) : '';

      // Render 3x3 pencil notes
      const noteMask = v === 0 ? state.notes[i] : 0;
      const elimDigits = hintElimMap.get(i);

      for (let d = 1; d <= 9; d++) {
        const nd = cellNoteEls[i][d];
        const hasNote = Boolean(noteMask & E.bit(d));
        nd.textContent = hasNote ? String(d) : '';
        nd.classList.toggle(
          'is-match',
          hasNote && state.prefs.highlightMatching && selVal !== 0 && d === selVal
        );
        nd.classList.toggle(
          'is-elim',
          Boolean(hasNote && elimDigits && elimDigits.includes(d))
        );
      }

      // Accessible label
      const r = E.ROW_OF[i] + 1;
      const c = E.COL_OF[i] + 1;
      const desc = v !== 0 ? `${v}${isGiven ? ' (given)' : ''}` : 'empty';
      el.setAttribute('aria-label', `Row ${r}, Column ${c}, ${desc}`);
    }

    renderHighlightsOnly();
    updateNumpadUI();
    updateProgressUI();
  }

  function getHintElimMap() {
    const map = new Map();
    if (state.activeHint && Array.isArray(state.activeHint.eliminations)) {
      for (const el of state.activeHint.eliminations) {
        map.set(el.cell, el.digits);
      }
    }
    return map;
  }

  function renderHighlightsOnly() {
    const sel = state.selected;
    const selR = sel !== -1 ? E.ROW_OF[sel] : -1;
    const selC = sel !== -1 ? E.COL_OF[sel] : -1;
    const selB = sel !== -1 ? E.BOX_OF[sel] : -1;
    const selVal = sel !== -1 ? state.board[sel] : 0;

    const hint = state.activeHint;
    const hintTarget = hint ? hint.cell : -1;
    const hintPeers = new Set(hint && hint.relatedCells ? hint.relatedCells : []);
    if (hint && hint.highlightUnit !== null && hint.highlightUnit !== undefined) {
      for (const idx of E.UNITS[hint.highlightUnit]) hintPeers.add(idx);
    }
    const hintElims = new Set(
      hint && hint.eliminations ? hint.eliminations.map((el) => el.cell) : []
    );

    for (let i = 0; i < 81; i++) {
      const el = cellEls[i];
      const isSelected = i === sel;
      const isPeer =
        sel !== -1 &&
        !isSelected &&
        (E.ROW_OF[i] === selR || E.COL_OF[i] === selC || E.BOX_OF[i] === selB);
      const isMatching =
        state.prefs.highlightMatching &&
        selVal !== 0 &&
        !isSelected &&
        state.board[i] === selVal;

      el.classList.toggle('is-selected', isSelected);
      el.classList.toggle('is-peer', isPeer);
      el.classList.toggle('is-matching', isMatching);
      el.classList.toggle('is-hint-target', i === hintTarget);
      el.classList.toggle('is-hint-peer', hintPeers.has(i) && i !== hintTarget);
      el.classList.toggle('is-hint-elim', hintElims.has(i));
    }
  }

  function updateNumpadUI() {
    const counts = E.getDigitCounts(state.board);
    const selVal = state.selected !== -1 ? state.board[state.selected] : 0;

    for (let d = 1; d <= 9; d++) {
      // Only mark digit truly complete if all 9 are correctly placed
      let correctCount = 0;
      for (let i = 0; i < 81; i++) {
        if (state.board[i] === d && state.solution[i] === d) correctCount++;
      }
      const rem = Math.max(0, 9 - counts[d]);
      const complete = correctCount === 9;
      numBtnEls[d].classList.toggle('is-complete', complete);
      numBtnEls[d].classList.toggle('is-active-digit', !complete && selVal === d);
      numRemEls[d].textContent = complete ? '✓' : String(rem);
    }
  }

  function updateProgressUI() {
    let filled = 0;
    for (let i = 0; i < 81; i++) {
      if (state.board[i] !== 0) filled++;
    }
    const pct = Math.round((filled / 81) * 100);
    dom.progressFill.style.width = `${pct}%`;
    dom.progressText.textContent = `${filled} / 81 filled`;
    dom.metaMistakes.textContent = String(state.mistakes);

    const stats = Store.loadStats();
    const best = stats[state.difficulty]?.bestTime;
    dom.progressBest.textContent = best !== null && best !== undefined ? `Best: ${formatTime(best)}` : 'Best: —';
  }

  function updateToolbarButtons() {
    dom.btnUndo.disabled = state.undoStack.length === 0;
    dom.btnRedo.disabled = state.redoStack.length === 0;
  }

  /* ---------- Modals ---------- */
  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.hidden = false;
    if (id === 'modal-stats') {
      state.statsTab = state.difficulty;
      renderStatsModal();
    }
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  }

  function renderStatsModal() {
    const allStats = Store.loadStats();
    const s = allStats[state.statsTab];

    dom.statsTabs.forEach((tab) => {
      tab.classList.toggle('is-active', tab.dataset.statDiff === state.statsTab);
    });

    const winRate = s.played > 0 ? `${Math.round((s.won / s.played) * 100)}%` : '—';
    const bestTime = s.bestTime !== null ? formatTime(s.bestTime) : '—';
    const avgTime = s.won > 0 ? formatTime(Math.round(s.totalWinTime / s.won)) : '—';

    const tiles = [
      { num: String(s.played), lbl: 'Games Played' },
      { num: String(s.won), lbl: 'Games Won' },
      { num: winRate, lbl: 'Win Rate' },
      { num: String(s.currentStreak), lbl: 'Current Streak' },
      { num: bestTime, lbl: 'Best Time' },
      { num: avgTime, lbl: 'Average Time' },
    ];

    dom.statsGrid.innerHTML = tiles
      .map(
        (t) => `<div class="stat-tile"><span class="stat-num">${t.num}</span><span class="stat-lbl">${t.lbl}</span></div>`
      )
      .join('');
  }

  /* ---------- Confetti Celebration ---------- */
  function launchConfetti() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    stopConfetti();

    const canvas = dom.confetti;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const palette = CONFETTI_PALETTES[state.prefs.theme] || CONFETTI_PALETTES.atelier;
    const pieces = [];
    for (let i = 0; i < 110; i++) {
      pieces.push({
        x: width * 0.5 + (Math.random() - 0.5) * width * 0.35,
        y: height * 0.32 + (Math.random() - 0.5) * 60,
        vx: (Math.random() - 0.5) * 11,
        vy: -Math.random() * 11 - 4,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 4,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.2,
        color: palette[i % palette.length],
        life: 0,
        maxLife: 130 + Math.random() * 70,
      });
    }

    function tick() {
      ctx.clearRect(0, 0, width, height);
      let alive = 0;
      for (const p of pieces) {
        p.life++;
        if (p.life > p.maxLife) continue;
        alive++;
        p.vy += 0.22;
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        const alpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (alive > 0) {
        confettiRaf = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, width, height);
        confettiRaf = null;
      }
    }
    confettiRaf = requestAnimationFrame(tick);
  }

  function stopConfetti() {
    if (confettiRaf) {
      cancelAnimationFrame(confettiRaf);
      confettiRaf = null;
    }
    const ctx = dom.confetti.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, dom.confetti.width, dom.confetti.height);
  }

  /* ---------- Event Binding ---------- */
  function bindEvents() {
    // Difficulty segmented buttons
    dom.diffBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        startNewGame(btn.dataset.diff, true);
      });
    });

    // Theme switcher
    dom.themeDots.forEach((dot) => {
      dot.addEventListener('click', () => {
        applyTheme(dot.dataset.themeChoice);
      });
    });

    // Action bar
    dom.btnUndo.addEventListener('click', undo);
    dom.btnRedo.addEventListener('click', redo);
    dom.btnErase.addEventListener('click', eraseSelected);
    dom.btnNotes.addEventListener('click', () => {
      setNotesMode(!state.notesMode);
      AudioFX.select();
    });
    dom.btnHint.addEventListener('click', requestHint);

    // Hint card actions
    dom.btnHintApply.addEventListener('click', applyActiveHint);
    dom.btnHintDismiss.addEventListener('click', dismissHint);
    dom.btnHintClose.addEventListener('click', dismissHint);

    // Pause / Resume
    dom.btnPause.addEventListener('click', () => setPaused(!state.paused));
    dom.btnPauseDesktop.addEventListener('click', () => setPaused(!state.paused));
    dom.btnResume.addEventListener('click', () => setPaused(false));

    // Secondary actions
    dom.btnNewGame.addEventListener('click', () => startNewGame(state.difficulty, true));
    dom.btnAutoNotes.addEventListener('click', fillAutoNotes);
    dom.btnRestart.addEventListener('click', restartPuzzle);

    // Victory overlay CTAs
    dom.btnPlayAgain.addEventListener('click', () => startNewGame(state.difficulty, true));
    dom.btnNextLevel.addEventListener('click', () => startNewGame(NEXT_DIFF[state.difficulty], true));

    // Modals
    dom.btnStats.addEventListener('click', () => openModal('modal-stats'));
    dom.btnSettings.addEventListener('click', () => openModal('modal-settings'));

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    [dom.modalStats, dom.modalSettings].forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.hidden = true;
      });
    });

    dom.statsTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        state.statsTab = tab.dataset.statDiff;
        renderStatsModal();
      });
    });

    dom.btnResetStats.addEventListener('click', () => {
      Store.saveStats({
        beginner: { played: 0, won: 0, currentStreak: 0, bestStreak: 0, bestTime: null, totalWinTime: 0 },
        intermediate: { played: 0, won: 0, currentStreak: 0, bestStreak: 0, bestTime: null, totalWinTime: 0 },
        advanced: { played: 0, won: 0, currentStreak: 0, bestStreak: 0, bestTime: null, totalWinTime: 0 },
      });
      renderStatsModal();
      updateProgressUI();
      showToast('Statistics cleared');
    });

    // Settings toggles
    dom.optSound.addEventListener('change', (e) => {
      state.prefs.sound = e.target.checked;
      AudioFX.setEnabled(state.prefs.sound);
      Store.savePrefs(state.prefs);
      if (state.prefs.sound) AudioFX.select();
    });
    dom.optMistakes.addEventListener('change', (e) => {
      state.prefs.showMistakes = e.target.checked;
      Store.savePrefs(state.prefs);
      renderBoard();
    });
    dom.optAutoNotes.addEventListener('change', (e) => {
      state.prefs.autoRemoveNotes = e.target.checked;
      Store.savePrefs(state.prefs);
    });
    dom.optMatching.addEventListener('change', (e) => {
      state.prefs.highlightMatching = e.target.checked;
      Store.savePrefs(state.prefs);
      renderBoard();
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!dom.modalStats.hidden) { closeModal('modal-stats'); return; }
        if (!dom.modalSettings.hidden) { closeModal('modal-settings'); return; }
        if (state.activeHint) { dismissHint(); return; }
        if (state.paused) { setPaused(false); return; }
        return;
      }

      if (!dom.modalStats.hidden || !dom.modalSettings.hidden) return;

      const meta = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (meta && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (meta && key === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      if (key === 'p') {
        e.preventDefault();
        setPaused(!state.paused);
        return;
      }

      if (state.paused) return;

      if (e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        handleDigitInput(Number(e.key), e.shiftKey);
        return;
      }

      // Handle shifted digit symbols (US keyboard !@#$%^&*()) for quick notes
      const shiftMap = { '!': 1, '@': 2, '#': 3, '$': 4, '%': 5, '^': 6, '&': 7, '*': 8, '(': 9 };
      if (shiftMap[e.key]) {
        e.preventDefault();
        handleDigitInput(shiftMap[e.key], true);
        return;
      }

      if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1, 0); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1, 0); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); moveSelection(0, -1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); moveSelection(0, 1); return; }

      if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        e.preventDefault();
        eraseSelected();
        return;
      }

      if (key === 'n' || (e.key === ' ' && document.activeElement?.tagName !== 'BUTTON')) {
        e.preventDefault();
        setNotesMode(!state.notesMode);
        AudioFX.select();
        return;
      }

      if (key === 'h') {
        e.preventDefault();
        requestHint();
        return;
      }

      if (key === 'z') {
        e.preventDefault();
        undo();
        return;
      }

      if (key === 'y') {
        e.preventDefault();
        redo();
        return;
      }
    });

    // Save & politely pause when tab is hidden
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        persistCurrentGame();
        if (!state.paused && !state.won) {
          autoPausedByVisibility = true;
          setPaused(true);
        }
      } else if (autoPausedByVisibility) {
        autoPausedByVisibility = false;
        setPaused(false);
      }
    });

    window.addEventListener('beforeunload', persistCurrentGame);
  }

  /* ---------- Bootstrap ---------- */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  function init() {
    cacheDom();
    buildBoardDOM();
    buildNumpadDOM();
    syncPrefsUI();
    bindEvents();
    loadSavedOrStartFresh();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
