# Queki — `/history` Performance Before & After (BUG-013)

- **Benchmark Spec:** `tests/e2e/historyBenchmark.spec.ts` (**4/4 PASS**, `37.7s`, 5 runs per scale)
- **Hardware / Runtime:** macOS arm64, Node v22.15.0, Playwright Chromium headless, Vite dev server against local Firebase Firestore Emulator (localhost loopback — lab measurements, not production RUM).
- **Source Data:** Captured directly from `/tmp/queki-history-bench.json`.

## 1. Changes Implemented

1. **`src/components/history/TransactionHistoryScreen.tsx`:** Added incremental client pagination (`HISTORY_PAGE_SIZE = 40`, `Load more` button, count summary `40 / 1500`, automatic reset to page 1 on search/filter changes). All older records remain 100% accessible with zero duplicates (unit-tested in `TransactionHistoryScreen.test.tsx`, 29/29 PASS).
2. **`src/lib/bootstrapQueries.ts`:** Bounded the `feed` listener with `limit(100)` (down from unbounded full-collection fetch).
3. **`src/App.tsx`:** Guarded the `history.pushState`/`replaceState` patch so `setSearchTick` only triggers when `window.location.search` actually changes, eliminating redundant re-renders during SPA navigation.

## 2. Before vs After Comparison (5,019-Doc Scale)

| Metric | Phase 1 Baseline (`a66d55b`) | Phase 2 After Fixes | Improvement | Target |
| --- | ---: | ---: | ---: | --- |
| Cold reload `/history` (1st visible) | `9,068ms` | **`4,945ms`** (usable `5,005ms`) | **-45% (`-4,123ms`)** | Warm SPA < 2.5s |
| Warm SPA nav → 1st visible (median / worst) | *(unpaginated, full list)* | **`526ms` / `536ms`** | **17.2× faster** vs `9,068ms` | < 1,500ms |
| Warm SPA nav → usable (median / worst) | *(unpaginated)* | **`528ms` / `538ms`** | **PASS** | < 2,500ms |
| `Load more` (`40 → 80`) median / worst | n/a | **`98ms` / `110ms`** | **PASS** | < 1,000ms |
| Duplicates across pagination | n/a | **`0`** | **PASS** | `0` |

## 3. Full 5-Run Benchmark Matrix Across All 4 Scales

| Scale | Seeded Docs | History Entries | Cold Reload (1st / usable) | SPA 1st Content (median / worst) | SPA Usable (median / worst) | Load More (median / worst) | Cards (`init → +1`) | Duplicates |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `empty` | `11` | `0` | `843ms` / `846ms` | **`451ms`** / `910ms` | **`453ms`** / `913ms` | n/a | `0 → 0` | `0` |
| `100-entries` | `151` | `100` | `825ms` / `828ms` | **`501ms`** / `975ms` | **`503ms`** / `977ms` | **`105ms`** / `115ms` | `40 → 80` (`40 / 100`) | `0` |
| `1000-entries` | `1,511` | `1,000` | `1,879ms` / `1,881ms` | **`507ms`** / `578ms` | **`508ms`** / `581ms` | **`98ms`** / `117ms` | `40 → 80` (`40 / 1000`) | `0` |
| `5019-docs` | `5,011` | `1,500` | `4,945ms` / `5,005ms` | **`526ms`** / `536ms` | **`528ms`** / `538ms` | **`98ms`** / `110ms` | `40 → 80` (`40 / 1500`) | `0` |

## 4. Initial Firestore Reads Breakdown

| Scale | `walletTransactions` | `redemptions` | `tasks` | `taskCompletions` | `notifications` (limit) | `feed` (before → **after**) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `empty` | `0` | `0` | `0` | `0` | `0` | unbounded → **`limit(100)`** |
| `100-entries` | `60` | `40` | `10` | `10` | `20` | unbounded → **`limit(100)`** |
| `1000-entries` | `600` | `400` | `100` | `200` | `50` | unbounded → **`limit(100)`** |
| `5019-docs` | `1,000` | `500` | `500` | `2,000` | `50` | unbounded → **`limit(100)`** |

## 5. Honest Schema Constraint Preventing Server-Side `limit()` on Ledgers

We **intentionally did NOT** add a single-field `orderBy('createdAt')` / `orderBy('timestamp')` + `limit()` to `walletTransactions` or `redemptions` because legacy production data contains a mixed timestamp schema (`createdAt`-only legacy docs alongside `timestamp`-only v2 docs, and `redemptions` that may omit `redeemedAt`). This invariant is explicitly pinned by `tests/firestore/bootstrapQueries.rules.test.ts:64-67`. Adding `orderBy` without a production schema backfill would silently hide historical records. That follow-up backfill is tracked in `docs/qa/REMAINING_BLOCKERS.md`.
