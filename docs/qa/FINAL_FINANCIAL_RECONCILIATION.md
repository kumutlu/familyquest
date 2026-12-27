# Queki — Final Financial & Points Reconciliation (Phase 3)

- **Verification Standard:** Strictly **Category A** (authenticated real UI action → production-equivalent emulator backend → independent Firestore REST read before & after → reload/cross-device check). Zero local-arithmetic substitutes.
- **Discrepancies:** **0**
- **Duplicate Operations:** **0**
- **Lost Transactions:** **0**

---

## 1. Multi-Device 30-Day Simulation Reconciliation (`P3-2`, 5 Simultaneous Contexts)

Measured independently across **two clean emulator runs** (`quekiPhase3Acceptance.spec.ts` Run 1 & Run 2 — identical outcomes):

### Family A Final State (Deniz, Mert, Efe, Ada, Can)

| Account / Entity | Baseline | Operations Executed via Real UI | Expected | Actual Firestore | Diff |
| --- | ---: | --- | ---: | ---: | ---: |
| **Efe — `rewardPoints`** | `100` | Task A (`+20`), Bonus (`+10`), Penalty (`-15`), Reward redeem (`-40`), Theme Shop `Calm Meadow` (`-40`), Reward refund (`+40`), Bonus reversal (`-10`) | **`65`** | **`65`** | **`0`** |
| **Ada — `rewardPoints`** | `100` | None | **`100`** | **`100`** | **`0`** |
| **Can — `rewardPoints`** | `50` | None | **`50`** | **`50`** | **`0`** |
| **Efe — Wallet (pence)** | `5000` (£50.00) | Deposit (`+1000`), Parent withdraw (`-550`), Transfer to Ada (`-750`, double-clicked), Manual goal contrib (`-1000`), Deposit reversal (`-1000`) | **`2700`** (£27.00) | **`2700`** (£27.00) | **`0`** |
| **Ada — Wallet (pence)** | `2000` (£20.00) | Transfer from Efe (`+750`), Manual goal contrib (`-1000`) | **`1750`** (£17.50) | **`1750`** (£17.50) | **`0`** |
| **Can — Wallet (pence)** | `1000` (£10.00) | Manual goal contrib (`-50`, below `perX=100` guard) | **`950`** (£9.50) | **`950`** (£9.50) | **`0`** |
| **Manual Match Goal (`goal-manual-p3`)** | `0` (£0.00) | Efe (`+1000`), Parent approved match (`+500`), Ada (`+1000`), Parent rejected match (`+0`), Can (`+50`, no £0 proposal) | **`2550`** (£25.50) | **`2550`** (£25.50) | **`0`** |
| **Family C Control Wallet** | `9900` (£99.00) | Untouched (isolation check) | **`9900`** | **`9900`** | **`0`** |

### Authoritative Document Counts (`P3-2`)
- `transfer_requests`: **`1`** (despite rapid double-click on both Efe `Confirm` and Mert `Approve`)
- `reversals`: **`3`** (wallet deposit, reward redemption, behaviour bonus; originals preserved)
- `match_proposals`: **`2`** (`1` approved, `1` rejected; Can's £0.50 below-`perX` contribution created **0** zero-pence proposals)
- `themes/calm/purchases/efeUid` (canonical) & `users/efeUid/theme_purchases/calm` (mirror): **`1`** (`costPoints: 40`)

---

## 2. Dedicated Real Transactions Suite (`quekiRealTransactionsQa.spec.ts` — Verified Twice)

Both Run 1 (`1.5m`) and Run 2 (`1.5m`) passed **6/6** with identical zero-discrepancy ledgers:

### `11A` — Points & `lifetimeXP` (`qa-11a-1798375806661`)

| Step | Expected `rewardPoints` | Actual `rewardPoints` | Actual `lifetimeXP` | Summary `xpTotal` |
| --- | ---: | ---: | ---: | ---: |
| Baseline (seeded fixture) | `100` | **`100`** | `500` | — |
| Task A approved (`+20`) | `120` | **`120`** | `95`\* | `95` |
| Task B approved (`+30`) | `150` | **`150`** | `125` | `125` |
| Manual behaviour reward (`+10`) | `160` | **`160`** | `135` | `135` |
| Manual behaviour penalty (`-15`) | `145` | **`145`** | `135` | `135` |
| Reward redeemed (`-40`) | `105` | **`105`** | **`135`** (unchanged!) | **`135`** |

> **\*`lifetimeXP` Note (Authoritative Backend Behavior):** When `11A` seeded `users/{uid}.lifetimeXP: 500` without backing `gamification_events` ledger docs, the authoritative Cloud Function gamification processor recomputed `lifetimeXP` from the canonical event ledger + daily completion bonus (`+75` daily bonus + `+20` Task A = **`95`**), matching `gamification_summaries.xpTotal` (`95`) exactly. Every subsequent event incremented cleanly (`95 → 125 → 135`), and neither the `-15` penalty nor the `-40` redemption reduced `lifetimeXP`.

### `11B` — Wallet Reconciliation (`qa-11b-1798375832357`)
- `5000p` (£50.00) → Deposit `+1000p` (`6000p`) → Parent withdrawal `-550p` (`5450p`) → Sibling transfer to Ada `-1225p` (`4225p`; Ada `2225p`) → Savings contribution `-725p` (**`3500p` = £35.00**; goal `725p`).
- `wallet_transactions`: **`5`** docs. All integer minor units; **0** rounding error.
- *(Note: Step 2 executed via Parent `AddMoneyModal → Withdraw` tab because child-initiated wallet cash withdrawal request is `UNSUPPORTED` in UI.)*

### `11C` — Sibling Transfer + Double-Click Safety (`qa-11c-1798375841880`)
- Before: Efe `3000p`, Ada `1000p`, Can `500p` (**Total `4500p`**)
- Efe sends `750p` (£7.50) to Ada with rapid double-click on both `Confirm` and `Approve`.
- After: Efe **`2250p`**, Ada **`1750p`**, Can **`500p`** (**Total `4500p`**)
- `transfer_requests` count: **`1`**.

### `11D` — £100 Savings Goal + Focus Regression (`qa-11d-1798375876704`)
- Target `10000p` (£100.00). Efe `-2000p` (`5000 → 3000`), Ada `-1500p` (`3000 → 1500`), Parent `+2500p` → Saved **`6000p` (£60.00, `60%`)**.
- Contribution docs: **`3`**. Fixed & Percentage inputs retained focus while typing (`true` / `true`).

### `11E` — Reversals & Audit Preservation (`qa-11e-1798375884669`)
- Reversed reward redemption, behaviour bonus (via `/family/:childId`, `BUG-023` fix), and wallet deposit.
- Wallet restored to **`5000p`**, points restored to **`100`**, **`3`** distinct reversal docs created, and **all original docs preserved** (`wallet_transactions: 3`, `behaviour_events: 1`, `redemptions: 1`).

### `14` — Negative Detection Proof
- Independent REST assertions explicitly throw when fed wrong expected values (`3500 !== 3501`, `100 !== 105`), proving assertions are non-tautological.
