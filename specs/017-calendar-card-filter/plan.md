# Implementation Plan: Choose which cards the calendar shows

**Spec**: `specs/017-calendar-card-filter/spec.md` · **Branch**: `feature/calendar-card-filter`

## Technical Context

React 19 + TypeScript PWA, Zustand stores (sessionStorage via `persist`), Dexie live reads,
Radix primitives (`components/ui/popover.tsx`), Vitest + Testing Library, i18n en/uk/es. No
backend, no data-model or sync change. Constitution is an unfilled template — no gates; the
project gates are `pnpm lint && pnpm typecheck && pnpm test` plus the feature-graph (no cycles)
and layer-boundary tests.

## Design

**State — `src/features/cards/calendarCardFilterStore.ts`** (`useCalendarCardFilter`):
`visibleCardIds: string[] | null` — `null` = «all» (default, follows the card list), array =
explicit set. Persisted in `sessionStorage` under `hourtrack:calendar-card-filter`, same lifetime
as `useCalendarView` / `useActiveCardStore` (reload keeps it; new tab / relaunched app → «all»,
FR-006). Rehydration accepts only `null` or an array of strings. Actions:
- `toggle(cardId, availableIds)` — from `null` the baseline is `availableIds` (non-archived ids);
  a toggle that ends with every available card on collapses back to `null`.
- `showAll()` → `null`; `hideAll()` → `[]`.
- `reveal(cardId)` — no-op when `null` or already included; else appends (FR-007).
- Hiding the card that is active in `useActiveCardStore` (via `toggle` or `hideAll`) calls
  `clearActive()` (FR-011). Lives in the cards feature, so no new feature edge.
- Module-level `useActiveCardStore.subscribe` → `reveal(activeCardId)` whenever a card becomes
  active (e.g. chosen on the Day page, whose row is unfiltered) — keeps «active ⇒ visible».

Pure helpers in the same file (unit-tested): `isCardVisible(selection, cardId)` and
`visibleCount(selection, availableIds)` → `{ shown, total }` where `shown` counts only available
(non-archived) ids, so a card archived/deleted elsewhere silently drops out of N (edge case).

**Why in `features/cards`**: `calendar → cards` and `entries → cards` edges already exist
(`useActiveCardStore`); `cards` imports neither, so the feature graph stays acyclic.

**Auto-reveal (FR-007)**:
- `useCreateEntryMutation.onSuccess` (entries) → `reveal(created.cardId)` — covers day-click,
  the day picker and the Day page.
- `useCreateCardMutation.onSuccess` (cards) → `reveal(created.id)`.

**Entry filtering — `src/features/calendar/useVisibleEntriesByDate.ts`**: takes the unfiltered
`entriesByDate` map and the selection; returns the same map when `null`, else a new map whose
buckets are the original array when nothing in them is hidden (keeps `memo(DayCell)` identity
sharing from spec 006). `MonthView`, `WeekView` (grid) and the `WeekAgendaView` it renders get the
filtered map. `entriesByCard` / `cardsById` handed to `useDayClickFlow` stay unfiltered — the
active card is always visible (deactivate-on-hide + reveal), so day-click decisions are unchanged
(FR-013). The agenda's week total and «empty week» state then naturally reflect visible entries
only (FR-012).

**Filter control — `src/features/calendar/CalendarCardFilter.tsx`**: in `CalendarHeader`, right
after the Month/Week group. Trigger: outline `Button size="sm"` with a `ListFilter` icon and
`t('calendar.cardFilter.button')`; when narrowed it gets the secondary fill and a «N/M» suffix,
plus an accessible name «Cards: N of M shown» (FR-005). Disabled when there are no cards. Content:
`Popover` (stays open across toggles, FR-012), header row with «Show all» / «Hide all» buttons,
then one `button aria-pressed` row per non-archived card in user order (color dot, name, check
icon) — the same pressed-button pattern as the Reports card chips. Cards come from
`useCardsQuery()`.

**Card row — `CardsHeader`**: new prop `calendarFiltered?: boolean`; `AppLayout` passes
`location.pathname === '/'` (Day page stays unfiltered, FR-011). When set and the selection is
narrowed, the chip list is `cards.filter(isCardVisible)`; drag-reorder runs over the visible
subset only — `resolveCardReorder` gets the full list and the target id, so reorder still writes
against real indices (verify in tests). «No cards yet» keys off the unfiltered list (FR-013).

**i18n / release** (same commit as the feature): `calendar.cardFilter.{button, label, showAll,
hideAll, count}` in uk/en/es; minor 1.12.1 → 1.13.0, `CHANGELOG_RELEASES` `v1_13_0`,
`whatsNew.releases.v1_13_0`; one new item in the calendar section of the Guide (three locales,
same count).

## Rejected

- Filtering inside `useEntriesInRange`: it is shared with day-click logic and the live-read
  identity sharing; filtering at render keeps data reads untouched.
- A tap mode on the card row (user chose the header button in clarify).
- `localStorage` persistence (user chose session lifetime — a forgotten filter must not hide
  entries forever).
- A Radix `DropdownMenu` with checkbox items: closes on every select unless each item cancels
  it; `Popover` is the documented primitive for panels that stay open.

## Risks

- Drag-reorder over a filtered row: dropping onto a visible neighbour must map to the right index
  in the full list → covered by a controller test.
- Week-agenda empty state now also shows when the filter hides a week's entries — acceptable
  (it reads «no entries this week» for what is visible), noted in quickstart.

## Quickstart (manual validation)

`pnpm dev` → http://localhost:5173 with ≥3 cards and entries in the current month:
1. «Cards» → «Hide all»: grid empty, row empty, button shows «0/N».
2. Turn on Vacation + one client: only their entries (month and week), row shows two chips.
3. Navigate months, open Reports and back: selection kept. Reload: kept. New tab: all.
4. Activate a visible card, hide it: no longer active. Create a new card: it is shown.
5. Day page: row and list unfiltered. «Show all»: everything back, button default look.
