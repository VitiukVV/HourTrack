# Tasks: Choose which cards the calendar shows

**Spec**: `spec.md` · **Plan**: `plan.md` · Tests first (TDD), colocated `*.test.ts(x)`.

## Phase 1: Foundational — selection state

- [ ] T001 Write failing tests in `src/features/cards/calendarCardFilterStore.test.ts` (default `null`; `toggle` from `null` uses available ids; toggle back to full set collapses to `null`; `hideAll`/`showAll`; `reveal` no-op on `null`/included, appends otherwise; hiding the active card clears `useActiveCardStore`; activating a hidden card reveals it; rehydration rejects malformed values; `isCardVisible`; `visibleCount` ignores ids not in available list); implement `src/features/cards/calendarCardFilterStore.ts`
- [ ] T002 [P] Write failing tests in `src/features/calendar/useVisibleEntriesByDate.test.ts` (`null` → same map; narrowed → hidden entries removed; untouched buckets keep identity; memo stable across re-renders); implement `src/features/calendar/useVisibleEntriesByDate.ts`

## Phase 2: User Story 1 + 2 — filter the calendar, see that it is on (P1)

**Independent test**: entries of 3 cards in the month; «Hide all», turn on 2 → only those in month and week views; button shows «2/3»; «Show all» restores.

- [ ] T003 [US1] Wire the filtered map into `src/features/calendar/MonthView.tsx` and `src/features/calendar/WeekView.tsx` (grid + `WeekAgendaView` prop); `useDayClickFlow` keeps unfiltered data; extend `MonthView.test.tsx` and `WeekView.test.tsx` with a narrowed-selection case, a day-click-still-creates case, and an agenda day whose entries are all hidden
- [ ] T004 [US1] [US2] Write failing tests in `src/features/calendar/CalendarCardFilter.test.tsx` (lists non-archived cards in order with pressed state; toggling keeps the panel open; Show all / Hide all; trigger shows «N/M» + accessible name and distinct style only when narrowed; disabled with no cards); implement `src/features/calendar/CalendarCardFilter.tsx`
- [ ] T005 [US1] Place `CalendarCardFilter` after the Month/Week group in `src/features/calendar/CalendarHeader.tsx` (+ test asserting it renders)

## Phase 3: User Story 3 — card row matches the selection (P2)

**Independent test**: narrowed to 2 cards → row on `/` shows those 2 chips; Day page shows all.

- [ ] T006 [US3] `rowCards` in `src/features/cards/useCardsHeaderController.ts` (filtered when `calendarFiltered` and narrowed; reorder/announcements still resolve against the full list); `calendarFiltered` prop in `src/features/cards/CardsHeader.tsx` (SortableContext over `rowCards`, «no cards» keyed off the full list); tests in `useCardsHeaderController.test.tsx` (drop on a visible neighbour writes the full-list index) and `CardsHeader.test.tsx`
- [ ] T007 [US3] Pass `calendarFiltered={location.pathname === '/'}` from `src/app/shell/AppLayout.tsx`

## Phase 4: Auto-reveal (FR-007)

- [ ] T008 [P] `reveal(created.cardId)` in `useCreateEntryMutation.onSuccess` (`src/features/entries/useEntries.ts`) + test
- [ ] T009 [P] `reveal(created.id)` in `useCreateCardMutation.onSuccess` (`src/features/cards/useCards.ts`) + test

## Phase 5: i18n & release

- [ ] T010 `calendar.cardFilter.*` keys in `src/locales/{en,uk,es}.json`
- [ ] T011 Version 1.12.1 → 1.13.0 in `package.json`; `v1_13_0` on top of `CHANGELOG_RELEASES` in `src/features/whats-new/changelog.ts`; `whatsNew.releases.v1_13_0` (first in `releases`) and one new `whatsNew.guide.calendar.items` entry in all three locales
- [ ] T012 Gates: `pnpm lint && pnpm typecheck && pnpm test`

## Dependencies

T001 → T003–T009; T002 → T003. T004 → T005. T006 → T007. T008, T009, T010 independent once T001 lands. T011 after UI strings are final.
