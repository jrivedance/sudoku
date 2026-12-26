/**
 * Persistent state, preferences, and per-difficulty statistics using localStorage.
 */
(function (root) {
  'use strict';

  const KEYS = {
    STATE: 'atelier_sudoku_state_v1',
    STATS: 'atelier_sudoku_stats_v1',
    PREFS: 'atelier_sudoku_prefs_v1',
  };

  function safeRead(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function safeWrite(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }

  function emptyDiffStat() {
    return {
      played: 0,
      won: 0,
      currentStreak: 0,
      bestStreak: 0,
      bestTime: null,
      totalWinTime: 0,
    };
  }

  function defaultStats() {
    return {
      beginner: emptyDiffStat(),
      intermediate: emptyDiffStat(),
      advanced: emptyDiffStat(),
    };
  }

  function defaultPrefs() {
    return {
      theme: 'atelier', // 'atelier' | 'obsidian' | 'sage'
      sound: true,
      showMistakes: true,
      autoRemoveNotes: true,
      highlightMatching: true,
    };
  }

  const Storage = {
    loadGame() {
      const data = safeRead(KEYS.STATE, null);
      if (
        !data ||
        !Array.isArray(data.givens) ||
        data.givens.length !== 81 ||
        !Array.isArray(data.board) ||
        data.board.length !== 81 ||
        !Array.isArray(data.solution) ||
        data.solution.length !== 81
      ) {
        return null;
      }
      return data;
    },

    saveGame(game) {
      safeWrite(KEYS.STATE, game);
    },

    clearGame() {
      try {
        localStorage.removeItem(KEYS.STATE);
      } catch {
        // Ignore
      }
    },

    loadStats() {
      const raw = safeRead(KEYS.STATS, null);
      const base = defaultStats();
      if (!raw || typeof raw !== 'object') return base;
      for (const k of ['beginner', 'intermediate', 'advanced']) {
        if (raw[k] && typeof raw[k] === 'object') {
          base[k] = { ...emptyDiffStat(), ...raw[k] };
        }
      }
      return base;
    },

    saveStats(stats) {
      safeWrite(KEYS.STATS, stats);
    },

    recordStart(difficulty) {
      const stats = this.loadStats();
      if (!stats[difficulty]) stats[difficulty] = emptyDiffStat();
      stats[difficulty].played += 1;
      this.saveStats(stats);
      return stats;
    },

    recordWin(difficulty, elapsedSeconds) {
      const stats = this.loadStats();
      if (!stats[difficulty]) stats[difficulty] = emptyDiffStat();
      const s = stats[difficulty];
      s.won += 1;
      s.currentStreak += 1;
      if (s.currentStreak > s.bestStreak) s.bestStreak = s.currentStreak;
      s.totalWinTime += elapsedSeconds;
      const isNewRecord = s.bestTime === null || elapsedSeconds < s.bestTime;
      if (isNewRecord) s.bestTime = elapsedSeconds;
      this.saveStats(stats);
      return { stats, isNewRecord };
    },

    recordAbandon(difficulty) {
      const stats = this.loadStats();
      if (stats[difficulty]) {
        stats[difficulty].currentStreak = 0;
        this.saveStats(stats);
      }
      return stats;
    },

    loadPrefs() {
      return { ...defaultPrefs(), ...(safeRead(KEYS.PREFS, {}) || {}) };
    },

    savePrefs(prefs) {
      safeWrite(KEYS.PREFS, prefs);
    },
  };

  root.SudokuStorage = Storage;
})(typeof window !== 'undefined' ? window : globalThis);
