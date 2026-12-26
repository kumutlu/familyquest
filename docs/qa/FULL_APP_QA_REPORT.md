# Queki — Full Application QA Report

- **Repository:** `kumutlu/familyquest`
- **Branch:** `todo-theme`
- **Starting Git SHA:** `20d1e3a` (preceded by `origin/todo-theme` `6976a79`)
- **Environment:** macOS 27.2.1 arm64, Node v22.15.0, npm 10.9.2, OpenJDK 21.0.11, Firebase CLI 15.22.1, Playwright 1.61.1 (Chromium & WebKit).
- **Safety:** All tests ran strictly against isolated local Firebase Auth, Firestore, and Cloud Functions emulators using disposable QA accounts (`@example.com` / `@test.com`). Zero production data modified, zero deployments, zero Git pushes, zero experimental V4 writers activated.

## 1. Exact Verification & Test Counts

| Suite | Total | Passed | Failed | Skipped | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| Frontend Unit / Integration (`vitest run --dir src`) | 4,381 | **4,381** | 0 | 0 | 356/356 files passed |
| Root Unit / Config / Theme (`vitest run --dir tests`) | 245 | **244** | 1 | 0 | 23/24 files; sole failure: `firebaseAuthDomain.test.ts` (gitignored `.env` absent) |
| Architecture Tests (`vitest run --dir tools`) | 111 | **111** | 0 | 0 | 5/5 files passed |
| Backend Functions + Emulators (`npm --prefix functions run test`) | 969 | **967** | 2 | 0 | 85/87 files; 2 harness-only (`legacyQrRepair`, `routeResolver` Stage 7 gate) |
| Firestore Security Rules (`npm run test:rules`) | 881 | **881** | 0 | 0 | 52/52 files (+12 new RBAC tests, 0 new 1,000-expr warnings) |
| Gamification Integration (`npm run test:functions:gamification`) | 15 | **12** | 3 | 0 | Pre-existing drift (`BUG-014`) |
| New QA E2E (`quekiFullAppQa`, `quekiRoutesUxPerfQa`, `quekiLargeDataQa`) | 3 | **3** | 0 | 0 | All 37 routes, 2 families, 5,019-doc scale |
| Email Verification & Password Reset (`chromium` + `webkit`) | 4 | **2** | 2 | 0 | `password-reset` 2/2 PASS; `email-verification` stale 7-step helper |
| Modern E2E (`appearance-dark`, `profile-edit`, `routing`) | 16 | **12** | 4 | 0 | `routing` 6/6, `profile-edit` 2/2, `appearance-dark` 4/8 (BUG-011 fixed/logged) |
| Mobile & Adult Invite (`playwright.mobile.config.ts` `iphone-390x844`) | 23 | **10** | 13 | 0 | `adult-invite` 10/12 PASS; `mobile-family-nav` / `mobile-onboarding-smoke` stale v1 selectors |
| Existing Batch A E2E (`wallets`, `goals`, `goalFlow`, `approval`, `theme-shop`, `challenge-claim`, `behaviour-petbox`, `notification-center`) | 21* | **4** | 17 | 0 | `theme-shop` 3/3 PASS; `goals:51` PASS; rest stale pre-v2 selectors (`a[href="/pet-box"]`, etc.) |
| Service Worker Lifecycle (`sw-lifecycle.spec.ts`) | — | — | — | — | **BLOCKED** (`e2e-artifacts/` prebuilt bundles absent) |
| Static Checks (`lint`, `ci:freeze`, `tsc -b`, `vite build`, `functions build`) | 5 | **5** | 0 | 0 | 0 lint errors (170 warnings), 0 TS errors |

*\*Test 22 (`wallets.spec.ts` child redirect check) was covered and verified in `quekiRoutesUxPerfQa.spec.ts`.*

## 2. Key Bugs Fixed in This QA Cycle

- **P0 (`BUG-001`):** Hardened 10 unprotected child-scoped `allow read` rules in `firestore.rules` + tightened `wallets/{childId}` cross-family equality using `isTrustedManagedChildRead(familyId)` via `firestore-rules-author` subagent; added `tests/firestore/managedChildReadRbac.rules.test.ts` (12/12 PASS).
- **P1 (`BUG-002`):** Fixed `src/store/useStore.ts` profile bootstrap race where a slower initial `getDocFromServer` returning `!exists()` overwrote a resolved profile listener.
- **P1 (`BUG-003`):** Fixed dark-mode invisible text across `/themes`, `/family`, and all Tailwind v4 `.dark\:text-*-100/200/300` usages by updating `src/pages/ThemeShop.tsx` and extending `src/index.css` overrides.
- **P2 (`BUG-004`):** Resolved missing `@theme`/`.dark` tokens (`mint-900`, `coral-900`, `primary-950`, `slate-50/100/200`, `rose-50/100`, `emerald-100`, `teal-50`), fixed `bg-gold-50 text-gold-600` typo in `SwipeReview.tsx`, and updated `tests/theme/themeTokens.ts` to parse `@import "./design/tokens.css"`.
- **P2 (`BUG-005`):** Synced `bootstrapCompositeIndexes` in `src/lib/bootstrapQueries.ts` with `firestore.indexes.json` (`join_requests` `COLLECTION_GROUP` index).
- **P2 (`BUG-006`):** Hid `"Name changes need a parent's approval."` hint on owner/parent profile cards in `src/pages/Settings.tsx`.
- **P2 (`BUG-007`):** Fixed missing `loadEnv('production', ...)` in `playwright.mobile.config.ts` that caused blank-screen crashes in clean checkouts.
- **P3 (`BUG-008`–`BUG-010`):** Eliminated nested `<p>` hydration warnings (`MascotMessage`/`MascotBridge`), localized generic QR generation error copy (`ConnectChildDeviceQrModal` EN/TR), and fixed `resolver.ts` `NaN` time-of-day fallback.

## 3. Redacted Visual Evidence (`docs/qa/screenshots/`)

- `full-qa-01-parent-home-desktop-light.png` & `full-qa-02-parent-home-desktop-dark.png` — Parent dashboard light/dark
- `full-qa-03-parent-tasks.png` / `full-qa-04-parent-review.png` / `full-qa-05-parent-wallets.png` / `full-qa-06-parent-goals.png` / `full-qa-07-parent-history.png` / `full-qa-08-parent-settings.png`
- `full-qa-09-child-home-mobile-light.png` & `full-qa-10-child-home-mobile-dark.png`
- `full-qa-11-child-themes-dark.png` — Verified dark-mode contrast fix
- `full-qa-12-login-tr-dark-320.png` — Turkish 320px dark login, zero overflow

*(All screenshots capture synthetic emulator-only accounts; zero PII, tokens, or real user data.)*

## 4. Remaining Risks & Companion Deliverables

- [`FEATURE_COVERAGE_MATRIX.md`](./FEATURE_COVERAGE_MATRIX.md) — All 37 routes & feature status
- [`BUG_REGISTER.md`](./BUG_REGISTER.md) — Complete P0–P3 register (18 discovered, 10 fixed, 8 open)
- [`DATA_INTEGRITY_REPORT.md`](./DATA_INTEGRITY_REPORT.md) — Financial, points, transfer, and History reconciliations
- [`SECURITY_VERIFICATION.md`](./SECURITY_VERIFICATION.md) — Hardened rules & RBAC permission matrix
- [`PERFORMANCE_REPORT.md`](./PERFORMANCE_REPORT.md) — Lab Web Vitals, 6-month scale timings, and bundle sizes
- [`PRODUCTION_READINESS.md`](./PRODUCTION_READINESS.md) — Release sequence, rollback plan, physical-device checklist, verdict
