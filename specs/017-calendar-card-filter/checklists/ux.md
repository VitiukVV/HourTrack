# Calendar Card Filter Requirements Quality Checklist: Choose which cards the calendar shows

**Purpose**: Unit tests for the requirements in spec.md — filter control, card row, selection lifetime, edge cases
**Created**: 2026-12-07
**Feature**: [spec.md](../spec.md)

`[x]` = the reviewer judged the requirement well-written; it says nothing about implementation progress.
`/speckit-implement` reads these markers but never changes them.

## Filter Control

- [ ] CHK001 - Is the position of the «Cards» button in the header specified for both the narrow (2-row) and wide layouts? [Clarity, Spec §FR-010]
- [ ] CHK002 - Is the «distinct look» of a narrowed filter defined with concrete visual properties, not only the «N of M» text? [Measurability, Spec §FR-005]
- [ ] CHK003 - Is it defined whether «N of M» counts archived cards in M? [Clarity, Spec §FR-005, §Edge Cases]
- [ ] CHK004 - Is it specified whether the checklist stays open while toggling several cards in a row? [Completeness, Spec §FR-004, §SC-001]
- [ ] CHK005 - Is the order of cards in the checklist defined and consistent with the card row? [Consistency, Spec §FR-001, §US3-AS1]
- [ ] CHK006 - Are keyboard and screen-reader requirements (names, on/off state announcement) stated for every control in the checklist? [Coverage, Spec §FR-009]

## Card Row

- [ ] CHK007 - Is the card-row filtering scoped unambiguously to the calendar page, with the Day page explicitly excluded? [Clarity, Spec §FR-011, §US3-AS3]
- [ ] CHK008 - Is the empty card row (zero cards chosen) distinguished from the «no cards yet» state? [Edge Case, Spec §Edge Cases]
- [ ] CHK009 - Is the deactivation of a hidden active card consistent with FR-007 (adding an entry turns the card on)? [Consistency, Spec §FR-007, §FR-011]
- [ ] CHK010 - Are the add-card «+» button and the active-card menu defined as unaffected by the filter? [Gap]

## Selection Lifetime & Data

- [ ] CHK011 - Is «opened anew» defined precisely (new tab / relaunched installed app vs. page reload)? [Clarity, Spec §FR-006]
- [ ] CHK012 - Is the rule for cards created while narrowed («always visible») consistent with the explicit-set model in Key Entities? [Consistency, Spec §FR-007, §Key Entities]
- [ ] CHK013 - Is it stated that the selection is never synced to other devices or included in backups? [Completeness, Spec §Key Entities, §FR-008]
- [ ] CHK014 - Is the behaviour defined when a chosen card is deleted or archived on another device and arrives via sync? [Edge Case, Spec §Edge Cases]

## Scenario & Acceptance Coverage

- [ ] CHK015 - Are SC-001 and SC-003 tap counts traceable to a defined interaction sequence? [Measurability, Spec §SC-001, §SC-003]
- [ ] CHK016 - Does the spec state that drag-to-reschedule and day-click behaviour are unchanged for visible entries? [Gap]
- [ ] CHK017 - Is it defined what the week agenda (narrow-screen week layout) shows for a day whose entries are all hidden? [Coverage, Gap]
- [ ] CHK018 - Are release artefacts (version bump, «What's new», Guide item in three languages) captured as requirements or assumptions? [Completeness, Spec §Assumptions]

## Notes

- Focus: UX + requirements quality; depth Standard; audience — PR reviewer.
