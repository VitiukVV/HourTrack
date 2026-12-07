# Feature Specification: Choose which cards the calendar shows

**Feature Branch**: `feature/calendar-card-filter`

**Created**: 2026-12-07

**Status**: Draft

**Input**: Voice note from the user (2026-12-07, transcribed): «On the calendar page I need to be
able to choose whose cards are shown. So I can exclude everyone and then pick one, two, three — as
many cards as I want — to be shown on the calendar. For example, I have a client and I want to show
him which days I'll come to him and which days I'll be on vacation. For that I want to hide everyone
on the calendar, select only the vacation card and his card, and then take a screenshot that shows
only those two cards.»

## Clarifications

### Session 2026-12-07

- Q: Where does the card filter live? → A: A «Cards» button in the calendar header (next to
  Month/Week) opening a checklist of cards with «Show all» / «Hide all». Tapping a chip in the card
  row keeps its current meaning (choose the active card for adding entries).
- Q: What happens to the card row above the calendar while the filter is narrowed? → A: It shows
  only the chosen cards too, so a screenshot of the whole page names no other client.
- Q: How long is the selection kept? → A: Until the app is closed (same as the Month/Week choice);
  a newly opened app shows all cards.
- Q: Adding an entry for a hidden card? → A: The card is turned on automatically.
- Implementer decision (follows from the card-row answer): hiding the card that is currently active
  for adding entries also makes it inactive, so its name never stays in the row.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Show only the chosen cards on the calendar (Priority: P1)

The user opens the calendar, opens the card filter, hides all cards with one action, then turns on
«Vacation» and one client's card. The calendar (month and week) now shows only the entries of those
two cards. She takes a screenshot and sends it to the client.

**Why this priority**: This is the whole request; without it the screenshot exposes every other
client's days.

**Independent Test**: With entries of 3+ cards in the visible month, hide all, turn on two cards —
only those two cards' entries are visible in the month view and in the week view.

**Acceptance Scenarios**:

1. **Given** the calendar with entries of several cards, **When** the user chooses «Hide all» in the
   card filter, **Then** no entries are shown and the days stay visible and clickable.
2. **Given** all cards hidden, **When** the user turns on card A and card B, **Then** only entries of
   A and B are shown, in both month and week views.
3. **Given** a narrowed selection, **When** the user switches month/week or pages to another period,
   **Then** the same selection still applies.
4. **Given** a narrowed selection, **When** the user turns one visible card off, **Then** its entries
   disappear immediately; turning it back on shows them again.

---

### User Story 2 - Return to the full calendar easily and never forget the filter is on (Priority: P1)

After the screenshot the user wants her normal calendar back with one action, and while the filter
is narrowed she can always tell that some cards are hidden.

**Why this priority**: A forgotten filter makes entries look missing — the user could think data was
lost or book a client on a day that is already taken.

**Independent Test**: Narrow the selection — the filter control shows that a filter is on and how
many cards are visible; «Show all» restores every entry.

**Acceptance Scenarios**:

1. **Given** a narrowed selection, **Then** the filter control on the calendar looks different from
   its default state and states how many cards are shown (e.g. «2 of 7»).
2. **Given** a narrowed selection, **When** the user chooses «Show all», **Then** every card's
   entries are shown and the control returns to its default look.

---

### User Story 3 - The screenshot shows no other client names (Priority: P2)

While the filter is narrowed, the card row above the calendar also lists only the chosen cards, so
a screenshot of the whole calendar page shows no other client's name.

**Why this priority**: The point of the screenshot is privacy between clients; the card row would
otherwise leak every name.

**Independent Test**: Narrow to two cards — the card row on the calendar page shows exactly those
two chips; «Show all» brings every chip back in the user's order.

**Acceptance Scenarios**:

1. **Given** a narrowed selection, **When** the calendar page is shown, **Then** the card row lists
   only the chosen cards, in the user's order.
2. **Given** the card active for adding entries, **When** the user hides it in the filter, **Then**
   it is no longer active and no longer in the row.
3. **Given** a narrowed selection, **When** the user opens the Day page, **Then** its card row and
   entries are unfiltered.

### Edge Cases

- The user adds an entry (day click with an active card) for a card that is currently hidden: the
  card becomes visible so the new entry does not silently vanish.
- A new card is created while the selection is narrowed: it is shown (a fresh card is never hidden
  without the user asking).
- A hidden card is archived or deleted: it simply drops out of the selection; nothing else changes.
- Entries of archived cards (not listed in the filter): shown when the selection is «all» (as today),
  hidden while it is narrowed.
- The selection is narrowed to zero cards: the calendar shows no entries and the card row shows no
  chips; the filter control still reads «0 of N».
- No cards at all: the filter control is disabled.
- A chosen card is archived/deleted on another device and arrives by sync: it drops out of the
  selection like a local archive.
- A card restored from the archive while the selection is narrowed is shown.
- A card created on another device that arrives by sync is not added automatically; the «N of M»
  count shows it as hidden.
- Other pages (Day page, Reports, Payments), sync, reminders and calendar export are not affected —
  the filter only changes what the calendar page draws.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The calendar page MUST offer a card filter listing every non-archived card (in the
  user's card order, with its color and name), each with an on/off state.
- **FR-002**: The filter MUST offer «Hide all» and «Show all» actions.
- **FR-003**: Month and week views MUST show only entries of cards that are on; days, dates, weekend
  and today highlights stay unchanged.
- **FR-004**: Toggling a card MUST take effect immediately without leaving the calendar.
- **FR-005**: While the selection is not «all», the filter control MUST look distinct from its
  default state and show the count of visible cards out of the total — even when every listed card
  is on (e.g. the only hidden card was archived: archived cards' entries are still hidden), and it
  stays enabled so «Show all» is always reachable.
- **FR-006**: The selection MUST survive switching month/week, paging periods and visiting other
  pages and coming back, and MUST reset to «all» when the app is opened anew (same lifetime as the
  Month/Week choice).
- **FR-007**: Adding an entry for a hidden card (from any page) MUST turn that card on; a newly
  created card MUST be visible.
- **FR-008**: The filter MUST NOT change stored data, Reports, Payments, the Day page, sync or
  calendar export. Totals drawn on the calendar page itself (the week agenda's week total) count
  visible entries only, so a screenshot shows no other client's hours.
- **FR-009**: The filter control and texts MUST be available in all three languages (en, uk, es)
  and be operable by keyboard and screen reader.
- **FR-010**: The filter control MUST be a «Cards» button in the calendar header, opening a
  checklist (color, name, on/off per card) with «Show all» and «Hide all».
- **FR-011**: While the selection is narrowed, the card row on the calendar page MUST list only the
  chosen cards; hiding the active card MUST make it inactive, and making a card active (on any page)
  MUST turn it on — the active card is always visible. The card row on the Day page is
  unaffected.
- **FR-012**: The checklist MUST stay open while the user toggles several cards; «N of M» counts
  non-archived cards only. A day whose entries are all hidden looks like an empty day in every
  layout (month grid, week grid, narrow-screen week agenda).
- **FR-013**: Unchanged by the filter: the «+» (add card) button, the active-card menu, day-click,
  drag-to-reschedule of visible entries, and the «no cards yet» message (shown only when the user
  has no cards, never because of the filter).

### Key Entities

- **Calendar card selection**: which cards the calendar shows — either «all» (default, follows the
  card list, including new cards) or an explicit set of chosen cards. A card created while the set
  is narrowed is added to it. Lives in the current tab/app session only (a reload keeps it, a new
  tab or relaunched installed app starts at «all»); never synced, never in backups.

## Success Criteria *(mandatory)*

- **SC-001**: From the default calendar, the user reaches a view with exactly two chosen cards in at
  most 4 taps.
- **SC-002**: With a narrowed selection, 0 entries of hidden cards are visible in month and week
  views.
- **SC-003**: Returning to the full calendar takes 2 taps or fewer.
- **SC-004**: With a narrowed selection the user can tell a filter is on without opening it (100% of
  the time the control shows the «N of M» state).

## Assumptions

- Only the calendar page (month + week views) is filtered; the Day page lists all entries.
- The filter does not change which card is «active» for adding entries.
- Release: minor version (new capability) with a «What's new» entry and a Guide item for the
  calendar section.
