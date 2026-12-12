---
title: Keyboard Shortcuts
description: Linear-style single-key actions, Vim navigation, Mod+K Command Palette, and full modal keyboard continuation.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
	import DocFigure from '#lib/components/docs/DocFigure.svelte';
</script>

Diem is engineered for fast, mouse-optional daily execution combining **Linear-style single-key commands** with **Vim list navigation**.

## Design Philosophy

1. **Single Source of Truth (`SHORTCUT_DEFS`)**: Every shortcut is declared once in `src/lib/shortcuts/registry.ts`. Execution handlers, the `Mod+K` Command Palette, inline `<ShortcutHint />` badges, modal keymaps, and the `?` cheatsheet all read from this registry.
2. **One Key Per Action**: Diem never assigns conflicting aliases to the same action. The only intentional dual bindings are **Vim + Arrow navigation pairs** (`J`/`↓`, `K`/`↑`, `H`/`←`, `L`/`→`).
3. **Dynamic Scope Resolution**: Conflicts across contexts resolve deterministically by priority: **`modal` > `selection` > `page` > `global`**.
4. **Full Keyboard Continuation**: Triggering a shortcut never strands you in a mouse-only dialog. Every modal and picker remains 100% operable via `Tab`, `H`/`L` (and arrows), `Space`, `Enter`, `Mod+Enter`, and `Esc`.

<Callout variant="tip" title="Automatic Safety Guards">
	Bare keys and chords are automatically suppressed inside text inputs, textareas, selects, <code>[contenteditable]</code> elements, IME composition, and while Bits-UI overlays are open. <code>Mod+K</code> works everywhere, and <code>Esc</code> cleanly blurs active inputs.
</Callout>

<DocFigure
	src="/screenshots/diem-command-palette.png"
	alt="Diem Command Palette opened over Today via Mod+K showing navigation chords and page actions"
	caption="Press Mod+K from any route to launch the Command Palette and execute actions or route chords without touching the mouse."
/>

## Global Shortcuts

| Shortcut | Action |
| :--- | :--- |
| <kbd>Mod</kbd> + <kbd>K</kbd> | Open global Command Palette (search routes, actions, and commands) |
| <kbd>?</kbd> | Open Keyboard Shortcuts Cheatsheet |
| <kbd>Mod</kbd> + <kbd>B</kbd> | Toggle application sidebar |
| <kbd>U</kbd> | Undo latest reversible action toast |
| <kbd>/</kbd> | Focus page search filter |
| <kbd>C</kbd> | Create new item on current page (when no list row is selected) |

## Route Navigation Chords

Press <kbd>G</kbd> followed by the destination letter, or jump back one page in history:

| Chord | Destination |
| :--- | :--- |
| <kbd>G</kbd> → <kbd>T</kbd> | Go to **Today** (`/`) |
| <kbd>G</kbd> → <kbd>M</kbd> | Go to **Tomorrow** (`/tomorrow`) |
| <kbd>G</kbd> → <kbd>C</kbd> | Go to **Calendar** (`/calendar`) |
| <kbd>G</kbd> → <kbd>S</kbd> | Go to **Statistics** (`/stats`) |
| <kbd>G</kbd> → <kbd>A</kbd> | Go to **Activities** (`/activities`) |
| <kbd>G</kbd> → <kbd>R</kbd> | Go to **Routines** (`/routines`) |
| <kbd>G</kbd> → <kbd>O</kbd> | Go to **Goals** (`/goals`) |
| <kbd>G</kbd> → <kbd>L</kbd> | Go to **Categories &amp; Tags** (`/categories`) |
| <kbd>Control</kbd> + <kbd>O</kbd> | Navigate back one page (`history.back()`) |

## List & Vim Navigation

Available across Today, Tomorrow, Activities, Routines, and Activity Todos:

| Key | Action |
| :--- | :--- |
| <kbd>J</kbd> / <kbd>↓</kbd> | Select next row (auto-scrolls into view) |
| <kbd>K</kbd> / <kbd>↑</kbd> | Select previous row |
| <kbd>G</kbd> → <kbd>G</kbd> | Jump to first row |
| <kbd>Shift</kbd> + <kbd>G</kbd> | Jump to last row |
| <kbd>Enter</kbd> | Open detail or edit selected item |
| <kbd>Esc</kbd> | Clear current row selection |

## Today Selection Actions

Select any row on `/` and act immediately without touching the mouse:

| Key | Action |
| :--- | :--- |
| <kbd>S</kbd> | Start, pause, resume, or stop timer directly |
| <kbd>Space</kbd> | Open Routine timer &amp; checklist dialog (`RoutineTimerDialog`) |
| <kbd>C</kbd> | Start 25m Pomodoro countdown (or routine countdown) |
| <kbd>X</kbd> | Complete or toggle selected item (optimistic triage) |
| <kbd>T</kbd> | Change or set start time |
| <kbd>P</kbd> | Postpone selected item to Tomorrow |
| <kbd>Shift</kbd> + <kbd>P</kbd> | Postpone selected item to a custom date |
| <kbd>Shift</kbd> + <kbd>S</kbd> | Skip current routine occurrence |
| <kbd>Shift</kbd> + <kbd>J</kbd> / <kbd>Shift</kbd> + <kbd>K</kbd> | Move scheduled item down / up in order |
| <kbd>W</kbd> | Enter inline swap mode to exchange start times with another block |

## Tomorrow Selection Actions

Build and fine-tune tomorrow's schedule on `/tomorrow`:

| Key | Action |
| :--- | :--- |
| <kbd>A</kbd> | **Snap after previous** — anchor block immediately after the preceding block |
| <kbd>T</kbd> | Edit start time |
| <kbd>D</kbd> | Edit duration (minutes) |
| <kbd>P</kbd> | Push item one day forward |
| <kbd>Shift</kbd> + <kbd>P</kbd> | Move item to a specific date |
| <kbd>Shift</kbd> + <kbd>J</kbd> / <kbd>Shift</kbd> + <kbd>K</kbd> | Reorder adjacent scheduled or flexible items |
| <kbd>W</kbd> | Swap time slots inline with another block |
| <kbd>Backspace</kbd> | Remove or unplan selected item |

## Calendar & Workspace Actions

### Calendar (`/calendar`)

| Key | Action |
| :--- | :--- |
| <kbd>H</kbd> / <kbd>L</kbd> | Previous / next week or month |
| <kbd>T</kbd> | Jump back to today |
| <kbd>W</kbd> | Switch to Week hourly grid view |
| <kbd>M</kbd> | Switch to Month overview |

### Activities & Routines (`/activities`, `/routines`)

| Key | Action |
| :--- | :--- |
| <kbd>S</kbd> | Start or stop timer on selected Activity |
| <kbd>C</kbd> | Open Pomodoro dialog for selected Activity |
| <kbd>E</kbd> | Edit selected Activity or Routine |
| <kbd>F</kbd> | Toggle Quick Start favorite star (Activities) |
| <kbd>X</kbd> | Quick-complete selected Routine |
| <kbd>Space</kbd> | Open Routine timer &amp; checklist |
| <kbd>P</kbd> | Postpone selected Routine |

## Modal & Dialog Keymaps

Every dialog and sheet uses declarative `createModalKeymap(...)` and `handleRovingRadioKeydown(...)` helpers:

- <kbd>H</kbd> / <kbd>L</kbd> or <kbd>←</kbd> / <kbd>→</kbd> navigate roving segmented controls, Pomodoro presets, and `RoutineTimerDialog` mode tabs.
- <kbd>Space</kbd> toggles Start / Pause / Resume inside timer modals.
- <kbd>Mod</kbd> + <kbd>Enter</kbd> submits forms cleanly from any focused field.
- <kbd>Esc</kbd> closes the topmost overlay without leaking stale list selections.
