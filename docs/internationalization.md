# Internationalization (i18n) Guide

TimeTrack uses **Paraglide JS** (`@inlang/paraglide-js`) for compile-time, 100% type-safe internationalization with zero runtime overhead.

---

## 1. Current Setup

- **Config**: `project.inlang/settings.json` (`baseLocale: "en"`, `locales: ["en", "it", "fr", "de", "es"]`)
- **Message catalogs**: `messages/{en,it,fr,de,es}.json` (keep key & `{placeholder}` parity across all catalogs)
- **Generated output**: `src/lib/paraglide/` (gitignored; automatically compiled by `vite.config.ts` and `bun run i18n:compile`)
- **Locale helpers**: `src/lib/utils/i18n.ts` (`INTL_LOCALES`, `getIntlLocale`, `formatLocalizedDate`, `formatLocalizedDateTime`, `formatCalendarPeriodLabel`, `formatRecurrenceLabel`) — use these for UI formatting instead of hardcoded `'en-US'` / `'en-GB'`, while keeping internal ISO/timezone math in `src/lib/utils/date.ts` unchanged
- **Language switcher**: `Combobox` in `src/routes/(app)/settings/+page.svelte` calling `setLocale()` from `#lib/paraglide/runtime.js` (persists `PARAGLIDE_LOCALE` via cookie)
- **Hooks**:
  - `src/hooks.ts`: `reroute` using `deLocalizeUrl`
  - `src/hooks.server.ts`: `handleParaglide` replaces `%paraglide.lang%` and `%paraglide.dir%` in `src/app.html`

---

## 2. Using Messages in Components

```svelte
<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
</script>

<h1>{m.dashboard_title()}</h1><p>{m.dashboard_kpi_routines_estimated({ minutes: '25' })}</p>
```

### Naming Convention

Keep keys flat, lowercase `snake_case`, prefixed by domain:

- `common_*` — shared actions & labels (`common_save`, `common_cancel`, `common_delete`)
- `nav_*` — sidebar & header navigation
- `auth_*` — login & registration
- `dashboard_*`, `activities_*`, `activity_details_*`, `categories_*`, `goals_*`, `routines_*`, `runner_*`, `heatmap_*`, `calendar_*`, `pomodoro_*`, `timer_pill_*`

### Workflow After Adding Keys

1. Add the key to `messages/en.json` and every active `messages/<locale>.json` (`it`, `fr`, `de`, `es`), preserving `{placeholder}` names identically.
2. Run `bun run i18n:compile` (or `bun run check`, which runs `i18n:compile` automatically before `svelte-check`).
3. Use `m.<your_key>()` with full TypeScript autocomplete and parameter checking.
   - Note: `bun run build` writes `virtual:paraglide/*` stubs into `src/lib/paraglide/messages.js`, so run `bun run i18n:compile` before `bun test` if running tests after a build.

---

## 3. Adding a New Language (e.g. Portuguese `pt`)

Adding another locale takes 4 steps:

1. **Register the locale** in `project.inlang/settings.json`:
   ```json
   {
   	"baseLocale": "en",
   	"locales": ["en", "it", "fr", "de", "es", "pt"]
   }
   ```
2. **Create the translation file** `messages/pt.json` by copying `messages/en.json` and translating all values (preserve `{placeholder}` names identically, e.g. `{count}`, `{minutes}`, `{days}`).
3. **Wire locale metadata**:
   - Add the locale entry to `INTL_LOCALES` in `src/lib/utils/i18n.ts` (and check `formatCalendarPeriodLabel` day-first formatting).
   - Add `settings_language_<code>` to all `messages/*.json` catalogs and register it in `LOCALE_LABELS` inside `src/routes/(app)/settings/+page.svelte`.
4. **Compile & verify**:
   ```bash
   bun run i18n:compile && bun run check && bun run lint && bun test tests/domain/
   ```
   Paraglide automatically falls back to `en` for any missing key and generates typed message functions.
