# Dependency Policy

How this repo keeps dependencies current and advisory-free without churn.
Established in S26 (2026-06-24).

## Audit gate

- CI runs **`pnpm audit --prod --audit-level=high`** as a **blocking** step. A
  high/critical advisory in a **runtime** dependency fails the build.
- CI also runs a **full-tree `pnpm audit`** (incl. devDependencies) as an
  **informational** step (`|| true`). It never blocks — dev/build-tool
  advisories don't ship to users — but keeps the count visible in the logs.
- Rationale: severity ≠ exposure. A "critical" in `vitest`/`vite`/`happy-dom`
  only touches the dev/CI box; a "moderate" in a runtime dep ships to every
  user. The gate is scoped to where exposure is real; the rest is tracked, not
  alarmed.

## Update cadence

- **Patch + minor:** batched into one weekly Dependabot PR
  (`.github/dependabot.yml`, group `patch-and-minor`). Auto-mergeable once CI is
  green — they're within-major and the suite + e2e cover regressions.
- **Major:** one PR per package. Each gets the breaking-change checklist below.
  Never batch majors — a red CI on a grouped major PR hides which bump broke.
- **GitHub Actions:** weekly, separate group.

## Major-upgrade checklist

Before merging any major bump:

1. Read the package's migration notes / changelog.
2. `pnpm -F <pkg-consumer> typecheck && lint && test` green.
3. `pnpm e2e` green (or the relevant subset).
4. Smoke-test the surfaces that consume it.
5. For build-chain majors (vite/vitest/plugin-react), re-run `pnpm audit` and
   re-measure the index bundle against the budget in `docs/PERF_NOTES.md`.

## Special cases

- **`@dnd-kit/core` + `@dnd-kit/sortable` are EXACT-pinned** (no
  caret: `6.3.1` / `10.0.0` in `package.json`), unlike the caret ranges every
  other runtime dep uses. This is **deliberate** (S31 note): drag-and-drop
  reschedule (S25) is timing- and pointer-sensitive, and past `@dnd-kit`
  patch/minor bumps have shifted touch-press-hold + sensor behaviour on mobile.
  Pinning keeps DnD regressions out of the auto-merged weekly patch/minor
  Dependabot flow; `@dnd-kit` upgrades are taken deliberately, one PR at a time,
  with the drag surfaces smoke-tested (month/week reschedule, touch press-hold,
  keyboard a11y announcements) before merge. `@dnd-kit/sortable` joined the pin when the
  card row gained press-and-hold reorder (2026-09-10): it peers `@dnd-kit/core@^6.3.0`, so a
  core bump can silently pull an untested sortable pairing, and the card row is now one of
  the surfaces to smoke-test alongside the calendar ones.
- **`@types/node`** tracks the Node major actually used in CI/Vercel (currently
  **24** — see `package.json#engines`). Do NOT chase its latest tag ahead of the
  runtime; it only produces phantom type errors. Dependabot opens a
  `→ 26` PR anyway; **close it, don't merge it** — the trigger for that bump is
  moving `engines.node` and the CI `node-version`, not the registry's latest tag,
  and the ceiling is whatever **Vercel** offers.
- **The Node major is bounded by Vercel, not by nodejs.org.** Vercel exposes only
  `24.x` (its default), `22.x` and `20.x`; a version is added roughly when it
  reaches LTS. So the runtime ladder is: pick the newest major Vercel lists, then
  move `engines.node`, the CI `node-version` (both jobs) and `@types/node`
  together, in that order. Node 26 released 2026-05-05 but is **Current, not LTS
  until 2026-10-28**, and Vercel does not list it — re-check after that date.
- **`engines.node` is pinned to an exact major (`24.x`), not a `>=` range.**
  Vercel resolves a range to the newest _available_ version that satisfies it, so
  the old `>=22.0.0` deployed on 24 while CI tested on 22 — a silent split
  between the tested runtime and the shipped one. An exact major keeps the two
  locked together and stops a future Vercel default from moving prod on its own.
- **A clean `tsc -b` needs `--force` when validating a dependency bump.** The
  incremental build reuses `tsconfig.tsbuildinfo` and reports zero errors for a
  changed `node_modules` — a zod 3 → 4 bump typechecked "green" locally and only
  showed its 9 breaking errors under `tsc -b --force --noEmit`. CI is unaffected
  (fresh checkout, no buildinfo), but a local pre-flight can silently lie.
- **Transitive-only advisories** (a vuln in a dep we don't depend on directly)
  are fixed with a targeted `pnpm.overrides` entry when the direct parent
  hasn't shipped a fix yet. Revisit and remove the override once the parent
  catches up. Current overrides (root `package.json`):
  - `@babel/core@<7.29.6 → >=7.29.6` (via @vitejs/plugin-react)

## Deferred majors

Identified by `pnpm -r outdated` and deliberately deferred — each needs its own
PR + the checklist above. Listed so they're tracked, not lost. Cleared rows move
to "Taken" below.

| Package     | Current → Latest | Why deferred                                                                                                   |
| ----------- | ---------------- | -------------------------------------------------------------------------------------------------------------- |
| @types/node | 24 → 26          | pinned to the CI/Vercel Node line on purpose (see Special cases) — Dependabot's PR gets **closed**, not merged |

## Taken

| Package                   | Bump              | When       | Notes                                                                                                                                                                                                                                    |
| ------------------------- | ----------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| happy-dom                 | 20 → 21           | 2026-12-28 | Tests only. No change needed; with ws 8.23 closes the last high advisories.                                                                                                                                                              |
| typescript                | 6 → 7             | 2026-12-28 | Native compiler. No source change; full typecheck 13.6 s → 3.7 s.                                                                                                                                                                        |
| @testing-library/jest-dom | 7 → 8             | 2026-12-28 | Tests only. No change needed.                                                                                                                                                                                                            |
| i18next / react-i18next   | 26 → 27 / 17 → 18 | 2026-12-28 | Taken together. No source change; unit suite, e2e and a manual language switch on the build are fine.                                                                                                                                    |
| sonner                    | 1.7 → 2.x         | 2026-08-15 | No source change. `<Toaster richColors closeButton position theme>` and every `toast.*` call site compile and behave identically; e2e covers the undo/success/error toasts.                                                              |
| lint-staged               | 15 → 17           | 2026-08-15 | Root `lint-staged` config shape (glob → command array) is unchanged in 17; exercised by the pre-commit hook on this PR.                                                                                                                  |
| globals                   | 15 → 17           | 2026-08-15 | Data-only package. `eslint . --max-warnings=0` green across all 3 workspaces.                                                                                                                                                            |
| actions/setup-node        | v6 → v7           | 2026-08-15 | ESM migration + cache outputs. The one removal (dummy `NODE_AUTH_TOKEN`) is npm-publish only.                                                                                                                                            |
| actions/upload-artifact   | v4 → v7           | 2026-08-15 | v6 moved to Node 24 and needs runner ≥ 2.327.1 — satisfied by `ubuntu-latest`. Used only for the Playwright report artifact.                                                                                                             |
| **Node runtime**          | 22 → 24.x         | 2026-08-15 | `engines.node`, both CI `node-version`s and `@types/node` moved together. 24 is Active LTS (2025-10-28) and Vercel's default; 22 went to Maintenance on 2025-10-21. Closes the CI-22 / Vercel-24 split the old `>=22.0.0` range allowed. |
| @types/node               | 22 → 24           | 2026-08-15 | Follows the runtime above, not the registry's `latest` (26).                                                                                                                                                                             |
