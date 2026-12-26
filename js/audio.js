/**
 * Tactile Web Audio synthesizer for Atelier Sudoku.
 * Produces subtle ceramic/wood clicks, pencil ticks, soft conflict thuds,
 * and warm harmonic chimes — zero external audio assets required.
 */
(function (root) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    unlock() {
      if (!this.ctx && typeof window !== 'undefined') {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setEnabled(val) {
      this.enabled = Boolean(val);
    }

    _tone({ freq, endFreq, duration = 0.08, type = 'sine', gain = 0.05, delay = 0, attack = 0.004 }) {
      if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
      }
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gain, now + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    select() {
      this.unlock();
      this._tone({ freq: 520, endFreq: 420, duration: 0.045, type: 'triangle', gain: 0.022 });
    }

    place() {
      this.unlock();
      // Subtle ceramic tap
      this._tone({ freq: 340, endFreq: 190, duration: 0.075, type: 'sine', gain: 0.06 });
      this._tone({ freq: 680, endFreq: 540, duration: 0.04, type: 'triangle', gain: 0.018 });
    }

    note() {
      this.unlock();
      // Light graphite tick
      this._tone({ freq: 880, endFreq: 640, duration: 0.032, type: 'triangle', gain: 0.022 });
    }

    erase() {
      this.unlock();
      this._tone({ freq: 290, endFreq: 170, duration: 0.06, type: 'sine', gain: 0.035 });
    }

    error() {
      this.unlock();
      // Muted warm double thud
      this._tone({ freq: 185, endFreq: 138, duration: 0.14, type: 'triangle', gain: 0.055 });
      this._tone({ freq: 145, endFreq: 112, duration: 0.16, type: 'sine', gain: 0.045, delay: 0.06 });
    }

    hint() {
      this.unlock();
      this._tone({ freq: 523.25, duration: 0.22, type: 'sine', gain: 0.04 });
      this._tone({ freq: 659.25, duration: 0.26, type: 'sine', gain: 0.038, delay: 0.07 });
    }

    unitComplete() {
      this.unlock();
      // Gentle pentatonic triad shimmer
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((f, i) => {
        this._tone({ freq: f, duration: 0.34, type: 'sine', gain: 0.035, delay: i * 0.055 });
      });
    }

    victory() {
      this.unlock();
      // Warm ascending major 9th chord arpeggio
      const notes = [392.0, 493.88, 587.33, 739.99, 783.99, 987.77];
      notes.forEach((f, i) => {
        this._tone({ freq: f, duration: 0.58, type: 'sine', gain: 0.042, delay: i * 0.085 });
      });
    }

    newGame() {
      this.unlock();
      this._tone({ freq: 440, endFreq: 523.25, duration: 0.14, type: 'sine', gain: 0.032 });
    }
  }

  root.SudokuAudio = new SoundEngine();
})(typeof window !== 'undefined' ? window : globalThis);
