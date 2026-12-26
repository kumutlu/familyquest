# Queki — Production Readiness Assessment (Updated — End of Phase 2)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting SHA (Phase 2):** `a66d55b`
- **Deployment Status:** **NOT deployed. NOT pushed to GitHub.**

## 1. Phase 2 Verdict: **READY FOR INDEPENDENT FULL APPLICATION ACCEPTANCE TEST**

> **Important:** Per Phase 2 instructions, this phase does **not** declare production readiness. All 24 tracked defects (`BUG-001`–`BUG-024`), including 6 newly discovered P0/P1 production bugs (`BUG-019`–`BUG-024`), are fixed and verified across unit, rules, backend emulator, Service Worker lifecycle, and Category A real UI + backend E2E suites.

## 2. Remaining Pre-Production Requirements (After Independent Acceptance Test)
1. **Physical-device QA (unverifiable in emulators):**
   - Real iOS Safari & Android Chrome rear-camera QR scanning (`getUserMedia`, focus, immediate release).
   - Installed PWA standalone launch, real app-update transition without logout, and OS-level FCM push notifications.
   - Cellular / flaky network recovery and dynamic OS font-scaling spot-checks at `320px` (EN & TR).
2. **Tracked Follow-Up Decisions (`docs/qa/REMAINING_BLOCKERS.md`):**
   - Schema normalization backfill on mixed `createdAt`/`timestamp` `wallet_transactions` & `redemptions` for server-side cursor pagination.
   - Decision on child-initiated wallet cash withdrawal request (`UNSUPPORTED` in UI).
   - Decision on child-triggered `matching.mode == 'manual'` `match_proposals` rules.
   - Targeted `match /idempotency/{operationKey}` security-rule hardening.
   - Mount or retire legacy `FamilyBulletin` (currently unmounted in Queki v2).

## 3. Recommended Release Sequence (Once Independent Acceptance & Physical-Device QA Pass)
1. Deploy **Firestore rules & composite indexes first** (`firestore.rules`, `firestore.indexes.json`).
2. Deploy **Cloud Functions** (`functions/`) — keep experimental V4 gamification writers **disabled**.
3. Deploy **Frontend Hosting** (`dist/`) via `npm run deploy:production:hosting`.
4. Run post-deploy smoke test on a disposable QA family and monitor Crash/Error logs, Functions errors, denied Firestore reads, and real-user Web Vitals (LCP, INP, CLS) for 48 hours.

## 4. Rollback Plan
- **Hosting:** Roll back to prior Firebase Hosting release in Console (`queki.app`).
- **Cloud Functions:** Redeploy prior tagged commit `6976a79` (`git checkout 6976a79 -- functions/` in a clean worktree).
- **Firestore Rules:** All Phase 1 & Phase 2 rule updates (`isTrustedManagedChildRead`, `isActiveGoalContributor`, `isValidChildGoalWalletDebit`, `goal_match_proposal`) are strictly safer/backward-compatible; roll back only if unexpected legitimate denials appear.
- **Data Integrity:** Zero destructive migrations or V4 cutover flags included.
