# Queki — Bug Register (Updated — Phase 2 Complete)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting SHA:** `20d1e3a` (Phase 1) → `a66d55b` (Phase 2 start)
- **Severity Scale:** P0 (data loss / incorrect balances / unauthorized access / critical failure), P1 (broken core functionality / failed login / missing approvals / broken sync), P2 (functional inconsistencies / poor recovery / dark-mode contrast / perf bottleneck), P3 (cosmetic / minor UX / stale test harness).

## Summary by Severity (Phase 1 + Phase 2 Cumulative)

| Severity | Discovered | Fixed | Remaining |
| --- | ---: | ---: | ---: |
| **P0** | 2 | **2** | 0 |
| **P1** | 7 | **7** | 0 |
| **P2** | 8 | **8** | 0 |
| **P3** | 7 | **7** | 0 |
| **Total** | **24** | **24** | **0** |

## Detailed Defect Register

| ID | Severity | Status | Component / File | Description & Root Cause | Fix / Evidence |
| --- | :---: | :---: | --- | --- | --- |
| **BUG-001** | **P0** | **FIXED** (P1) | `firestore.rules` | 10 child-scoped `allow read` rules lacked active managed-child verification; `wallets/{childId}` lacked explicit `familyId` equality. | `isTrustedManagedChildRead(familyId)` + `managedChildReadRbac.rules.test.ts` (12/12 PASS). |
| **BUG-002** | **P1** | **FIXED** (P1) | `src/store/useStore.ts` | Profile bootstrap race condition overwriting resolved profile with `null`. | Guard `if (profileResolved && !snapshot.exists())`. `useStore.test.ts` 45/45 PASS. |
| **BUG-003** | **P1** | **FIXED** (P1) | `src/pages/ThemeShop.tsx`, `src/index.css` | Dark-mode invisible text across `/themes`, `/family`, and Tailwind v4 `.dark\:text-*`. | Updated `ThemeShop.tsx` + `.dark\:text-*` overrides in `src/index.css`. |
| **BUG-004** | **P2** | **FIXED** (P1) | `src/design/tokens.css`, `src/index.css`, `SwipeReview.tsx`, `themeTokens.ts` | Missing `@theme`/`.dark` tokens and `bg-gold-50` typo. | Added tokens + fixed `SwipeReview.tsx` + fixed `themeTokens.ts` (`:` regex fixed in Phase 2). |
| **BUG-005** | **P2** | **FIXED** (P1) | `src/lib/bootstrapQueries.ts` | `bootstrapCompositeIndexes` drifted from `firestore.indexes.json`. | Synced `join_requests` `COLLECTION_GROUP` index. |
| **BUG-006** | **P2** | **FIXED** (P1) | `src/pages/Settings.tsx` | Parent/owner card showed child-only `"Name changes need a parent's approval."`. | Gated hint behind `{child && (...)}`. |
| **BUG-007** | **P2** | **FIXED** (P1) | `playwright.mobile.config.ts` | `webServer` omitted `loadEnv('production', ...)`. | Added `loadEnv` matching `playwright.config.ts`. |
| **BUG-008** | **P3** | **FIXED** (P1) | `MascotMessage.tsx`, `MascotBridge.tsx` | Nested `<p>` inside `<p>` hydration warning. | Added `as="span"` prop on `MascotMessage`. |
| **BUG-009** | **P3** | **FIXED** (P1) | `ConnectChildDeviceQrModal.tsx`, `auth.json` | Generic QR error copy fallback. | Added `childQr.errors.generateFailed` (EN/TR). |
| **BUG-010** | **P3** | **FIXED** (P1) | `src/domain/mascot/resolver.ts` | `Number.NaN` coerced to `Date.now()` before `safeLocalHour()`. | Passed raw `now` to `safeLocalHour(now)`. |
| **BUG-011** | **P2** | **FIXED** (P2) | `ChildLivingHome.tsx`, `tokens.css`, semantic components, `themeTokens.ts` | Child wallet chip contrast `2.54:1` (white on `bg-mint-500`). | Switched to `bg-mint-700` (**`5.48:1`**); `bg-xp-700` in `RewardCard`; fixed `:` regex in `themeTokens.ts`. `phase2Probe` PASS; `darkSemanticSurfaces` 5/5 PASS. |
| **BUG-012** | **P2** | **FIXED** (P2) | `src/services/gamification/*` + 10 Queki v2 files | 27 `lint-gamification.cjs` boundary violations. | Created read-only `useGamification`/`useFamilyGamification` facade (`pointsBalance`/`lifetimeXpTotal`). `0 new` violations, `ci:freeze` PASS. |
| **BUG-013** | **P2** | **FIXED** (P2) | `TransactionHistoryScreen.tsx`, `bootstrapQueries.ts`, `App.tsx` | `/history` loaded in `9,068ms` with `5,019` docs. | Pagination (`40`/page), `feed` `limit(100)`, guarded `setSearchTick`. Cold `4,945ms` (`-45%`), warm SPA median `526ms`, Load More `98ms`, `0` dupes. |
| **BUG-014** | **P2** | **FIXED** (P2) | `tests/functions/gamification.integration.test.ts` | 3/15 failing assertions vs authoritative backend. | Reconciled test expectations without enabling V4 writers. **15/15 PASS**. |
| **BUG-015** | **P3** | **FIXED** (P2) | `QuekiBottomNavigation.tsx`, `RoleAwareAction.tsx`, `child-experience.css` | `+19px` overflow on child `/` at `320×568` (`scrollWidth: 339`). | Flex-shrunk nav items + `position: relative` on `.qk-mascot-bridge__character`. `0px` overflow across `320/375/390/393/430` + TR stress test. |
| **BUG-016** | **P3** | **FIXED** (P2) | `src/components/family/FamilySettings.tsx` | Duplicate Family section heading in `/settings`. | Removed inner duplicate `<Section>` heading. `familyHeadingCount === 1`. |
| **BUG-017** | **P3** | **FIXED** (P2) | `ChildLivingHome.tsx`, `src/domain/mascot/messages.ts` | `"HI Morning, Child Leo. Coffee's on me. Sort of."` | Removed redundant `greeting="Hi"` + kid-friendly EN/TR morning copy. |
| **BUG-018** | **P3** | **FIXED** (P2) | `Login.tsx` + E2E/config test suites | Dark divider pill on `/login` + 42 stale E2E/config test failures (`seed.ts`, `seed-mobile.ts`, `onboardingFlow.ts`, etc.). | Flex-hairline divider + updated 5-step onboarding helper, v2 selectors, `emailVerified` on `other@test.com`, `pathToFileURL`, `outputDir` isolation. All suites green. |
| **BUG-019** | **P0** | **FIXED** (P2) | `functions/src/dailyEligibilityAdapter.ts` | Same-day `one-time` tasks without `dueDate` crashed `onTaskCompletionWritten`, dropping points/XP while sending `"+20 points"` notification. | Passed `timezone` into `dueOnDay` and allowed `createdDay === dayKey \|\| addDays(createdDay, 1) === dayKey`. Unit regression + `11A` PASS. |
| **BUG-020** | **P1** | **FIXED** (P2) | `src/pages/GoalDetail.tsx` | Children could not contribute to `family` savings goals in UI. | Enabled `Contribute` for `goal.kind === 'family'`. `GoalDetail.test.tsx` 6/6 + `11B`/`11D` PASS. |
| **BUG-021** | **P1** | **FIXED** (P2) | `src/components/ui/Modal.tsx` | `Modal.tsx` rendered inline; mobile bottom nav intercepted footer taps. | Portalled via `createPortal(..., document.body)`. `Modal.test.tsx` 7/7 + `11B`/`11D` PASS. |
| **BUG-022** | **P1** | **FIXED** (P2) | `firestore.rules` (`isValidGoalChildContribution`, `wallets/{childId}`) | Rules rejected child contributions to `kind: 'family'` goals and direct child `lastGoalTxId` wallet debits (incl. dirty wallets). | Added `isActiveGoalContributor`, `isValidChildGoalWalletTx`, `isValidChildGoalWalletDebit` + 10 rules tests (`#30–#39`). `npm run test:rules` 893/893 PASS. |
| **BUG-023** | **P1** | **FIXED** (P2) | `src/pages/MemberProfile.tsx` | Child Behaviour History filtered `e.userId` instead of `e.childId` and read `title`/`timestamp` instead of `reason`/`createdAt` — always empty, blocking reversals. | Fixed field bindings. `MemberProfile.test.tsx` 12/12 + `11E` + `behaviour-petbox` 2/2 PASS. |
| **BUG-024** | **P1** | **FIXED** (P2) | `firestore.rules` (`isValidIdempotencyOperation`) | `'goal_match_proposal'` missing from idempotency allowlist; parents could never propose a manual match. | Added `'goal_match_proposal'` + 2 rules tests. `npm run test:rules` 893/893 + `goalFlow` 3/3 PASS. |

See [`PHASE_2_REMEDIATION_REPORT.md`](./PHASE_2_REMEDIATION_REPORT.md) and [`REMAINING_BLOCKERS.md`](./REMAINING_BLOCKERS.md) for full details and non-defect limitations.
