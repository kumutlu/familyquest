# Queki — Release & Rollback Plan (Phase 3 Candidate)

> **NOTE:** This document is a deployment and rollback runbook **only**. No deployment, push, merge, production configuration change, or production migration has been executed during Phase 3.

---

## 1. Pre-Deploy Gates

Before deploying any production target, verify all of the following:

1. Physical-device acceptance checklist ([`PHYSICAL_DEVICE_CHECKLIST_TR.md`](./PHYSICAL_DEVICE_CHECKLIST_TR.md)) signed off with zero P0/P1 defects.
2. Owner approves release scope and verifies `gamification-v4` feature flags remain **disabled** (V4 experimental writers must stay OFF).
3. Clean working tree on intended release commit with all CI/regression checks green:
   - `npm run lint` (`0` errors)
   - `npm run typecheck`
   - `npm run build`
   - `npm --prefix functions run build`
   - `npm run ci:freeze`
   - `npm run test:gamification-architecture` (`0 new` violations)
   - `npm run test:rules` (`52/52` files, `908/908` tests)
   - `npm run test:functions:gamification` (`15/15`)
   - `playwright.sw-lifecycle.config.ts` (`4/4`, Chromium + WebKit)
4. Record the currently deployed Firebase Hosting release ID, Firestore Rules release timestamp, and Cloud Functions commit SHA for rollback reference.

---

## 2. Strict Deployment Dependency Order

Deploy targets sequentially — **never** deploy Hosting before Rules and Functions that the new client depends on.

### Step 1 — Firestore Indexes
```bash
firebase deploy --only firestore:indexes --project <PROJECT_ID>
```
- Verify in Firebase Console → Firestore → Indexes that all indexes (including `join_requests` `COLLECTION_GROUP`) reach **Enabled** before deploying Rules/Hosting.

### Step 2 — Firestore Security Rules
```bash
firebase deploy --only firestore:rules --project <PROJECT_ID>
```
- Activates hardened `BUG-025` `isValidIdempotencyOperation` and `BUG-026` `isValidMatchProposalCreate` (child atomic manual-match proposal + parent-only approval) alongside `BUG-001`–`BUG-024` protections.
- **Compatibility note:** Existing deployed clients using `writeIdempotency()` already send the exact closed schema validated by `BUG-025` (`operationType`, `actorId`, `requestHash`, `status`, `resultRef`, `createdAt`, `expiresAt`, optional `goalId`/`amountPence`/`clientReqId`).

### Step 3 — Cloud Functions (V4 Writers OFF)
```bash
firebase deploy --only functions --project <PROJECT_ID>
```
- Verify `STAGE7_GATE1_ARTIFACT` / V4 cutover flags remain disabled in production config.
- Verify no unintended deletion/migration/repair jobs are triggered.
- Confirm function health and error logs stay clean for 5–10 minutes after deployment.

### Step 4 — Firebase Hosting (Frontend + Service Worker)
```bash
npm run build
firebase deploy --only hosting --project <PROJECT_ID>
```
- Wait for Hosting CDN propagation.
- Ships: `BUG-026` `proposedMatchAmountPence > 0` guard in `src/lib/api.ts`, `BUG-027` restored `FamilyBulletin` on `/family`, `BUG-028` single-retry `permission-denied` token propagation guard in `createFamilyAndParent`, and Section 3D `useShallow` + lazy `searchText` `/history` optimization.

---

## 3. Post-Deploy Smoke Checks (Dedicated QA Family Only)

1. Fresh browser incognito: open production URL → confirm no infinite loader, no console errors, manifest & `sw.js` load `200 OK`.
2. Existing installed PWA: refresh/reopen → confirm single controlled update reload with authentication preserved.
3. Dedicated QA parent logs in → `/family` shows `FamilyBulletin` → create & delete test announcement.
4. Dedicated QA child opens `/` and `/wallet` → balance chip readable, zero horizontal overflow at mobile width.
5. Verify QR pairing modal opens & renders SVG (do not share token).
6. Monitor Cloud Logging (`europe-west1`) for elevated `PERMISSION_DENIED`, `DEADLINE_EXCEEDED`, or `onTaskCompletionWritten` failures during the first 30 minutes.

---

## 4. Rollback Plan (Do NOT Execute Unless Triggered)

### Trigger Conditions
- Any elevated `PERMISSION_DENIED` rate affecting legitimate onboarding, goals, wallets, or Theme Shop.
- Any incorrect point/wallet calculation, duplicate transaction, or failed child QR pairing.
- Service worker update loop or blank screen on installed PWAs.

### Rollback Sequence (Reverse Order)
1. **Hosting:** In Firebase Console → Hosting → Release History, roll back immediately to the pre-deploy release ID captured in Section 1.4.
2. **Cloud Functions:** Check out the previous release SHA (`a63c45a` or last known-good production SHA), rebuild `functions`, and redeploy:
   ```bash
   git checkout <PREVIOUS_PROD_SHA>
   npm --prefix functions run build
   firebase deploy --only functions --project <PROJECT_ID>
   ```
3. **Firestore Rules:** Roll back via Firebase Console → Firestore → Rules → History (one-click revert to previous snapshot) or deploy the previous SHA's `firestore.rules`.
4. **Firestore Indexes:** Keep additive indexes in place during rollback; do not delete indexes until clients stop querying them.
5. **Data Safety:** Do **not** run destructive scripts or rewrite financial/points history documents during rollback. Any erroneous ledger effect must be addressed with compensating reversal records after incident triage.
