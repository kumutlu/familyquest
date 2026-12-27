# Queki — Release Candidate Assessment (Phase 3)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Phase 3 Starting SHA:** `a63c45a` (8 local commits ahead of `origin/todo-theme`)
- **Scope:** Local release-candidate validation only. **Not pushed, not merged, not deployed.**

---

## 1. Verdict

> **A — READY FOR CONTROLLED PHYSICAL DEVICE ACCEPTANCE**

*(Unconditional production readiness is intentionally NOT declared while mandatory real-device tests — iOS/Android camera QR scanning, Home Screen PWA standalone lifecycle, OS-level FCM push delivery, and cellular handoff — remain unverified on physical hardware.)*

---

## 2. Objective Evidence Supporting Verdict A

1. **Zero Open P0 / P1 / P2 / P3 Defects:** All 28 cumulative defects (`BUG-001`–`BUG-028`) are fixed with regression tests and verified. Phase 3 resolved `BUG-025` (P0 idempotency hardening), `BUG-026` (P1 child manual-match proposal + `0`-pence guard), `BUG-027` (P2 restored `FamilyBulletin` on `/family`), and `BUG-028` (P1 email-verification token-propagation race on family creation).
2. **Zero Financial or Identity Discrepancies:** Independent Category A verification executed **twice from clean emulator state** for both `quekiPhase3Acceptance.spec.ts` (`3/3 × 2`) and `quekiRealTransactionsQa.spec.ts` (`6/6 × 2`), plus `email-verification` (`4/4 × 2`), with **`0` balance discrepancies, `0` duplicate profiles/wallets/transfers, `0` lost transactions, and `0` cross-family leaks**.
3. **Security & Rules Integrity:** Single fresh `npm run test:rules` exited `0` (**`52/52` files, `908/908` tests**) with zero 1,000-expression overflows. V4 experimental gamification writers remain **disabled** (`ci:freeze` PASS, `0 new` gamification lint violations).
4. **Builds & PWA Lifecycle Green:** `lint` (`0` errors), `typecheck`, frontend `build`, functions `build`, `src/` (`357/357` files, `4,387/4,387` tests; `main.entry.test.tsx` noted as cold-import `5s` timeout flake), `tests/` (`24/24` files, `245/245` tests), `functions/src` (`87/87` files, `970/970` tests; `rebuildFunction` isolated due to shared-emulator collection-group scan, `legacyQrRepair` on `demo-qr-review`), `tools/` (`5/5` files, `111/111` tests), `gamification.integration` (`15/15`), `onboarding:chromium` & `onboarding:webkit` PASS, `mobile` (`46/46`), and Service Worker lifecycle (`4/4`, Chromium + WebKit).

---

## 3. Known Limitations & Non-Blocking Items

1. **Physical Devices Still Required (Mandatory Gate Before Production):** Execute [`PHYSICAL_DEVICE_CHECKLIST_TR.md`](./PHYSICAL_DEVICE_CHECKLIST_TR.md) on real Parent iPhone, Child iPhone, and Android Chrome (camera QR scanning, camera-release indicator, OS push notifications, installed PWA standalone update, Wi-Fi↔cellular switching, dynamic text scaling).
2. **Mixed Timestamp Schema on `wallet_transactions` / `redemptions`:** Cold `/history` loads full collections (`~5.2s` at `5,011` docs; warm SPA median `527–535ms`) to preserve legacy records. Requires a separate reviewed backfill migration before switching to cursor-paginated queries.
3. **Pre-Existing Baseline Gamification Lint (`75` known violations across `15` allowlisted files):** Frozen per repository policy; `0 new` violations introduced.
4. **Raw Chunk Size Warning:** `App` (`1,441.37 kB` / `350.14 kB` gzip) and `useStore` (`675.86 kB` / `197.17 kB` gzip) exceed Vite's `500 kB` raw warning; future lazy route splitting recommended.
5. **Minor Test Timing Notes:**
   - `src/main.entry.test.tsx` timed out by `3ms` (`5,003ms` vs `5,000ms` default) under full sequential load, passing `4,220ms` isolated.
   - `functions/src/gamification/v4/rebuildFunction.test.ts` scans collection-group docs across sibling emulator test families when run in parallel, passing `18/18` isolated.
   - `functions/src/legacyQrRepair.emulator.test.ts` requires `--project demo-qr-review` per its safety guard (`1/1` PASS).
   - `P3-3` screenshot `phase3-home-tr-320px.png` captures English UI at `320×568` (setting `localStorage.i18nextLng` alone did not override authenticated user's profile language); true EN→TR→EN profile language persistence is verified in `P3-2` via `/settings`.

---

## 4. Outstanding Product Decisions
1. **Child-initiated wallet cash withdrawal request:** Currently `UNSUPPORTED` in `QuickActions.tsx` (parent withdraws via `Manage Wallet → Withdraw`). Decide whether to add a child withdrawal-request flow.
2. **Manual matching goal creation UI:** `matching.mode: 'manual'` works end-to-end in `api.ts` and `firestore.rules` (verified in `P3-2`), but `src/pages/Goals.tsx` only exposes `None` / `Fixed` / `Percentage` initial parent seed controls. Decide whether to expose manual-matching policy creation in the UI.
3. **Historical timestamp backfill:** Approve a separate schema-normalization project for `wallet_transactions` and `redemptions` to bring cold `/history` at `5k+` docs under `2s`.
