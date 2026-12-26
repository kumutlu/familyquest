# Queki — Security Verification & RBAC Report (Updated — Phase 2)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Verification Environment:** Firebase Auth, Firestore, and Cloud Functions Emulators (isolated QA accounts only).
- **Rules Test Result:** `npm run test:rules` — **52/52 test files, 893/893 tests PASSED** (exit `0`).

## 1. Phase 1 Hardening (`BUG-001` — P0)
- Added single-`get()` `isTrustedManagedChildRead(familyId)` across 10 child-scoped `allow read` rules + tightened `wallets/{childId}` `familyId` equality. Verified in `tests/firestore/managedChildReadRbac.rules.test.ts` (12/12 PASS).

## 2. Phase 2 Rules Fixes (`BUG-022` & `BUG-024` — P1)
- **`BUG-022` (`isValidGoalChildContribution` & `wallets/{childId}` `lastGoalTxId` branch):**
  - Added `isActiveGoalContributor(familyId)` checking active family (`lifecycleState != 'deleting'`), active user doc (`lifecycle`/`status`/`disabled`/`loginEnabled`), and `isTrustedManagedChild()` for managed-child custom tokens.
  - Added `isValidChildGoalWalletTx` + `isValidChildGoalWalletDebit` enforcing self-only debit (`authProfileId() == childId`), `balance >= 0`, replay prevention (`!exists(txPath)`), and atomic `getAfter(txPath)` match (`type == 'goal_contribution'`, exact delta).
  - Kept personal `kind: 'child'` goals locked strictly to `authProfileId() == old.get('childId', 'null')`.
  - Verified in `tests/firestore/goals.rules.test.ts` **#30–#39** (regular & managed-child allowed on `family` goals incl. dirty wallets & `auto_match`; sibling personal goal, archived/removed/deleted/disabled-login/`requiresPasswordChange`, cross-family, deleting family, forged/replayed `lastGoalTxId`, metadata edits, and deletes ALL denied).
- **`BUG-024` (`isValidIdempotencyOperation`, line 1695):**
  - Added missing `'goal_match_proposal'` to the allowlist after auditing all 13 `writeIdempotency` calls in `src/lib/api.ts` (no other missing values). `match_proposals` creation remains strictly `isParent(familyId)`.
  - Verified with 2 regression tests in `tests/firestore/goals.rules.test.ts` (`79/79` PASS).

## 3. Pre-Existing Observations Tracked (Non-Regressions)
- `match /idempotency/{operationKey}` `allow create` does not check `isFamilyMember(familyId)` / caller role per `operationType` (left minimal to stay under the 1,000-expression limit; documented in `REMAINING_BLOCKERS.md`).
- `matching.mode == 'manual'` child `match_proposals` creation remains parent-only (`REMAINING_BLOCKERS.md`).

## 4. Gamification Freeze & Architecture Guards
- `npm run ci:freeze`: **PASS** (`FREEZE GUARD: no new legacy gamification writers outside V4 directories.`).
- `npm run test:gamification-architecture`: **PASS** (`tools/` 5/5 files, 111/111 PASS; inventory `4,392`; `75 known, 0 new`).
- Experimental V4 gamification writers remain **disabled**.
