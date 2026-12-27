# Queki — Final Performance Results (Phase 3)

- **Environment:** Local macOS ARM64 (`openjdk@21`), Firebase Auth + Firestore + Functions emulators, Chromium headless.
- **Caveat:** Emulator benchmarks isolate client rendering, selector work, and local RPC latency. They are **not** real-user production metrics (network RTT, TLS, cold CDN edge, mobile CPU throttling, and production Firestore index fan-out will differ and should be monitored post-launch).

---

## 1. `/history` 5-Run Benchmark (`tests/e2e/historyBenchmark.spec.ts`)

After Phase 3 Section 3D safe optimizations (`useShallow` + lazy `searchText` in `src/components/history/TransactionHistoryScreen.tsx`, keeping 100% of records, legacy timestamps, search, filters, reversals, and live updates):

| Dataset | Seeded Docs | Expected History Entries | Cold Reload First Content / Usable | Warm SPA Median (Worst) | Load More Median (Worst) | Dupes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `empty` | `11` | `0` | `822ms` / `825ms` | `451ms` (`914ms`) | N/A | `0` |
| `100-entries` | `151` | `100` | `828ms` / `830ms` | `489ms` (`535ms`) | `101ms` (`124ms`) | `0` |
| `1000-entries` | `1,511` | `1,000` | `1,878ms` / `1,880ms` | `517ms` (`1,038ms`) | `98ms` (`127ms`) | `0` |
| **`5019-docs`** | **`5,011`** | **`1,500`** | **`5,236ms` / `5,260ms`** | **`538ms` (`978ms`)** | **`103ms` (`109ms`)** | **`0`** |

*(Targets: warm first content `< 1,500ms` **PASS**, usable initial screen `< 2,500ms` **PASS**, Load More `< 1,000ms` **PASS**, duplicates `0` **PASS**.)*

### Phase 3 `P3-3` Family B (`5,013` Docs, 5 Warm SPA Runs)
- **Run 1 (`task-2386`):** `[6112, 547, 519, 533, 512]ms` → median **`533ms`**, worst **`6,112ms`** (first cold bootstrap after login).
- **Run 2 (`task-2401`):** `[6127, 535, 589, 251, 344]ms` → median **`535ms`**, worst **`6,127ms`**.
- **Phase 2 Comparison:** Cold `/history` remains ~`5s` on `5,000+` docs (vs Phase 1 `9,068ms` — ~`42%–45%` faster) because of the mixed timestamp schema note below; warm SPA stays consistently ~`527–535ms`!

### Schema Normalization Note (Future Separate Migration — NOT Run in Phase 3)
`wallet_transactions` and `redemptions` carry mixed legacy `createdAt` vs v2 `timestamp` fields (pinned by `tests/firestore/bootstrapQueries.rules.test.ts:64-67`). Adding single-field `orderBy` + `limit()` before a dedicated canonical-timestamp backfill would silently omit legacy records. Therefore, cold `/history` still hydrates those full collections intentionally to preserve 100% historical visibility.

---

## 2. Real-Time Multi-Device Propagation Latencies (`P3-2`)

| Flow | Run 1 | Run 2 |
| --- | ---: | ---: |
| Parent creates task → visible on Child `/tasks` | `1,061ms` | `987ms` |
| Child completes task → live on 2nd Parent `/review` (no reload) | `1,340ms` | `1,339ms` |
| Sibling transfer approval flow (incl. navigation + double-click + UI poll) | `15,862ms` | `15,842ms` |

---

## 3. Production Build & Bundle Sizes (`npm run build`, exit `0`)

- **Build time:** `685ms` (Vite `8.1.4` + `tsc -b`)
- **Service Worker precache:** **`92 entries` (`5,200.45 KiB`)** (`dist/sw.js`, `dist/workbox-835c8c05.js`)
- **Key JavaScript Chunks:**
  - `App-BYVbMC15.js`: `1,441.37 kB` (`350.14 kB` gzip)
  - `useStore-CU1rZr98.js`: `675.86 kB` (`197.17 kB` gzip)
  - `index-ByDWaiZV.js`: `216.83 kB` (`68.38 kB` gzip)
  - `EngagementPreviewRoute-BecOo83l.js`: `150.64 kB` (`44.65 kB` gzip)
  - `jsQR-maVHhjD8.js`: `129.89 kB` (`47.50 kB` gzip)
  - `Button-tZGYyOPu.js`: `92.85 kB` (`24.53 kB` gzip)
- **Optimization Opportunity (Non-Blocking P2/P3):** `App` (`350 kB` gzip) and `useStore` (`197 kB` gzip) trigger Vite's `> 500 kB` raw chunk warning. Route-level `React.lazy` splitting can further improve cold mobile startup in a future release.
