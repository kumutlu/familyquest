# Queki — Production Readiness Assessment

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting SHA:** `20d1e3a`
- **Deployment Status:** **NOT deployed. NOT pushed to GitHub.**

## 1. Verdict: **NOT READY FOR PRODUCTION**

While **all discovered P0 (`BUG-001`) and P1 (`BUG-002`, `BUG-003`) defects are fixed and verified** — and all frontend unit tests (4,381/4,381), Firestore security rules tests (881/881), architecture tests (111/111), and production builds pass — the verdict is **NOT READY FOR PRODUCTION** pending completion of the following concrete items:

### Blocking / Pre-Release Gates Remaining
1. **Physical-device QA unverified (cannot be proven in emulators):**
   - Real iOS Safari & Android Chrome rear-camera QR scanning (`getUserMedia`, lighting/focus, camera release).
   - Installed PWA standalone mode, app-update transition without logout, and real FCM push notification delivery.
2. **Service Worker lifecycle E2E (`tests/e2e/sw-lifecycle.spec.ts`):** BLOCKED (`e2e-artifacts/` old/new dist bundles missing).
3. **Open P2 Items (`BUG-011`–`BUG-014`):**
   - `BUG-011`: Child `/` wallet chip contrast (`2.54:1`, white on `bg-mint-500`) fails WCAG AA.
   - `BUG-012`: 27 pre-existing `lint-gamification.cjs` boundary violations (Queki v2 UI reading user-doc gamification fields).
   - `BUG-013`: `/history` latency (**9.07s**) under 6-month / 5,019-doc scale needs pagination/windowing.
   - `BUG-014`: `tests/functions/gamification.integration.test.ts` has 3/15 failing assertions (must resolve before any future V4 gamification cutover; keep V4 writers OFF).
4. **Stale Pre-v2 E2E Suite Maintenance (`BUG-018`):** Refresh `onboardingFlow.ts` (7-step → 5-step for `email-verification.spec.ts` & `mobile-onboarding-smoke.spec.ts`), `mobile-family-nav.spec.ts` (`queki-bottom-nav`), `approval.spec.ts`, `goals.spec.ts`, `goalFlow.spec.ts`, `wallets.spec.ts`, `challenge-claim.spec.ts`, `behaviour-petbox.spec.ts`, and `adult-invite.spec.ts` (2 remaining timeouts) so CI E2E gates are 100% green.

## 2. Recommended Release Sequence (Once Gates Above Clear)
1. Deploy **Firestore rules & composite indexes first** (`firestore.rules` incl. `isTrustedManagedChildRead`, `firestore.indexes.json` incl. `join_requests` collection-group index).
2. Deploy **Cloud Functions** (`functions/`) — keep experimental V4 gamification writers **disabled**.
3. Deploy **Frontend Hosting** (`dist/`) via `npm run deploy:production:hosting` after clean CI build.
4. Execute **post-deploy smoke check** on a dedicated disposable QA family (auth, QR generation/scan on real iOS + Android, task approve, reward redeem, wallet deposit/transfer, dark mode, `/history` load).
5. Monitor Firebase Crash/Error logs, Functions error rates, Firestore denied-read metrics, and real-user Web Vitals (LCP, INP, CLS) for 48 hours.

## 3. Rollback Plan
- **Hosting:** Instant rollback to prior Firebase Hosting release in Firebase Console (`queki.app`) — zero data schema impact.
- **Cloud Functions:** Redeploy prior tagged commit `6976a79` (`git checkout 6976a79 -- functions/` in a clean worktree) and verify callable contracts.
- **Firestore Rules:** `isTrustedManagedChildRead(familyId)` is strictly safer than prior rules and backward-compatible for all active managed children; only roll back if unexpected `permission-denied` errors appear for legitimate active child accounts (never weaken cross-family checks).
- **Data Integrity:** Zero destructive migrations or V4 cutover flags are included in this release; no database rollback required.

## 4. Physical-Device Testing Checklist Required Before Go-Live
- [ ] iPhone (iOS Safari + installed PWA): scan real QR printed/displayed on desktop monitor, verify camera releases immediately, verify parent prompt appears without refresh, verify session persists after force-close & reopen.
- [ ] Android phone (Chrome + installed PWA): repeat QR scan, camera permission deny fallback, copy-link join, and notification delivery.
- [ ] Slow 3G/4G network toggle during approval & wallet transfer: confirm zero duplicate points/pence and clean recovery.
- [ ] Visual check of `ThemeShop` dark mode, child wallet chip contrast (after `BUG-011` fix), and 320px Turkish screens on real small devices.
