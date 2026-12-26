# Keyboard Shortcuts & Command Palette Guide

## 1. Design Philosophy & Ergonomics

TimeTrack is designed for fast, mouse-optional daily execution combining **Linear-style single-key actions** with **Vim navigation**.

> **Strict Shortcut Rules — Centralized, Predictable, Continuous**:
>
> 1. **Single Source of Truth (`SHORTCUT_DEFS`)**: Every shortcut is declared once in `src/lib/shortcuts/registry.ts`. Execution, the `Mod+K` Command Palette, inline `<ShortcutHint />` badges, modal/sheet keymaps (`shortcutChords`), and the `?` cheatsheet all read from this registry — never hardcode key labels in templates.
> 2. **One Key Per Action**: Never assign multiple distinct keys to the same action (e.g., never bind both `P` and `Space` to pause, or both `Space` and `X` to complete). The only intentional dual bindings are **Vim + Arrow navigation pairs** (`j`/`↓`, `k`/`↑`, `h`/`←`, `l`/`→`).
> 3. **Zero Scattered Key Listeners & Zero Modal `if`-Chains**: Pages never attach raw `window.addEventListener('keydown', ...)` handlers, and dialogs/sheets never write imperative `if (event.key === ...)` chains. Pages use `useShortcuts(...)` / `createListNavigation(...)`, and modals/sheets use `createModalKeymap(...)` + `handleRovingRadioKeydown(...)` from `src/lib/shortcuts/dialog.ts`.
> 4. **Keyboard Continuation**: Triggering a shortcut must never strand the user in a mouse-only modal. Every dialog/picker opened by a shortcut remains 100% operable via `Tab`, `h`/`l` + arrow keys, `Space`, `Enter`, `Mod+Enter`, and `Esc`.

### Core Key Model

| Domain                  | Keys                                                | Intent & Semantics                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Global**              | `Mod+K`, `?`, `Mod+B`, `U`, `/`                     | Command Palette (`Mod+K`), cheatsheet (`?`), sidebar (`Mod+B`), Undo latest visible toast (`U`), focus search (`/`).                                                                                                                                                                                                                                                                                 |
| **Navigation**          | `G → T/M/C/S/A/R/O/L`, `Control+O`                  | Route chords (`G → O` for Goals so Vim `g g` never clashes); `Control+O` jumps back one page (`history.back()`).                                                                                                                                                                                                                                                                                     |
| **List & Vim**          | `j`/`k` (`↓`/`↑`), `g g`, `Shift+G`, `Enter`, `Esc` | Universal list traversal, jump first/last, open detail/edit, clear selection.                                                                                                                                                                                                                                                                                                                        |
| **Timers & Execution**  | `S`, `Space`, `C`, `X`                              | **`S`**: start/pause/resume/stop timer directly (no setup modal). **`Space`**: open Routine timer & checklist dialog (`RoutineTimerDialog`). **`C`**: open Pomodoro dialog (`25m` default for activities/todos/plan items, never auto-starting a full task estimate) or start/toggle routine countdown; when no row is selected, `C` triggers `page.create`. **`X`**: complete/toggle selected item. |
| **Horizontal & Modals** | `h`/`l` (`←`/`→`), `Space`, `Enter`, `Mod+Enter`    | `h`/`l` + arrows navigate roving radiogroups (`PlanItemDialog`, `QuickAddTomorrowDialog`, `RoutineFormDialog`, `SessionRunnerDialog`, category pickers), Pomodoro presets, and `RoutineTimerDialog` mode tabs. Inside timer modals, `Space` toggles Start/Pause/Resume and `Enter`/`Mod+Enter` completes/submits.                                                                                    |

---

## 2. Architecture (Four Thin Layers)

1. **Typed Registry, Formatting & Modal Primitives (`src/lib/shortcuts/`)**
   - `registry.ts`: `ShortcutId`, `ShortcutScope`, `ShortcutGroup`, `SHORTCUT_DEFS`, `getAllShortcutHotkeys(...)`, and pure `resolveHighestPriorityShortcut(...)`.
   - `format.ts`: SSR-safe `isMacPlatform()`, `formatHotkeyTokens(...)`, `formatHotkeyInline(...)`, and `normalizeHotkeyKey(...)`.
   - `dialog.ts`:
     - `createModalKeymap(bindings, options)`: declarative `onkeydown` engine for dialogs and sheets backed by `@tanstack/hotkeys`'s `matchesKeyboardEvent`. Centralizes IME, editable-target, interactive-target, key-repeat, nested-popover, and nested-dialog guards.
     - `shortcutChords(id)`: resolves single-step chords from `SHORTCUT_DEFS` so sheets like `DayAgendaSheet` stay synchronized with the registry without hardcoding keys.
     - `handleRovingRadioKeydown(...)`: shared roving `radiogroup` handler supporting `h`/`l`, arrows, `Home`, and `End`.
     - `submitFormOnModEnter(...)` and `focusInputAfterOpen(...)` (prevents the opening hotkey character from leaking into an autofocused input).
   - Covered by unit tests in `tests/domain/shortcuts.test.ts` (including scope-uniqueness invariants, US & Italian macOS `?`/`/`/`Control+O` matching, and `createModalKeymap` guards).

2. **Reactive Stores (`src/lib/stores/`)**
   - `commands.svelte.ts`: token-keyed `commandRegistry` (so overlapping SvelteKit route transitions never clobber the incoming page's handlers) plus `$effect`-managed `useShortcuts(handlers, { when })`.
   - `list-navigation.svelte.ts`: `createListNavigation({ getItems, getId, onOpen, when })` manages `selectedId`/`selectedItem`, preserves the nearest selection index during triaging, scrolls `[data-shortcut-row="<id>"]` into view, blurs stale row-child focus, and **automatically clears selection on `beforeNavigate` and whenever `when()` becomes `false`** so hidden rows never remain selected behind the scenes.
   - `undo-toast.svelte.ts`: reactive stack of active Sonner undo toasts (`src/lib/client/toast.ts` `toastWithUndo`), powering global `U` undo and auto-clearing on trigger, dismiss, or expiry.

3. **Centralized Keyboard Engine (`src/lib/components/layout/KeyboardShortcutsProvider.svelte`)**
   - Mounted once in `src/routes/(app)/+layout.svelte` alongside `CommandPalette.svelte` and `ShortcutsCheatsheetDialog.svelte`.
   - Deduplicates every trigger in `SHORTCUT_DEFS` into one `@tanstack/svelte-hotkeys` `createHotkeys` registration and resolves conflicts dynamically by scope priority: **`modal` > `selection` > `page` > `global`**.
   - **Guards**: suppresses bare keys/chords inside inputs, textareas, selects, `[contenteditable]`, IME composition, and whenever any Bits-UI overlay (`[data-state="open"]`) is active. Allows `Mod+K` everywhere, allows `Esc` to blur inputs cleanly, and ignores OS `event.repeat` on non-list commands.
   - **Sidebar `Mod+B`**: owned by `Sidebar.Provider` (`metadataOnly: true` in `SHORTCUT_DEFS`) so it appears in `Mod+K` and `?` without registering a second listener.

4. **Optimistic Triage & Concurrency Safety**
   - Interactive completion/postpone/skip shortcuts on lists (`Today`, `/routines`, `RoutineTable`, `ActivityTodosPanel`) track in-flight IDs in a reactive `SvelteSet` and send independent `fetch` mutations (`postJson` / `postFormAction`) rather than mutating a single shared hidden `<form>`.
   - Completed/postponed items disappear immediately, list selection advances cleanly, and duplicate rapid presses can never double-submit the same item.

---

## 3. Guidelines for Future Iterations

1. **Adding a page/selection shortcut**:
   - Add a localized label in `messages/en.json` (`shortcut_<domain>_<action>`) and run `bun run i18n:compile`.
   - Declare the entry once in `src/lib/shortcuts/registry.ts` (`ShortcutId` + `SHORTCUT_DEFS`) — keep one key per action and verify no conflicts in `tests/domain/shortcuts.test.ts`.
   - Bind via `useShortcuts({ '<id>': ... }, { when })` in the owning page/component, and render hints via `<ShortcutHint id="<id>" />` (which auto-hides on touch-only viewports).
2. **Adding shortcuts inside a new dialog or sheet**:
   - Standard form modals: attach `onkeydown={(e) => submitFormOnModEnter(e, formEl)}` on `<Dialog.Content>` and use `focusInputAfterOpen(...)` when opening from a bare-key shortcut.
   - Option switchers / segmented controls: use `role="radiogroup"` + `handleRovingRadioKeydown(...)` so `h`/`l` and arrow keys work out of the box.
   - Custom multi-action modals/sheets: declare a single `createModalKeymap([...])` referencing `shortcutChords(...)` wherever an action mirrors an existing `SHORTCUT_DEFS` command.
3. **Never let selection leak across views**: always pass an accurate `when` predicate to `createListNavigation` on tabbed pages so switching tabs clears stale selection immediately.
