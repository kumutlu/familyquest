# Queki — Remaining Blockers, Limitations & Pre-Acceptance Notes

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Phase:** End of Phase 2 (Corrective Engineering)
- **Status:** All executable Phase 2 P0/P1/P2/P3 defects (`BUG-011`–`BUG-024`) are fixed and verified. The items below are **honestly documented constraints, pre-existing architectural limitations, or physical-device requirements** that cannot be safely resolved inside Phase 2 without broader product/migration decisions.

---

## 1. Mixed Timestamp Schema on `wallet_transactions` & `redemptions` (Perf Follow-Up)
- **Impact:** Cold reload of `/history` with `5,019` seeded docs improved **45%** (`9,068ms → 4,945ms`; warm SPA median `526ms`), but initial Firestore reads still load all `wallet_transactions` and `redemptions` docs (e.g., `1,000` + `500` at 6-month scale).
- **Why not changed:** `tests/firestore/bootstrapQueries.rules.test.ts:64-67` pins that legacy docs contain `createdAt`-only while v2 docs contain `timestamp`-only (and `redemptions` may omit `redeemedAt`). Adding single-field `orderBy` + `limit()` would silently omit legacy records from Firestore query results.
- **Recommended path:** Run a separate, reviewed schema normalization backfill adding a canonical timestamp field on historical docs, then switch `walletTransactions`/`redemptions` to cursor-paginated queries.

## 2. Child-Initiated Wallet Cash Withdrawal Request (`UNSUPPORTED` in UI)
- **Impact:** Section `11B` Step 2 requested a child-initiated wallet cash withdrawal request. `QuickActions.tsx` only offers `Send` (to sibling) and `Request` (money *from* parent). Parent withdrawals work via `Manage Wallet → Withdraw`. Child withdrawal requests exist only for personal savings goals (`WithdrawalRequestModal`).
- **Action needed:** Product decision on whether child-initiated cash withdrawal requests should be added before release.

## 3. Manual Matching Goals (`matching.mode == 'manual'`) — Child Write Path
- **Observation (from `firestore-rules-author` during `BUG-022` audit):** When a child contributes to a goal whose `matching.mode == 'manual'`, `applyGoalContribution` (`src/lib/api.ts:2092`) attempts to create a `match_proposals` doc, while `isValidMatchProposalCreate` in `firestore.rules` requires `isParent(familyId)`.
- **Note:** Auto-match (`matching.mode == 'auto'`) and no-match (`none`) goals work for both regular and managed children (tested in `goals.rules.test.ts` #30–#33), and parent-created manual match proposals now work after `BUG-024`.
- **Action needed:** Decide whether child-triggered manual match proposals should be created via a Cloud Function or allowed with strict shape checks in `firestore.rules`.

## 4. `match /idempotency/{operationKey}` Rule Hardening Observation
- **Observation (from `firestore-rules-author` during `BUG-024` audit):** `allow create: if isValidIdempotencyOperation(familyId, operationKey);` does not currently check `isFamilyMember(familyId)`, caller role per `operationType`, or field allowlist/string size limits (and the comment above `isValidIdempotencyOperation` is stale). Left unchanged in Phase 2 to stay minimal and keep multi-write Goal transactions under Firestore's 1,000-expression limit.
- **Action needed:** Track as a targeted security-rules hardening task during independent acceptance review.

## 5. Legacy `FamilyBulletin` Unmounted in Queki v2
- **Impact:** `<FamilyBulletin />` (`Create announcement`) is currently only rendered inside `src/components/parent/ParentDashboard.tsx`, which is no longer mounted in live routing (replaced by `ParentLivingHome.tsx`).
- **Action needed:** Either mount `FamilyBulletin` in a Queki v2 parent surface or formally retire the dead legacy component and its dark-mode test branch.

## 6. Minor WebKit Emulator Transport Log (Onboarding Gate)
- **Detail:** `onboarding:webkit` passed **19/19 functional tests** with **0 writeErrors**, logging 1 benign `Listen` transport abort (`WebChannelConnection RPC 'Listen' stream transport errored`) during `"Refresh after family creation (before completion) resumes without duplicates"` as WebKit aborted the open stream during `page.reload()`.
- **Note:** `onboarding:chromium` passed **19/19** with `0 writeErrors` and `0 listenErrors`.

## 7. Pre-Existing Baseline Gamification Lint (`75 known violations`)
- **Detail:** All 27 Phase 1 Queki v2 violations (`BUG-012`) are **resolved** (`0 new` violations). The remaining `75` violations across `15` pre-existing allowlisted files were intentionally left untouched per freeze policy. V4 experimental gamification writers remain **disabled**.

## 8. Physical-Device QA Still Required (Cannot Be Proven in Emulators)
- Real **iOS Safari & Android Chrome** rear-camera QR scanning (`getUserMedia`, autofocus, low-light readability, immediate camera release).
- Installed **PWA standalone mode** launch, real app-update prompt/reload without logout, and OS-level **FCM push notification** delivery.
- Real cellular / flaky 3G–4G reconnection during approvals, sibling transfers, and QR pairing.
- Visual contrast spot-check of `child-balance-chip` (`5.48:1`), dark-mode screens, and `320px` Turkish layout with OS dynamic text scaling on physical phones.
- **Note on Service Worker Lifecycle:** `tests/e2e/sw-lifecycle.spec.ts` passed **4/4** in the final clean run (Chromium **2/2** + WebKit **2/2**, `controller=activated`), though an earlier run observed WebKit briefly reporting `controller.state === 'activating'` immediately after navigation before settling.
