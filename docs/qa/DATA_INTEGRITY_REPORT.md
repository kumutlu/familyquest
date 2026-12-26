# Queki — Data Integrity & Reconciliation Report

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting SHA:** `20d1e3a`
- **Scope:** Isolated Firebase emulators only (zero production data accessed or modified; zero experimental V4 writers enabled).

## 1. Financial Reconciliation (Exact Integer Minor Units — GBP Pence)

All monetary amounts in Queki wallets, sibling transfers, and savings goals are represented as integer minor units (pence). No floating-point rounding drift was observed.

### A. Single Child Wallet Arithmetic Sequence (Baseline Verification)
| Step | Delta (pence) | Expected Balance (pence) | Formatted | Verification |
| --- | ---: | ---: | --- | --- |
| Starting balance | 0 | 5000 | £50.00 | PASS |
| Deposit | +1000 | 6000 | £60.00 | PASS |
| Withdrawal | -550 | 5450 | £54.50 | PASS |
| Sibling transfer out | -1225 | 4225 | £42.25 | PASS |
| Savings goal contribution | -725 | 3500 | £35.00 | PASS |

### B. Sibling-to-Sibling Transfer Conservation
| Child | Before (pence) | Transfer | After (pence) | Formatted |
| --- | ---: | ---: | ---: | --- |
| Efe (14) | 3000 (£30.00) | -750 (-£7.50) | 2250 | £22.50 |
| Ada (11) | 1000 (£10.00) | +750 (+£7.50) | 1750 | £17.50 |
| Can (8) | 500 (£5.00) | 0 | 500 | £5.00 |
| **Total Family Value** | **4500 (£45.00)** | **0** | **4500** | **£45.00** (Conserved) |

### C. Live Emulator UI Financial Evidence
- **Goals Mobile Create Flow (`tests/e2e/goals.spec.ts:51`):** Parent created `"Seeded Holiday"` with target `£100.00` and fixed parent seed `£30.00`; UI confirmed `£30.00` saved. **PASS (5.3s)**.
- **Goals Focus & Progress (`tests/e2e/quekiFullAppQa.spec.ts`):**
  - Target `£100.00`, contributed `£60.00` (60%) displayed accurately after reload.
  - Cursor focus remained inside both **Fixed amount** (`"25"`) and **Percentage** (`"15"`) inputs while typing sequentially (zero jump back to Title input).
- **Theme Shop Real Purchase (`tests/e2e/theme-shop.spec.ts`):**
  - Theme of the Week (`Space Explorer`) applied free without granting ownership and expired safely.
  - Real purchase deducted points once, granted ownership, applied theme, and persisted across full reload. **PASS (3/3)**.
- **6-Month Scale Simulation Wallet Conservation (`tests/e2e/quekiLargeDataQa.spec.ts`):**
  - 5 children × `£50.00` (`5000p`) across 1,000 wallet transactions -> authoritative Firestore REST sum = **`25000p` (`£250.00`)**, exact match to expected `25000p`. **PASS**.
- **Duplicate Wallets / Profiles Check (`tests/e2e/quekiFullAppQa.spec.ts`):**
  - Family A contained exactly **3** child wallets (`Efe`, `Ada`, `Can`) — zero duplicate wallets or profiles created.

## 2. Gamification Points & Lifetime XP Reconciliation

### A. Numerical Sequence Check
| Step | Spendable Δ | Spendable Balance | Lifetime XP Δ | Lifetime XP |
| --- | ---: | ---: | ---: | ---: |
| Start (seeded) | 0 | 100 | 0 | 500 |
| Task A approved | +20 | 120 | +20 | 520 |
| Task B approved | +30 | 150 | +30 | 550 |
| Manual behaviour reward | +10 | 160 | +10 | 560 |
| Manual penalty | -15 | 145 | 0 | 560 |
| Reward redemption | -40 | **105** | 0 | **560** |

> Spending 40 points on a reward reduces spendable points (`145 -> 105`) without reducing `lifetimeXP` (`560`).

### B. Backend Emulator Tests (`npm --prefix functions run test` with Firestore + Auth emulators)
- **85/87 files, 967/969 tests PASSED** — including `avatarUnlock`, `behaviour`, `dayFinalization`, `manualAdjustment`, `repository`, `reversal`, `rewardRedemption`, `taskApproval`, `adultInvitations`, `childLogin`, `familyDeletion`, and `stage7`.
- **2 harness-only failures (documented in `BUG_REGISTER.md`):**
  - `legacyQrRepair.emulator.test.ts`: omits `FIREBASE_WEB_API_KEY` / `verifyPassword` stub when calling `signInChildImpl`.
  - `routeResolver.emulator.test.ts`: correctly halted by Stage 7 safety guard (`Stage7BlockedError: gate2: migration marker absent`).

### C. `tests/functions/gamification.integration.test.ts` (`npm run test:functions:gamification`)
- **12/15 PASSED, 3 FAILED** (pre-existing drift in the legacy/emulator integration test):
  1. `projectionStatus` expected `'rebuilding'`, received `'rebuild_required'`.
  2. Eligibility snapshot expected `{ 'task-1': 20 }`, received `{ 'task-1': 20, today: 99 }` (check day-boundary/UTC handling for tasks created "today"!).
  3. Checkpoint rebuild expected `'published'`, received `'current'`.
  *(Flagged as BUG-014 — P1/P2 investigation item prior to enabling any future V4 gamification cutover.)*

## 3. History Distinguishability & Audit Trail (`"Auction"` Regression)
- Seeded two same-title events in Family A (`tests/e2e/quekiFullAppQa.spec.ts`):
  - `"Auction"` — `£4.00` (`400p`) cash withdrawal (`wallet_transactions`)
  - `"Auction"` — `500`-point reward redemption (`redemptions`)
- Verified `/history` rendered **both** events and clearly distinguished `£4.00` cash from `500` points without collapsing or overwriting audit history. **PASS**.

## 4. Bootstrap & Index Integrity Fixes Applied
- **`src/lib/bootstrapQueries.ts`:** Added missing `join_requests` `COLLECTION_GROUP` composite index (`uid ASC, status ASC`) to match `firestore.indexes.json` (`tests/config/firestoreIndexes.test.ts` PASS).
- **`src/store/useStore.ts`:** Fixed race condition where a slower initial `getDocFromServer` returning `!exists()` after `onSnapshot` already resolved a valid user profile overwrote `currentUser` with `[Profile] not-found` (`tests/store/useStore.test.ts` 45/45 PASS).
