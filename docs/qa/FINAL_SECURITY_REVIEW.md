# Queki — Final Security Review (Phase 3 Independent Acceptance)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Environment:** Isolated Firebase Auth + Firestore + Functions emulators only. Zero production access or offensive testing against live services.
- **Rules Suite Result:** `npm run test:rules` → **52/52 test files, 908/908 tests PASS** (single fresh exit-`0` run, `177.54s`).

---

## 1. Phase 3 Security Fixes Verified

### BUG-025 (P0/P1) — `match /idempotency/{operationKey}` Hardening
- **File:** `firestore.rules` (`isValidIdempotencyOperation`, L1695–L1725; `match /idempotency/{operationKey}`, L2670–L2676).
- **Previous Gap:** `allow create` checked only `operationType`, `status`, and timestamps — missing authentication, active family membership, `actorId == authProfileId()`, role-per-`operationType`, closed schema, and bounded string lengths.
- **Hardened Controls:**
  - `isAuthenticated()` and `operationKey` length `1..200`.
  - Closed `hasAll` / `hasOnly` allowlist (`operationType`, `actorId`, `requestHash`, `status`, `resultRef`, `createdAt`, `expiresAt`, optional `goalId`, `amountPence`, `clientReqId`).
  - `data.actorId == authProfileId()`, `data.status == 'completed'`, server timestamps (`request.time`).
  - Bounded lengths: `requestHash` `1..128`, `resultRef` `1..256`, optional `goalId`/`clientReqId` `1..128`, optional `amountPence` `is int && >= 0`.
  - Role-per-`operationType`:
    - Active member ops: `goal_create`, `goal_contribution`, `goal_contribution_request`, `goal_withdrawal_request`, `theme_purchase`.
    - Parent-only ops (`isParentRaw(familyId)`): `goal_parent_contribution`, `goal_withdrawal_approve`, `goal_purchased`, `goal_returned`, `goal_cancelled`, `goal_deleted`, `goal_match_proposal`, `goal_match_approve`.
  - Active same-family membership via `isActiveGoalContributor(familyId)` (rejects archived, removed, deleted, disabled-login, `requiresPasswordChange`, and cross-family callers, and enforces `isTrustedManagedChild()` for managed-child tokens).
  - Updates and deletes always denied (`false`).
- **Expression Budget:** Zero 1,000-expression overflows across single- and multi-write Goal and Theme Shop transactions (`themeShop.rules.test.ts` + `themeShop.clientParity.integration.test.ts` + `goals.rules.test.ts` 94/94 PASS).
- **Regression Evidence:** `tests/firestore/goals.rules.test.ts` tests `#40–#47` + live Theme Shop purchase verified in `P3-2`.

### BUG-026 (P1) — Manual Goal Matching Child Proposal Rules
- **File:** `firestore.rules` (`isValidMatchProposalCreate`, L1623–L1649; `match /match_proposals/{proposalId}`, L2656–L2661) + `src/lib/api.ts:2091` (`if (proposedMatchAmountPence > 0)`).
- **Hardened Controls:**
  - Parent branch preserved (`proposedMatchAmountPence >= 0 && isParent(familyId)`).
  - Child branch allows **only** active same-family contributors (`isActiveGoalContributor(familyId)`) to create a `status: 'proposed'` match proposal with `proposedMatchAmountPence > 0` atomically inside the **same transaction** as a brand-new `child_contribution` (`!exists(contribPath) && existsAfter(contribPath)` anti-replay check, `ownerId == authProfileId()`, `type == 'child_contribution'`) on a goal whose `matching.mode == 'manual'`.
  - `isValidMatchProposalUpdate` and `manual_match` contribution creation remain strictly parent-only.
- **Live Acceptance Evidence (`P3-2`):**
  - Efe contributed £10.00 → atomic proposal (`proposedMatchAmountPence: 500`, `status: 'proposed'`) created.
  - Child self-approve via Firestore REST (`PATCH status: 'approved'` with Efe's ID token) → **`403 Forbidden`**.
  - Deniz approved once → goal incremented +£5.00 once; double-approve prevented.
  - Ada contributed £10.00 → Deniz rejected → goal unchanged.
  - Can contributed £0.50 (`50p < perX 100p`) → succeeded with zero £0.00 proposal created.

---

## 2. Independent Role × Collection Permission Matrix

| Collection / Action | Owner | Parent | Managed Child (active) | Regular Child (active) | Archived / Removed / Disabled | Unauthenticated | Other Family |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `families/{id}` read | Allow | Allow | Allow | Allow | Deny | Deny | Deny (`403`) |
| `families/{id}` create | Allow (verified email) | Allow (verified email) | Deny | Deny | Deny | Deny | N/A |
| `families/{id}` identity/currency/tz update | Allow | Deny | Deny | Deny | Deny | Deny | Deny |
| `users/{childId}` read | Allow | Allow | Self + active family | Self + active family | Self only / Deny | Deny | Deny (`403`) |
| `users/{childId}` modify `rewardPoints`/`lifetimeXP` directly | Deny (tx-gated) | Deny (tx-gated) | Deny | Deny | Deny | Deny | Deny |
| `families/{id}/wallets/{childId}` read | Allow | Allow | Self only | Self only | Deny | Deny | Deny (`403`) |
| `families/{id}/wallets/{childId}` child goal debit | Allow (tx) | Allow (tx) | Valid tx only | Valid tx only | Deny | Deny | Deny |
| `families/{id}/idempotency/{key}` create | Active member/parent op | Active member/parent op | Member ops only | Member ops only | Deny | Deny | Deny |
| `families/{id}/idempotency/{key}` update/delete | Deny | Deny | Deny | Deny | Deny | Deny | Deny |
| `match_proposals` create (`status: 'proposed'`) | Allow | Allow | Atomic w/ own manual-goal contrib | Atomic w/ own manual-goal contrib | Deny | Deny | Deny |
| `match_proposals` approve / reject | Allow | Allow | Deny (`403`) | Deny (`403`) | Deny | Deny | Deny |
| `announcements` (`FamilyBulletin`) create/edit/delete | Allow | Allow | Deny (`403`) | Deny (`403`) | Deny | Deny | Deny |
| `announcements` read | Allow | Allow | Audience-scoped | Audience-scoped | Deny | Deny | Deny |
| Child QR pairing approval (`approveChildQrJoinRequest`) | Allow | Allow | Deny | Deny | Deny | Deny | Deny |
| Child QR token pre-approval auth session | N/A | N/A | **0 auth keys** | **0 auth keys** | Deny | Blocked | Deny |
| Cross-family wallet reads (`P3-1` & `P3-2`) | N/A | N/A | N/A | N/A | N/A | Deny | **`403`** both ways |

---

## 3. Additional Verification Highlights
- **QR Token Secrecy (`P3-1`):** Decoded SVG payload via real `jsQR` contained neither `familyAId` nor `efeId`. Zero Firebase auth tokens in child `localStorage` before parent approval.
- **Original Child Identity Preservation (`P3-1`):** After parent approved live inside `LiveChildPairing`, Efe auto-logged in with the exact original profile ID and wallet balance, `duplicateChildrenCreated: 0`, persisting across reload.
- **Legacy QR Repair (`legacyQrRepair.emulator.test.ts` on `demo-qr-review`):** **1/1 PASS** (`2.82s`).
- **Pre-existing non-security note:** No secrets, QR tokens, OOB codes, or passwords are stored in any `docs/qa/` file.
