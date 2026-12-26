# Atelier Sudoku

A tactile, zero-build Sudoku web app generating random, guaranteed unique-solution puzzles across **Beginner**, **Intermediate**, and **Advanced** difficulty levels.

## Features

- **Unique-Solution Generator & Logical Grader** (`js/engine.js`) — MRV bitmask solver with 180° rotational symmetry across three calibrated levels:
  - **Beginner** (40–44 clues, Naked & Hidden Singles)
  - **Intermediate** (31–35 clues, Singles + Locked Candidates & Naked Pairs)
  - **Advanced** (25–28 clues, deeper logic including Hidden Pairs & X-Wing)
- **Smart Step-by-Step Hints** — Explains the next human logical deduction (or highlights mistaken entries) with visual board guides and one-click Apply.
- **High-Craft UI & Themes** — Switch between **Atelier** (warm ivory paper & cobalt), **Sage** (botanical linen), and **Obsidian** (dark graphite & champagne gold).
- **Complete Gameplay Toolkit** — 3×3 pencil notes with **Auto-Notes** and auto-clear, Undo/Redo stack, conflict/mistake highlighting, unit completion shimmer, pausable timer, themed confetti celebration, and local Statistics & Best Times.
- **Tactile Web Audio** (`js/audio.js`) — Synthesized ceramic clicks, graphite note ticks, and completion chimes with zero external audio assets.
- **Keyboard Shortcuts** — `1–9` enter, `Shift+1–9` quick note, `Arrows` navigate, `N`/`Space` toggle Notes, `H` hint, `Z`/`⌘Z` undo, `Y`/`⇧⌘Z` redo, `P` pause, `Del`/`0` erase.

## Running Locally

Open `index.html` directly in any modern browser, or serve the folder locally:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.
