# Queki — Real Business Transaction Evidence (Section 11, Category A)

- **Source Suite:** `tests/e2e/quekiRealTransactionsQa.spec.ts` (**6/6 PASS**, exit `0`, `1.4m`)
- **Environment:** Isolated Firebase Auth, Firestore, and Cloud Functions emulators (`familyquest-beta-402cb`, synthetic accounts only, zero production data).
- **Evidence Snapshot:** `generatedAt: 2026-12-26T13:47:29.837Z` (captured from `/tmp/real-transaction-evidence.json`, all credentials/PII redacted).
- **Verification Method:** Baseline fixture seeded once before each test; every mutation executed through the live Queki React UI and production-equivalent emulator backend; authoritative Firestore documents read independently via REST API before and after every step.

---

## 11A — Real Points & Authoritative `lifetimeXP` Reconciliation

Family: `qa-11a-[redacted]` | Child: Efe | Baseline: `rewardPoints: 100`, `lifetimeXP: 500` (seeded without prior `gamification_events` ledger).

| Step (UI Action + Backend Processing) | Actual `rewardPoints` | Actual `users.lifetimeXP` | Actual `gamification_summaries.xpTotal` |
| --- | ---: | ---: | ---: |
| Baseline (seeded) | `100` | `500` | *(none yet)* |
| Task A created in UI, held to complete, approved (+20 pts) | **`120`** | **`95`** | **`95`** |
| Task B created in UI, held to complete, approved (+30 pts) | **`150`** | **`125`** | **`125`** |
| Manual positive behaviour logged in UI (+10 pts) | **`160`** | **`135`** | **`135`** |
| Manual negative behaviour logged in UI (-15 pts) | **`145`** | **`135`** | **`135`** |
| Reward redeemed in UI (`Movie Night 40`, -40 pts) | **`105`** | **`135`** | **`135`** |

- **Spendable points sequence:** `100 → 120 → 150 → 160 → 145 → 105` (**EXACT MATCH**).
- **Why `lifetimeXP` changed from seeded `500` to `95` on Task A:** Real authoritative event-sourced gamification (`onTaskCompletionWritten` + `gamificationRepository.ts`) computes `xpTotal` strictly from immutable `gamification_events` and mirrors it to `users.lifetimeXP` (`Task A 20 XP + Daily Goal bonus 25 XP + Perfect Day bonus 50 XP = 95 XP`). Then:
  - Task B (`+30 XP`): `95 → 125`
  - Manual positive behaviour (`+10 XP`): `125 → 135`
  - Manual negative penalty (`-15 pts`): `135 → 135` (0 XP penalty)
  - Reward redemption (`-40 pts`): `135 → 135` (**spending points did NOT reduce `lifetimeXP`**)
- **Ledger counts (no duplicates):** `approvedCompletions: 2`, `behaviourEvents: 2`, `redemptions: 1`.
- **Reload persistence:** Child `/` showed `105` after full page reload.
- **Bug caught by this test:** **`BUG-019` (P0)** — same-day `one-time` tasks without `dueDate` previously crashed `onTaskCompletionWritten` and left points unchanged while notifying `"+20 points"`.

---

## 11B — Real Wallet Balance Reconciliation (Integer Pence)

Family: `qa-11b-[redacted]` | Baseline: Efe `5000p` (`£50.00`), Ada `1000p` (`£10.00`), Can `500p` (`£5.00`), Family goal `goal-11b` (`version: 1`, `targetAmountPence: 10000`, `currentAmountPence: 0`).

| Step (UI Action) | Observed Efe Balance (pence) | Formatted | Side Effect Verified |
| --- | ---: | --- | --- |
| Baseline | `5000` | `£50.00` | — |
| Parent Deposit `+£10.00` (`Manage Wallet`) | **`6000`** | `£60.00` | — |
| Parent Withdrawal `-£5.50` (`Manage Wallet` Withdraw tab)* | **`5450`** | `£54.50` | — |
| Efe sends `£12.25` to Ada → Parent approves (`/review`) | **`4225`** | `£42.25` | Pre-approval stayed `5450`; Ada `1000 → 2225` |
| Efe contributes `£7.25` to `goal-11b` (`/goals/goal-11b`) | **`3500`** | `£35.00` | `goal-11b.currentAmountPence: 0 → 725` |

- **\*UNSUPPORTED OPERATION NOTE:** Child-initiated **wallet cash withdrawal request** is **UNSUPPORTED** in the current UI (`QuickActions.tsx` exposes `Send` to sibling and `Request` money from parent only; child withdrawal requests exist only for personal savings goals). Step 2 therefore used the supported Parent `AddMoneyModal` Withdraw tab and is documented honestly rather than simulated.
- **Reload persistence:** `/wallet` showed `£35.00` after full reload.
- **Created docs:** `walletTransactionDocs: 5`.
- **Bugs caught by this test:** **`BUG-020` (P1)** (`GoalDetail.tsx` hid Contribute from children on `family` goals), **`BUG-021` (P1)** (`Modal.tsx` wasn't portalled; bottom nav blocked taps), **`BUG-022` (P1)** (`firestore.rules` blocked child `family` goal contributions & `lastGoalTxId` wallet debits).

---

## 11C — Real Sibling-to-Sibling Transfer & Double-Click Safety

Family: `qa-11c-[redacted]` | Three simultaneous browser contexts (Deniz, Efe, Ada).

| Child | Before (pence) | After (pence) | Delta |
| --- | ---: | ---: | ---: |
| Efe | `3000` (`£30.00`) | **`2250`** (`£22.50`) | `-750` |
| Ada | `1000` (`£10.00`) | **`1750`** (`£17.50`) | `+750` |
| Can (unaffected) | `500` (`£5.00`) | **`500`** (`£5.00`) | `0` |
| **Family Total** | **`4500`** (`£45.00`) | **`4500`** (`£45.00`) | **`0` (Conserved)** |

- **Double-click safety:** Rapid concurrent clicks on `send-confirm` created **`transferRequestCountAfterDoubleClick: 1`**. Rapid concurrent clicks on `review-approve` produced exactly one transfer.
- **Real-time sync:** Both Efe (`£22.50`) and Ada (`£17.50`) wallets updated live with **no page reload**.

---

## 11D — Real £100 Family Savings Goal & Focus Regression

Family: `qa-11d-[redacted]` | Goal ID: `7OiAfZhmk5008vbhKSfl` (created in UI with `matching: none`).

- **Focus regression:** Typing `'25'` sequentially into **Fixed amount** kept focus (`fixed: true`); typing `'15'` sequentially into **Percentage** kept focus (`percentage: true`).
- **Real UI contributions:**
  - Efe contributes `£20.00` → Efe wallet `5000 → 3000` (`£30.00`)
  - Ada contributes `£15.00` → Ada wallet `3000 → 1500` (`£15.00`)
  - Parent contributes `£25.00` → `goal.currentAmountPence: 6000` (`£60.00`)
- **UI verification after reload:** `£60.00` Saved, `£35.00` Child savings, `£25.00` Parent contributions, progressbar `aria-valuenow="60"`.
- **Contribution docs created:** `3`.

---

## 11E — Real UI Reversals & Audit Trail Preservation

Family: `qa-11e-[redacted]` | Baseline: Efe `100` pts, `5000p` (`£50.00`).

1. Created wallet deposit `+£10.00` (`→ 6000p`), positive behaviour bonus `+10 pts` (`→ 110`), reward redemption `-25 pts` (`→ 85`).
2. Reversed reward redemption from `/history` → `rewardPoints: 85 → 110`.
3. Reversed behaviour bonus from `/family/:childId` Behaviour History (`BUG-023` fix) → `rewardPoints: 110 → 100`.
4. Reversed wallet deposit from `/history` → `wallet.balance: 6000 → 5000`.
5. **Final observed DB state:** `walletRestoredPence: 5000`, `pointsRestored: 100`, `reversalDocs: 3`, originals preserved (`walletTransactions: 3`, `behaviourEvents: 1`, `redemptions: 1`).

- **Bug caught by this test:** **`BUG-023` (P1)** — `MemberProfile.tsx` filtered `behaviourEvents` on `e.userId` instead of `e.childId`, hiding all real behaviour history and blocking reversals.

---

## 14 — Negative-Detection Proof

- Observed balance `3500`: `expect(3500).toBe(3501)` threw.
- Observed points `100`: `expect(100).toBe(105)` threw.

## Unsupported Operations

- **Child-initiated wallet cash withdrawal request:** `UNSUPPORTED` in current UI (parent-only Withdraw tab on `Manage Wallet`; child withdrawals exist for savings goals only).
- **Task completion reversal after approval via `/history`:** Tested via backend `gamification.integration.test.ts` (15/15 PASS); not wired in `/history` UI (`TransactionHistoryScreen` covers financial/redemption entries).
