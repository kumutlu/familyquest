# Queki — Test Integrity Audit (Section 14)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting Commit:** `a66d55b`
- **Classification Standard:**
  - **A** — REAL UI + BACKEND VERIFIED (real browser interactions + emulator Functions/Firestore + independent REST before/after read)
  - **B** — REAL UI ONLY (browser interaction/layout/DOM checked without independent backend mutation read)
  - **C** — BACKEND ONLY (Firestore Rules / Functions emulator / callable test without browser UI)
  - **D** — MOCKED UNIT TEST (Vitest with mocks)
  - **E** — FIXTURE OR ARITHMETIC ONLY *(forbidden as proof of a business transaction)*
  - **F** — NOT TESTED

## 1. Correction of Phase 1 False-Positive Claims

Phase 1's `tests/e2e/quekiFullAppQa.spec.ts` (lines 279–360 at `a66d55b`) previously reported PASS using local TypeScript arithmetic (`let spendable = 100; spendable += op.dPts`, `let pence = 5000; pence += w.delta`, `const efeAfter = 3000 - 750; const adaAfter = 1000 + 750`). Those blocks were **Category E** and have been **removed** from `quekiFullAppQa.spec.ts` and replaced with **Category A** end-to-end tests in `tests/e2e/quekiRealTransactionsQa.spec.ts`.

Running the new Category A suite immediately uncovered **5 genuine P0/P1 production bugs (`BUG-019`–`BUG-023`)** that Phase 1's Category E arithmetic completely missed, and running `goalFlow.spec.ts` Scenario 2 uncovered **`BUG-024` (P1)**.

## 2. Classification Table Across All QA E2E Suites

| Spec File | Assertion / Scenario | Phase 1 Class | Phase 2 Class | Evidence / Notes |
| --- | --- | :---: | :---: | --- |
| `quekiFullAppQa.spec.ts` | Family B calling `generateChildQrToken` for Family A child rejected; Family A opaque token has no `familyId`/`childId` | C | **C** | Real Functions emulator HTTP call |
| `quekiFullAppQa.spec.ts` | Task visible on both Deniz & Mert `/tasks`; pending approval card visible on both `/` | B | **B** | Seeded task/completion via REST, live UI observation (real creation/approval in `quekiRealTransactionsQa` `11A`) |
| `quekiFullAppQa.spec.ts` | Reward points `100→120→150→160→145→105` & XP arithmetic | **E (removed)** | **Replaced → A** | Removed; executed via real UI+backend in `quekiRealTransactionsQa` `11A` |
| `quekiFullAppQa.spec.ts` | Wallet `5000→6000→5450→4225→3500` arithmetic | **E (removed)** | **Replaced → A** | Removed; executed via real UI+backend in `quekiRealTransactionsQa` `11B` |
| `quekiFullAppQa.spec.ts` | Sibling transfer `3000/1000/500 → 2250/1750/500` arithmetic | **E (removed)** | **Replaced → A** | Removed; executed via real UI+backend in `quekiRealTransactionsQa` `11C` |
| `quekiFullAppQa.spec.ts` | Savings goal Fixed & Percentage input focus retention while typing | B | **B** | Real UI typing & `document.activeElement` check (also in `11D`) |
| `quekiFullAppQa.spec.ts` | `goal-100` displaying `£60.00` / `£100.00` | **E (fixture display)** | **Superseded → A** | Seeded fixture display only; real UI creation + 3 contributions verified in `quekiRealTransactionsQa` `11D` |
| `quekiFullAppQa.spec.ts` | `/history` distinguishes `"Auction"` `£4.00` cash vs `500` pts | B (seeded) | **B** | Verified rendered UI distinguishes both seeded events |
| `quekiFullAppQa.spec.ts` | Offline toggle recovery, logout isolation, Family B sees no Family A data, 3 unique wallets | B/C | **B/C** | Real browser contexts + Firestore REST wallet count check |
| `quekiRealTransactionsQa.spec.ts` | **`11A`:** Real task creation, hold-to-complete, approve, behaviour `+10`/`-15`, reward redeem `-40`, reload persistence, ledger counts | — | **A** | PASS — independent REST before/after reads |
| `quekiRealTransactionsQa.spec.ts` | **`11B`:** Deposit `+£10`, parent withdraw `-£5.50`, transfer `-£12.25` (pending→approved), goal contribute `-£7.25` → `£35.00` | — | **A** | PASS — independent REST reads; child-initiated cash withdrawal request marked `UNSUPPORTED` |
| `quekiRealTransactionsQa.spec.ts` | **`11C`:** Live sibling transfer `£30/£10/£5 → £22.50/£17.50/£5.00` + double-click safety | — | **A** | PASS — `transferRequestCountAfterDoubleClick = 1`, live updates without reload |
| `quekiRealTransactionsQa.spec.ts` | **`11D`:** Create `£100` goal in UI; Efe `£20`, Ada `£15`, Parent `£25` = `£60.00` / `aria-valuenow="60"` + focus check | — | **A** | PASS — independent REST wallet & goal reads |
| `quekiRealTransactionsQa.spec.ts` | **`11E`:** Reverse redemption, behaviour bonus (`/family/:id`), wallet deposit (`/history`) | — | **A** | PASS — `walletRestoredPence=5000`, `pointsRestored=100`, `3` reversal docs, originals preserved |
| `quekiRealTransactionsQa.spec.ts` | **`14-negative-proof`:** Mismatched expected balance (`3501`) and points (`105`) throw | — | **A / Negative Proof** | PASS — confirms REST assertions are non-tautological |
| `quekiRoutesUxPerfQa.spec.ts` | All 37 routes render, redirects, invalid IDs, back/forward/refresh, lab Web Vitals | B | **B** | Valid UI/routing/perf coverage (not transaction proof) |
| `quekiLargeDataQa.spec.ts` | 5,019-doc scale responsiveness + sum of 5 seeded wallets = `25000p` | B/E (wallet sum) | **B** (scale) | Valid scale load test; seeded wallet sum does **not** prove transactions |
| `quekiFullOnboardingQrQa.spec.ts` | Full onboarding, `jsQR` real QR image decoding, mandatory parent approval, session isolation, delete/archive, security negative tests | A/C | **A/C** | Valid Phase 1 onboarding/QR evidence (not re-run in Phase 2; no QR code changed except `legacyQrRepair` harness) |
| `historyBenchmark.spec.ts` | 5-run × 4-scale `/history` latency & Load More pagination `0` duplicates | — | **B** (perf) | Verified against real Firestore emulator docs |
| `phase2Probe.spec.ts` | `child-balance-chip` contrast (`5.48:1`), 5-viewport + TR overflow (`0px`), single Family heading | — | **B** (UX/a11y) | Verified on real rendered pixels |

## 3. Negative-Detection Proof (`14-negative-proof`)

Executed in `quekiRealTransactionsQa.spec.ts` against Firestore Emulator REST:
- Observed balance: `3500` pence. Asserting `expect(actualBalance).toBe(3501)` **threw** (caught by `expect(...).toThrow()`).
- Observed points: `100`. Asserting `expect(actualPoints).toBe(105)` **threw**.

## 4. Remaining Category E Claims in Phase 2 Deliverables

**Zero.** No business transaction in Phase 2 reports PASS based on local arithmetic or seeded final outcomes.
