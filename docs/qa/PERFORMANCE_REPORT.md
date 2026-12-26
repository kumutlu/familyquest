# Queki — Performance & Scale Report (Updated — Phase 2)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Hardware / Runtime:** macOS arm64, Node v22.15.0, Playwright 1.61.1 (Chromium headless), local Firebase Emulators (localhost loopback — lab measurements, not production RUM).

## 1. `/history` Scale Optimization (`BUG-013` — FIXED)

See full 5-run × 4-scale benchmark table in [`HISTORY_PERFORMANCE_BEFORE_AFTER.md`](./HISTORY_PERFORMANCE_BEFORE_AFTER.md):
- **`5019-docs` cold reload:** `9,068ms` → **`4,945ms`** (**-45%**)
- **`5019-docs` warm SPA nav to 1st content (median / worst):** **`526ms` / `536ms`** (**17.2× faster** vs `9,068ms`)
- **`5019-docs` warm SPA nav to usable (median / worst):** **`528ms` / `538ms`**
- **`Load more` (`40 → 80`) median / worst:** **`98ms` / `110ms`**, **`0` duplicates**
- **`feed` listener:** unbounded → **`limit(100)`** *(Note: `walletTransactions` and `redemptions` intentionally remain unfiltered by single timestamp field due to mixed legacy `createdAt`/`timestamp` schema pinned by `tests/firestore/bootstrapQueries.rules.test.ts:64-67`.)*

## 2. Phase 1 Lab Web Vitals & Route Scale Baseline

| Flow / Screen | Wall Time (ms) | FCP (ms) | CLS |
| --- | ---: | ---: | ---: |
| Cold `/onboarding` | 422 | 376 | 0.0000 |
| Parent login → `/` | 1,908 | 640 | 0.0000 |
| Child login → `/` | 1,926 | 628 | 0.0000 |
| Warm parent reload `/` | 526 | — | — |
| `/tasks` (500 tasks) | 1,164 | — | — |
| `/wallets` (5 children, 1,000 txs) | 1,140 | — | — |
| `/rewards` (500 redemptions) | 1,629 | — | — |
| `/notifications` (1,000 notifications) | 1,619 | — | — |
| `/family` (5 children, 1 archived) | 1,231 | — | — |

## 3. Production Build Sizes (Phase 2 `npm run build`)
- `dist/assets/App-rg_MS_rR.js`: `1,428.39 kB` raw / `346.66 kB` gzip
- `dist/assets/useStore-CU1rZr98.js`: `675.86 kB` raw / `197.17 kB` gzip
- `dist/assets/index-BFXwVdQ1.js`: `216.83 kB` raw / `68.38 kB` gzip
- PWA precache: **92 entries, `5,198.97 KiB`** (`dist/sw.js`, `dist/workbox-835c8c05.js`)

## 4. Follow-Up Recommendations
1. Normalize legacy `createdAt`/`timestamp` fields on `wallet_transactions` & `redemptions` in a dedicated migration to enable server-side cursor pagination.
2. Route-level code-split `App-*.js` (~1.4 MB raw) to lower cold mobile parse time.
3. Collect real-user Web Vitals (LCP, INP, CLS) post-release.
