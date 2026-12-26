# Queki — Performance & Scale Report

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting SHA:** `20d1e3a`
- **Hardware / Runtime:** macOS 27.2.1 arm64, Node v22.15.0, Playwright 1.61.1 (Chromium headless), Vite dev server against local Firebase emulators (localhost loopback).

> **Important Distinction:** All timing values below are **local lab measurements** against Firebase Emulators on loopback — they are **not** Real-User Metrics (RUM) over mobile cellular networks or production CDN latency.

## 1. Lab Web Vitals & Startup Measurements (`tests/e2e/quekiRoutesUxPerfQa.spec.ts`)

| Flow / Screen | Wall Time (ms) | DCL (ms) | Load (ms) | FCP (ms) | LCP (ms) | CLS | Investigation Target |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Cold `/onboarding` | 422 | 68 | 69 | 376 | n/a* | 0.0000 | LCP < 2500ms, CLS < 0.1 |
| Parent login → `/` | 1908 | 63 | 64 | 640 | n/a* | 0.0000 | LCP < 2500ms, CLS < 0.1 |
| Child login → `/` | 1926 | 63 | 64 | 628 | n/a* | 0.0000 | LCP < 2500ms, CLS < 0.1 |
| Warm parent reload `/` | 526 | — | — | — | — | — | Fast repeat visit |

*\*Chromium headless lab `performance.getEntriesByType('largest-contentful-paint')` returned empty in this short single-paint window; FCP (376–640ms) is well under the 2,500ms threshold. Production RUM (Web Vitals / CrUX) should be collected after rollout to capture true LCP and INP.*

## 2. 6-Month Large-Data Simulation (`tests/e2e/quekiLargeDataQa.spec.ts`)

Seeded **5,019 documents** into Firestore Emulator (5 children incl. 1 archived, 500 tasks, 2,000 completions, 1,000 wallet transactions, 500 redemptions, 1,000 notifications, completed savings goal).

| Metric / Route | Measured Time (ms) | Status |
| --- | ---: | --- |
| Fixture seed (`batchCommit`) | 2,345 | OK |
| Dashboard login → ready | 2,967 | Acceptable under 5k docs |
| `/tasks` (500 tasks) | 1,164 | Good |
| `/wallets` (5 children, 1,000 txs) | 1,140 | Good |
| `/rewards` (500 redemptions) | 1,629 | Good |
| `/notifications` (1,000 notifications) | 1,619 | Good (paginated subscription) |
| `/family` (5 children, 1 archived) | 1,231 | Good |
| **`/history` (all ledgers combined)** | **9,068** | **P2 Bottleneck — needs pagination/windowing** |

- **Console errors:** `0`
- **Authoritative wallet balance reconciliation:** `£250.00` (`25000p`) expected = `£250.00` (`25000p`) actual.

### Root Cause of `/history` 9.07s Latency (BUG-013 — P2)
`TransactionHistoryScreen.tsx` normalizes, merges, sorts, and renders the full unpaginated client-side union of `walletTransactions` (1,000), `redemptions` (500), `behaviourEvents`, `fundTransactions`, `transferRequests`, `moneyRequests`, `goalLedger`, and `reversals` simultaneously. Adding cursor/date-range pagination or list virtualization is recommended before families accumulate multi-year histories.

## 3. Production Bundle Sizes (`npm run build`)

- Total `dist/`: ~25 MB (largely responsive painted theme images AVIF/WebP/JPG)
- PWA Precache: **92 entries, 5,185.56 KiB** (build warning: chunks > 500 kB)

Top JS chunks (from clean `vite build` output):

| Chunk | Raw Size | Gzip Size | Optimization Note |
| --- | ---: | ---: | --- |
| `App-BtL8fk1M.js` | 1,427.49 kB | 346.15 kB | Main app bundle — candidate for route-level `React.lazy()` splitting |
| `useStore-towbFbag.js` | 675.85 kB | 197.16 kB | Includes Firebase SDK + Zustand store |
| `index-DrW2uaII.js` | 216.83 kB | 68.38 kB | Entry bootstrap |
| `EngagementPreviewRoute-DfCxM6q6.js` | 150.63 kB | 44.65 kB | Dev-preview chunk (lazy) |
| `jsQR-maVHhjD8.js` | 129.89 kB | 47.50 kB | QR scanner decoder (lazy) |
| `Button-9X_Ion5A.js` | 92.72 kB | 24.47 kB | Shared UI |
| `tr-UtQ-apCk.js` / `en-CZP0yFcO.js` | 57.99 / 55.12 kB | 18.64 / 18.02 kB | i18n bundles |

*(Note: local macOS sync duplicate files such as `jsQR-* 3.js` exist in the gitignored `dist/assets/` folder on this workstation and are excluded from production Vite output.)*

## 4. Recommended Performance Actions
1. **P2:** Paginate or virtualize `/history` (`TransactionHistoryScreen.tsx`) — largest measured bottleneck (9.07s at 6-month scale).
2. **P3:** Route-level code-split `App-BtL8fk1M.js` (1.4 MB raw / 346 kB gzip) to lower cold mobile parse/compile time.
3. **P3:** Monitor real-user Web Vitals (LCP, INP, CLS) in production after release to complement localhost lab metrics.
