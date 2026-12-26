# Queki — Feature & Route Coverage Matrix

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting SHA:** `20d1e3a`
- **All 37 Routes Registered in `src/App.tsx`** were verified in Playwright (`tests/e2e/quekiRoutesUxPerfQa.spec.ts`) for non-empty render, redirects, overflow, back/forward navigation, refresh persistence, and invalid-ID recovery. *(Note: `src/App.tsx` has no catch-all `*` 404 route.)*

## 1. Route Coverage Matrix

| # | Route | Public / Unauth | Parent / Owner | Child | Invalid ID / Redirect | Notes |
| --- | --- | :---: | :---: | :---: | :---: | --- |
| 1 | `/login` | PASS (EN/TR 320px dark) | — | — | — | Screenshot `full-qa-12` |
| 2 | `/signup` | PASS | — | — | — | Non-empty, 0 overflow |
| 3 | `/verify-email` | Redirects → `/login` | — | — | — | Verified |
| 4 | `/auth/verify` | PASS | — | — | — | Non-empty |
| 5 | `/auth/action` | PASS | — | — | — | Also verified in `password-reset.spec.ts` |
| 6 | `/join-family` | PASS | — | — | — | Non-empty |
| 7 | `/join` | PASS | — | — | — | Unit-tested in `JoinInvite.test.tsx` |
| 8 | `/invite/:token` | PASS | — | — | Invalid token safe | Adult invite v2 mobile verified separately |
| 9 | `/join/pending` | Redirects → `/login` | — | — | — | Verified |
| 10 | `/no-family` | Redirects → `/login` | — | — | — | Verified |
| 11 | `/join-qr` | PASS | — | — | — | QR scan EN/TR dark 320px verified in Request 1 |
| 12 | `/onboarding` | PASS (422ms cold) | — | — | — | `routing.spec.ts` confirms owner/child skip onboarding |
| 13 | `/privacy` | PASS (5059 chars) | — | — | — | Back/forward/refresh verified |
| 14 | `/terms` | PASS (3234 chars) | — | — | — | Back/forward/refresh verified |
| 15 | `/account-deletion` | PASS (2300 chars) | — | — | — | Non-empty |
| 16 | `/` | Redirects → `/onboarding` | PASS (light/dark) | PASS (light/dark) | — | +19px overflow on child 320px (BUG-015) |
| 17 | `/family` | Redirects → `/login` | PASS | — | — | `dark:text-slate-200` fixed (BUG-003) |
| 18 | `/family/:id` | — | PASS (`/family/child1`) | — | PASS (`/family/nonexistent-child-id`) | Safe fallback |
| 19 | `/family/members/:id` | — | Redirects → `/family` | — | — | Verified |
| 20 | `/tasks` | — | PASS | PASS | — | Scale tested (500 tasks) |
| 21 | `/review` | — | PASS | Blocked | — | Screenshot `full-qa-04` |
| 22 | `/rewards` | — | PASS | PASS | — | Scale tested (500 redemptions) |
| 23 | `/themes` | — | PASS | PASS (dark fixed) | — | `theme-shop.spec.ts` 3/3 PASS; screenshot `full-qa-11` |
| 24 | `/pet-box` | — | PASS | — | — | Non-empty |
| 25 | `/wallet` | — | PASS | PASS | — | Non-empty |
| 26 | `/wallets` | — | PASS | **Blocked → `/`** | — | Screenshot `full-qa-05` |
| 27 | `/goals` | — | PASS | PASS | — | Fixed/Percent cursor focus regression PASS |
| 28 | `/goals/:goalId` | — | PASS (`/goals/goal1`) | — | PASS (`/goals/nonexistent-goal-id`) | Safe fallback |
| 29 | `/notifications` | — | PASS | PASS | — | Scale tested (1,000 notifications) |
| 30 | `/history` | — | PASS | PASS | — | `"Auction"` £4.00 vs 500-pt PASS; 9.07s scale (BUG-013) |
| 31 | `/settings` | — | PASS | PASS | — | Owner hint fixed (BUG-006); dup heading logged (BUG-016) |
| 32 | `/settings/family` | — | Redirects → `/settings` | — | — | Verified |
| 33 | `/continue-setup` | — | PASS | — | — | Non-empty |
| 34 | `/help` | — | PASS | PASS | — | Non-empty |
| 35 | `/help/search` | — | PASS | — | — | Non-empty |
| 36 | `/help/category/:categoryId` | — | PASS | — | PASS (nonexistent) | Safe fallback |
| 37 | `/help/:articleId` | — | PASS | — | PASS (nonexistent) | Safe fallback |

## 2. Feature Coverage Summary

| Feature Area | Unit Tests | Rules Tests | Backend Emulator | E2E Browser | Status |
| --- | :---: | :---: | :---: | :---: | :---: |
| Authentication & Password Reset | PASS | PASS | PASS | `password-reset.spec.ts` (Chromium + WebKit) | **PASS** |
| Email Verification | PASS | PASS | PASS | `email-verification.spec.ts` stale 7-step helper | **PARTIAL** (needs 5-step helper update) |
| Onboarding & QR Pairing | PASS | PASS (881/881) | PASS | `quekiFullOnboardingQrQa` (Request 1) + `routing.spec.ts` | **PASS** |
| Adult Invitation v2 | PASS | PASS | PASS | `adult-invite.spec.ts` **10/12 PASS** on `iphone-390x844` (2 timeouts) | **PARTIAL** |
| Family Management / Lifecycle | PASS | PASS (incl. 7 revoked states) | PASS | `quekiFullAppQa`, `quekiLargeDataQa` | **PASS** |
| Tasks & Real-Time Sync | PASS | PASS | PASS | `quekiFullAppQa` + `theme-shop` hold-to-complete | **PASS** |
| Approvals (`/review`) | PASS | PASS | PASS | `quekiFullAppQa` live both parents (`approval.spec.ts` pre-v2 stale) | **PARTIAL** |
| Gamification & XP | PASS | PASS | 967/969 (12/15 `gam.int`) | `quekiFullAppQa` math + `theme-shop` | **PARTIAL** (BUG-012, BUG-014) |
| Rewards & Redemptions | PASS | PASS | PASS | `quekiFullAppQa`, `quekiLargeDataQa` | **PASS** |
| Wallets & Sibling Transfers | PASS | PASS | PASS | `quekiFullAppQa`, `quekiLargeDataQa` (`wallets.spec` copy drift) | **PASS** |
| Savings Goals & Focus Regression | PASS | PASS | PASS | `goals.spec.ts:51` + `quekiFullAppQa` | **PASS** |
| Theme Shop & Customization | PASS | PASS | PASS | `theme-shop.spec.ts` 3/3 + `profile-edit.spec.ts` 2/2 | **PASS** |
| Pet Box & Family Challenges | PASS | PASS | PASS | `challenge-claim` / `behaviour-petbox` pre-v2 stale | **PARTIAL** (unit+rules pass) |
| Notifications | PASS | PASS | PASS | `quekiLargeDataQa` (1,000 docs), `notif-center` 89px vs >100px | **PASS** (minor test threshold) |
| History & `"Auction"` Regression | PASS | PASS | PASS | `quekiFullAppQa` PASS; scale 9.07s (BUG-013) | **PASS** (perf P2) |
| Dark Mode & Mobile UX | PASS (5/5 static) | — | — | `quekiRoutesUxPerfQa` + `appearance-dark` (2 open P2/P3) | **PARTIAL** (BUG-011, BUG-015) |
| PWA / Service Worker Update | Unit PASS | — | — | `sw-lifecycle.spec.ts` **BLOCKED** (`e2e-artifacts/` missing) | **BLOCKED** |
| Large Data (6 Months / 5,019 docs) | — | — | — | `quekiLargeDataQa.spec.ts` PASS (£250 exact, 0 errors) | **PASS** |
| Physical Device Camera / iOS Safari PWA | — | — | — | Not executable in emulator lab | **BLOCKED** (manual QA req.) |
