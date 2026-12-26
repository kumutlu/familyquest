# Queki — Data Integrity & Reconciliation Report (Updated — Phase 2 Category A)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting SHA:** `a66d55b` (Phase 2)
- **Scope:** Isolated Firebase Auth, Firestore, and Cloud Functions emulators only (zero production data touched; zero experimental V4 writers enabled).

> **Correction Notice (Phase 2 Section 0):** Phase 1's version of this document cited local TypeScript arithmetic from `tests/e2e/quekiFullAppQa.spec.ts` (Category E) as PASS evidence for points, wallet, and sibling-transfer reconciliation. **Those Phase 1 Category E claims are retracted.** All sequences below are now **Category A — verified through live Queki UI + emulator backend + independent Firestore REST before/after reads** in `tests/e2e/quekiRealTransactionsQa.spec.ts` (**6/6 PASS**). Full per-step evidence is in [`REAL_TRANSACTION_EVIDENCE.md`](./REAL_TRANSACTION_EVIDENCE.md).

## 1. Real Financial Reconciliation (Integer GBP Pence — Category A)

- **`11B` Single-child wallet sequence:** `5000p → 6000p (+£10 deposit) → 5450p (-£5.50 parent withdrawal*) → 4225p (-£12.25 approved sibling transfer to Ada) → 3500p (-£7.25 family goal contribution)` (**£35.00**, exact integer pence, persisted after reload, `walletTransactionDocs: 5`). *(\*Child-initiated wallet cash withdrawal request is `UNSUPPORTED` in UI.)*
- **`11C` Sibling-to-sibling transfer conservation:** Efe `3000 → 2250`, Ada `1000 → 1750`, Can `500 → 500`. Total family wallet value: `4500p → 4500p` (`£45.00` conserved). Double-click on Confirm created **`1`** `transfer_requests` doc. Live UI updated on both devices without reload.
- **`11D` Savings goal real UI creation & contributions:** `£100.00` goal created in UI (focus retained on both Fixed & Percentage inputs). Efe `£20` (`5000→3000`), Ada `£15` (`3000→1500`), Parent `£25` → `goal.currentAmountPence = 6000` (`£60.00`, `aria-valuenow="60"`, `3` contribution docs).
- **`11E` Reversals & audit preservation:** Reversed reward redemption (-25 pts), behaviour bonus (+10 pts via `/family/:childId`), and wallet deposit (+£10). Restored `wallet: 5000p`, `rewardPoints: 100`, created `3` reversal docs, preserved originals (`walletTransactions: 3`, `behaviourEvents: 1`, `redemptions: 1`).
- **Additional live UI suites verified:** `wallets.spec.ts` (**3/3**), `goals.spec.ts` (**5/5**), `goalFlow.spec.ts` (**3/3**, incl. `BUG-024` manual match proposal), `theme-shop.spec.ts` (**3/3**).

## 2. Real Gamification Points & Authoritative `lifetimeXP` (Category A)

- **`11A` Spendable points:** `100 → 120 (Task A +20) → 150 (Task B +30) → 160 (Behaviour +10) → 145 (Penalty -15) → 105 (Reward redeem -40)`.
- **Authoritative `lifetimeXP` (from immutable `gamification_events`):** Baseline seeded `500` (without ledger) converged on Task A approval to **`95`** (`20` task + `25` Daily Goal + `50` Perfect Day), then `95 → 125 (+30) → 135 (+10) → 135 (-15 pts penalty) → 135 (-40 pts redeem)`. **Spending points never reduced `lifetimeXP`.**
- **Backend Suites:**
  - `npm run test:functions:gamification` (`tests/functions/gamification.integration.test.ts`): **15/15 PASS** (`BUG-014` resolved).
  - `functions/src` backend + emulator tests: **87/87 files, 970/970 PASS** (85/87 in shared parallel run + `legacyQrRepair` 1/1 on `demo-qr-review` + `rebuildFunction` 18/18 isolated).

## 3. History Distinguishability (`"Auction"` Regression)
- Seeded `"Auction"` `£4.00` cash withdrawal and `"Auction"` `500`-pt reward redemption both rendered distinctly on `/history` (`quekiFullAppQa.spec.ts`).

## 4. Negative-Detection Proof
- `14-negative-proof`: asserting mismatched balance `3501` against observed `3500` and points `105` against observed `100` both threw.
