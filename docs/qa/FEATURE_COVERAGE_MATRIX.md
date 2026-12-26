# Queki — Feature & Route Coverage Matrix (Updated — Phase 2)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **All 37 Routes** in `src/App.tsx` were verified for render, redirects, overflow, navigation, and invalid-ID recovery in Phase 1 (`quekiRoutesUxPerfQa.spec.ts`), and all Phase 2 defect areas were re-verified in `phase2Probe.spec.ts`, `historyBenchmark.spec.ts`, `quekiRealTransactionsQa.spec.ts`, and the full E2E matrix.

## Feature Coverage Summary (Phase 2 Final)

| Feature Area | Unit Tests | Rules Tests | Backend Emulator | E2E Browser | Status |
| --- | :---: | :---: | :---: | :---: | :---: |
| Authentication & Password Reset | PASS | PASS | PASS | `email-verification` + `password-reset` **4/4** (Chromium + WebKit) | **PASS** |
| Onboarding & QR Pairing | PASS | PASS (893/893) | PASS (`legacyQrRepair` 1/1) | `onboarding:chromium` **19/19**, `onboarding:webkit` **19/19**, `quekiFullOnboardingQrQa` (P1) | **PASS** |
| Adult Invitation v2 | PASS | PASS | PASS | `adult-invite` **24/24** (`390` + `430`) | **PASS** |
| Family Management / Lifecycle | PASS | PASS | PASS | `mobile-family-nav` **16/16**, `quekiFullAppQa`, `quekiLargeDataQa` | **PASS** |
| Tasks & Real-Time Sync | PASS | PASS | PASS (`BUG-019` fixed) | `quekiRealTransactionsQa` `11A`, `quekiFullAppQa` | **PASS** |
| Approvals (`/review`) | PASS | PASS | PASS | `approval` PASS, `quekiRealTransactionsQa` `11A`/`11B`/`11C` | **PASS** |
| Gamification & XP | PASS | PASS | **15/15** (`BUG-014` fixed) | `quekiRealTransactionsQa` `11A` (Category A), `ci:freeze` & arch `0 new` (`BUG-012` fixed) | **PASS** |
| Rewards & Redemptions | PASS | PASS | PASS | `quekiRealTransactionsQa` `11A`/`11E`, `Rewards.colourSemantics` 8/8 | **PASS** |
| Wallets & Sibling Transfers | PASS | PASS (`BUG-022` fixed) | PASS | `wallets` **3/3**, `quekiRealTransactionsQa` `11B`/`11C` (Category A) | **PASS** *(child cash withdrawal req. `UNSUPPORTED`)* |
| Savings Goals & Manual Match | PASS | PASS (`BUG-022`/`BUG-024`) | PASS | `goals` **5/5**, `goalFlow` **3/3**, `quekiRealTransactionsQa` `11D` (`BUG-020`/`BUG-021` fixed) | **PASS** *(child manual-match proposal note in `REMAINING_BLOCKERS.md`)* |
| Reversals & Behaviour History | PASS (`BUG-023`) | PASS | PASS | `quekiRealTransactionsQa` `11E` (3 reversals), `behaviour-petbox` **2/2** | **PASS** |
| Theme Shop & Customization | PASS | PASS | PASS | `theme-shop` **3/3**, `profile-edit` **2/2** | **PASS** |
| Family Challenges | PASS | PASS | PASS | `challenge-claim` **1/1** | **PASS** |
| Notifications | PASS | PASS | PASS | `notification-center` **1/1** (`89px >= 60px`), `quekiLargeDataQa` | **PASS** |
| History & Scale Perf | PASS (29/29) | — | — | `historyBenchmark` **4/4** (`5019-docs` cold `4,945ms`, SPA `526ms`), `"Auction"` PASS | **PASS** |
| Dark Mode, Contrast & Mobile UX | PASS (5/5) | — | — | `appearance-dark` **8/8** (`FamilyBulletin` unmounted in v2), `phase2Probe` **2/2** (`5.48:1`, 0px overflow) | **PASS** |
| PWA / Service Worker Update | Unit PASS | — | — | `sw-lifecycle.spec.ts` **4/4** (Chromium 2/2 + WebKit 2/2) | **PASS** |
| Physical Device Camera / Push / Standalone PWA | — | — | — | Not executable in emulator lab | **REQUIRED BEFORE PROD** |
