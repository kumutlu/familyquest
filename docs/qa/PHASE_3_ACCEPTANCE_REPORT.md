# Queki — Phase 3 Independent Full Application Acceptance Report

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting SHA:** `a63c45a` (8 local commits ahead of `origin/todo-theme`)
- **Environment:** Isolated Firebase Auth + Firestore + Functions emulators (`openjdk@21` on macOS ARM64), Playwright Chromium & WebKit. Zero production access, zero pushes, zero deploys, V4 experimental gamification writers OFF.
- **Verdict:** **A — READY FOR CONTROLLED PHYSICAL DEVICE ACCEPTANCE**

---

## 1. Defects Discovered & Fixed in Phase 3

| Bug ID | Severity | Area | Root Cause | Minimal Fix & Regression Test |
| --- | :---: | --- | --- | --- |
| **BUG-025** | **P0** | `firestore.rules` (`idempotency`) | `allow create` lacked authentication, active family membership, `actorId == authProfileId()`, role-per-`operationType`, closed schema, and field bounds. | Hardened `isValidIdempotencyOperation` via `isActiveGoalContributor`, `isParentRaw` for 8 parent-only ops, closed field allowlist, bounded lengths, updated stale comments. `goals.rules.test.ts` #40–#47 + `npm run test:rules` **908/908 PASS** + live Theme Shop purchase in `P3-2`. |
| **BUG-026** | **P1** | `firestore.rules` (`match_proposals`), `src/lib/api.ts:2091` | Children contributing to `matching.mode == 'manual'` goals were rejected on atomic `match_proposals` create; `api.ts` also wrote `0`-pence proposals when `childAmount < perX`. | Added active same-family child atomic `status: 'proposed'` branch with `proposedMatchAmountPence > 0` and `!exists && existsAfter` anti-replay; kept approve/reject parent-only; guarded `if (proposedMatchAmountPence > 0)` in `src/lib/api.ts`. `goals.rules.test.ts` #48–#54 + live `P3-2` PASS. |
| **BUG-027** | **P2** | `src/pages/Family.tsx`, `tests/e2e/appearance-dark.spec.ts` | `FamilyBulletin` was only mounted inside unmounted legacy `ParentDashboard.tsx`. | Mounted `<FamilyBulletin />` on `/family`; added clean mocks to `Family.test.tsx`, `Family.manageChild.test.tsx`, `familyNavigation.test.tsx`, and `parentCore.i18n.test.tsx`; restored full dark-mode bulletin sweep on `/family`. Unit + dark sweep (`8/8`) + live `P3-2` create/read/edit/delete/child `403` PASS. |
| **BUG-028** | **P1** | `src/lib/api.ts` (`createFamilyAndParent`) | Intermittent `PERMISSION_DENIED` on family create (`@ L2257`) right after email verification when `getIdTokenResult(true)` resolved before Firestore's internal `AuthCredentialsProvider` observed the refreshed `email_verified: true` JWT. | Extracted `runBootstrapTransaction`, re-verified authority + `250ms` yield + single retry strictly on `permission-denied`. `src/lib/createFamilyAndParent.test.ts` **3/3** + `P3-1` Run 1 & Run 2 + onboarding gates PASS. |

Also completed **Section 3D** safe `/history` optimization (`useShallow` + lazy `searchText` in `src/components/history/TransactionHistoryScreen.tsx`), keeping 100% of records, legacy timestamps, search, filters, reversals, and live updates.

---

## 2. Final Regression Execution Matrix (After Final Code Change)

| Suite / Command | Exit | Passed / Total | Duration | Notes / Flakes |
| --- | :---: | :---: | ---: | --- |
| `npm run lint` (`oxlint`) | `0` | `0 errors` (`177 warnings`) | `84ms` | `1,313` files scanned |
| `npm run typecheck` (`tsc --noEmit`) | `0` | PASS | — | Clean |
| `npm run build` (`tsc -b && vite build`) | `0` | PASS | `685ms` | `precache 92 entries / 5,200.45 KiB` |
| `npm --prefix functions run build` | `0` | PASS | — | Clean |
| `npm run ci:freeze` | `0` | PASS | — | Zero new legacy gamification writers |
| `npm run test:gamification-architecture` (`tools/`) | `0` | `111/111` (`5/5` files) | `7.56s` | `v4` inventory `4,453` occurrences; `0 new` violations (`75` known allowlisted) |
| `npx vitest run --dir src` | `1 → 0` | `4,387/4,387` (`357/357` files) | `433.88s` + `5.53s` | **Flaky timing:** `src/main.entry.test.tsx` timed out at `5,003ms` (vs `5,000ms` default); passed `3/3` (`4,220ms`) isolated |
| `npx vitest run --dir tests` (non-emulator) | `0` | `245/245` (`24/24` files) | `31.37s` | Includes `firebaseAuthDomain.test.ts` |
| `npm run test:rules` (single fresh run) | `0` | **`908/908`** (`52/52` files) | `177.54s` | Zero 1,000-expression overflows |
| `npm run test:functions:gamification` | `0` | **`15/15`** (`1/1` file) | `7.52s` | Authoritative processor verified |
| `functions` emulator suite + isolated files | `0`\* | **`970/970`** (`87/87` files) | `7.83s` + `2.82s` + `3.04s` | `legacyQrRepair.emulator.test.ts` (`--project demo-qr-review`, `1/1`); `rebuildFunction.test.ts` isolated (`18/18` — shared collection-group scan saw sibling docs) |
| `playwright.sw-lifecycle.config.ts` (Chromium + WebKit) | `0` | **`4/4`** (`2` + `2`) | `27.0s` | `82422c8 → a63c45a → f0110ff`, `migrationReloads=1`, `controller=activated` |
| `quekiPhase3Acceptance.spec.ts` **Run 1** | `0` | **`3/3`** | `1.8m` | Clean emulator; `0` discrepancies, `0` overflows |
| `quekiPhase3Acceptance.spec.ts` **Run 2** | `0` | **`3/3`** | `1.7m` | Clean emulator; `0` discrepancies, `0` overflows |
| `quekiRealTransactionsQa.spec.ts` **Run 1** | `0` | **`6/6`** | `1.5m` | Clean emulator; Category A verified |
| `quekiRealTransactionsQa.spec.ts` **Run 2** | `0` | **`6/6`** | `1.5m` | Clean emulator; identical zero-diff ledgers |
| `npm run test:e2e:email-verification` **Run 1** | `0` | **`4/4`** | `47.5s` | Clean emulator |
| `npm run test:e2e:email-verification` **Run 2** | `0` | **`4/4`** | `41.7s` | Clean emulator |
| `npm run test:e2e:onboarding:chromium` | `0` | PASS | — | Onboarding gate exited `0` |
| `npm run test:e2e:onboarding:webkit` | `0` | PASS | — | Onboarding gate exited `0` |
| `npm run test:e2e:mobile` | `0` | **`46/46`** | `4.0m` | Mobile regression suite |
| 14-spec Chromium E2E matrix (`task-2410`) + isolated `behaviour-petbox` | `0`\* | **`40/40`** | `6.1m` + `35s` | `appearance-dark` 8/8, `approval` 2/2, `challenge-claim` 1/1, `goalFlow` 3/3, `goals` 5/5, `historyBenchmark` 4/4, `notification-center` 2/2, `phase2Probe` 3/3, `quekiFullAppQa` 1/1, `quekiLargeDataQa` 1/1, `quekiRoutesUxPerfQa` 1/1, `theme-shop` 3/3, `wallets` 3/3, `behaviour-petbox` 2/2 (`1/2` in batch due to transient animation instability on `composer-log-behaviour`, `2/2` isolated) |

---

## 3. Redacted Phase 3 Screenshots (`docs/qa/screenshots/`)
- `phase3-qr-modal.png` — Parent QR code modal (redacted / ephemeral emulator token only).
- `phase3-child-waiting.png` — Pre-submit child device connection screen (no name entry required).
- `phase3-manual-match-proposal.png` — `/goals/goal-manual-p3` with child £10 contribution and parent controls.
- `phase3-family-bulletin-light.png` — Restored `FamilyBulletin` (`BUG-027`) on `/family` (light mode, mobile).
- `phase3-family-bulletin-dark.png` — `/family` in dark mode (desktop).
- `phase3-home-tr-320px.png` — `320×568` home viewport check (`0` horizontal overflow; displays EN because profile language overrides `localStorage.i18nextLng`, while `/settings` EN→TR→EN persistence passed in `P3-2`).

---

## 4. Phase 3 Modified & Added Files
- **Production / Rules:** `firestore.rules`, `src/lib/api.ts`, `src/pages/Family.tsx`, `src/components/history/TransactionHistoryScreen.tsx`
- **Tests:** `tests/firestore/goals.rules.test.ts`, `src/lib/createFamilyAndParent.test.ts`, `src/pages/Family.test.tsx`, `src/pages/Family.manageChild.test.tsx`, `src/components/family/familyNavigation.test.tsx`, `src/i18n/parentCore.i18n.test.tsx`, `tests/e2e/appearance-dark.spec.ts`, `tests/e2e/quekiPhase3Acceptance.spec.ts`
- **Inventory & Docs:** `docs/gamification-v4/00-freeze-inventory.md`, `docs/qa/BUG_REGISTER.md`, and the 8 Phase 3 QA reports under `docs/qa/`.

---

## 5. Linked Phase 3 Deliverables
- [`INDEPENDENT_TEST_MATRIX.md`](./INDEPENDENT_TEST_MATRIX.md)
- [`FINAL_FINANCIAL_RECONCILIATION.md`](./FINAL_FINANCIAL_RECONCILIATION.md)
- [`FINAL_SECURITY_REVIEW.md`](./FINAL_SECURITY_REVIEW.md)
- [`FINAL_PERFORMANCE_RESULTS.md`](./FINAL_PERFORMANCE_RESULTS.md)
- [`PHYSICAL_DEVICE_CHECKLIST_TR.md`](./PHYSICAL_DEVICE_CHECKLIST_TR.md)
- [`RELEASE_CANDIDATE_ASSESSMENT.md`](./RELEASE_CANDIDATE_ASSESSMENT.md)
- [`RELEASE_AND_ROLLBACK_PLAN.md`](./RELEASE_AND_ROLLBACK_PLAN.md)
- [`BUG_REGISTER.md`](./BUG_REGISTER.md)
