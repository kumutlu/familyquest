# Queki — Independent Test Matrix (Phase 3)

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Routes Audited:** All **37 routes** registered in `src/App.tsx`.
- **Verification Key:**
  - **Cat A:** Authenticated user + real UI + real business logic + emulator DB mutation + independent Firestore REST read + cross-account/reload check.
  - **Rules/Unit:** Verified via Firestore Rules (`52/52`, `908/908`), `src` (`357/357`, `4,387/4,387`), `functions/src` (`87/87`, `970/970`), `tools` (`5/5`, `111/111`), or `tests` (`24/24`, `245/245`).
  - **Physical:** Requires real iOS/Android hardware (see [`PHYSICAL_DEVICE_CHECKLIST_TR.md`](./PHYSICAL_DEVICE_CHECKLIST_TR.md)).

---

## 1. Complete 37-Route Coverage (`src/App.tsx`)

| # | Route | Access | Phase 3 Verification | Evidence |
| ---: | --- | --- | --- | --- |
| 1 | `/login` | Public | **Cat A** | `P3-1` pw-reset re-login; `email-verification` 4/4×2 |
| 2 | `/signup` | Public | **Cat A** | `P3-1` clean Deniz registration |
| 3 | `/verify-email` | Auth (unverified) | **Cat A** | `P3-1` OOB verify; `email-verification` 4/4×2 |
| 4 | `/auth/verify` | Public | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 5 | `/auth/action` | Public | **Cat A** | `email-verification` 4/4×2 (verify + pw reset) |
| 6 | `/join-family` | Public / Auth | **E2E** | `quekiRoutesUxPerfQa.spec.ts`; onboarding/QR suite |
| 7 | `/join` | Public / Auth | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 8 | `/invite/:token` | Public / Auth | **Cat A** | `P3-1` invalid token alert (`"This invitation link is not valid."`); `adultInvitations.emulator.test.ts` 3/3 |
| 9 | `/join/pending` | Auth | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 10 | `/no-family` | Auth | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 11 | `/join-qr` | Public | **Cat A** | `P3-1` decoded SVG link, zero pre-approval auth session, auto login |
| 12 | `/onboarding` | Public / Auth | **Cat A** | `P3-1` 5-step S1→S2→S3→S6→S7→P1 (3 manual kids); `onboarding:chromium` & `webkit` |
| 13 | `/` | Parent / Child | **Cat A** | `P3-1`, `P3-2`, `P3-3` 8-viewport sweep, `mobile` 46/46, `appearance-dark` |
| 14 | `/family` | Parent / Child | **Cat A** | `P3-1` View Efe → QR; `P3-2` **`FamilyBulletin` (BUG-027)** live create/read/edit/delete |
| 15 | `/family/:id` | Parent / Child | **Cat A** | `P3-2` & `11E` behaviour bonus reversal (`BUG-023`) |
| 16 | `/family/members/:id` | Redirect → `/family` | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 17 | `/tasks` | Parent / Child | **Cat A** | `P3-2` Efe holds to complete; `11A` Task A/B; `mobile` 46/46 |
| 18 | `/review` | Parent only | **Cat A** | `P3-2` Mert live approval without reload + double-click transfer approval |
| 19 | `/rewards` | Parent / Child | **Cat A** | `P3-2` & `11A` 40-pt reward redemption w/ `lifetimeXP` invariance |
| 20 | `/themes` | Child / Parent | **Cat A** | `P3-2` Calm Meadow 40-pt purchase (canonical + mirror docs + reload); `theme-shop.spec.ts` |
| 21 | `/pet-box` | Parent / Child | **E2E** | `behaviour-petbox.spec.ts` |
| 22 | `/wallet` | Child / Parent | **Cat A** | `P3-2` & `11B`/`11C` sibling transfer + live Ada update |
| 23 | `/wallets` | Parent | **Cat A** | `P3-2` & `11B` deposit (+£10) & parent withdraw (-£5.50) |
| 24 | `/goals` | Parent / Child | **Cat A** | `11D` create £100 family goal + Fixed/Percent focus regression |
| 25 | `/goals/:goalId` | Parent / Child | **Cat A** | `P3-2` **manual match proposal (`BUG-026`)** approve/reject/below-`perX`; `11D` £60/60% |
| 26 | `/notifications` | Parent / Child | **E2E** | `notification-center.spec.ts` |
| 27 | `/history` | Parent / Child | **Cat A** | `P3-2` & `11E` reversals; `P3-3` 5k+ warm perf; `historyBenchmark.spec.ts` |
| 28 | `/settings` | Parent / Child | **Cat A** | `P3-2` EN→TR→EN language persistence; `appearance-dark` |
| 29 | `/settings/family` | Redirect → `/settings#family-section` | **Unit + E2E** | `familyNavigation.test.tsx` + `quekiRoutesUxPerfQa.spec.ts` |
| 30 | `/continue-setup` | Auth | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 31 | `/help` | Auth | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 32 | `/help/search` | Auth | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 33 | `/help/category/:categoryId` | Auth | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 34 | `/help/:articleId` | Auth | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 35 | `/privacy` | Public | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 36 | `/terms` | Public | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |
| 37 | `/account-deletion` | Public | **E2E** | `quekiRoutesUxPerfQa.spec.ts` |

---

## 2. Core Feature Area Matrix

| Feature Area | Status | Method | Notes / Limitations |
| --- | :---: | --- | --- |
| Authentication & Password Reset | **FULLY VERIFIED** | Cat A | Includes `BUG-028` token-propagation single-retry fix + unit test (3/3) |
| Onboarding (5-step + 3 manual kids) | **FULLY VERIFIED** | Cat A | Chromium & WebKit onboarding gates PASS; 0 duplicates |
| Child QR Pairing & Approval | **PARTIALLY VERIFIED** | Cat A + **Physical** | Real `jsQR` SVG decode + live modal approval verified; real camera hardware still required |
| Family Management & Bulletin (`BUG-027`) | **FULLY VERIFIED** | Cat A | Restored on `/family`; create/read/edit/delete + child `403` verified |
| Invitations (Adult & Invalid Token) | **FULLY VERIFIED** | Cat A + Emulator | Invalid token alert verified; `adultInvitations.emulator.test.ts` 3/3 PASS |
| Tasks & Live Dual-Parent Approvals | **FULLY VERIFIED** | Cat A | `taskToChildMs: 987`, `completionToSecondParentMs: 1,339` |
| Rewards & Redemptions | **FULLY VERIFIED** | Cat A | Deducts points once; `lifetimeXP` unchanged |
| Gamification Engine & Freeze | **FULLY VERIFIED** | Cat A + Integration | `15/15` integration; `0 new` lint violations; V4 writers remain OFF |
| Wallets & Pocket Money | **PARTIALLY VERIFIED** | Cat A | Deposit/withdraw/transfer/goal verified; **child-initiated cash withdrawal request is `UNSUPPORTED` in UI** |
| Sibling-to-Sibling Transfers | **FULLY VERIFIED** | Cat A | Double-click safe (`1` req doc), exact minor-unit math, live sibling update |
| Savings Goals & Manual Matching (`BUG-026`) | **PARTIALLY VERIFIED** | Cat A | Child £10 proposal, approve/reject, below-`perX` guard & child `403` verified; **`Goals.tsx` UI does not yet expose `matching.mode: 'manual'` selector** |
| Pet Box | **FULLY VERIFIED** | E2E + Rules | `behaviour-petbox.spec.ts` |
| Theme Shop | **FULLY VERIFIED** | Cat A | Canonical + mirror purchase docs + reload persistence + hardened `BUG-025` idempotency |
| Family Challenges & Quests | **FULLY VERIFIED** | E2E + Functions | `challenge-claim.spec.ts` |
| Notifications | **PARTIALLY VERIFIED** | E2E + **Physical** | In-app notifications verified; OS-level FCM push requires real device |
| History & Reversals | **FULLY VERIFIED** | Cat A | 3 reversal types (deposit, redemption, behaviour bonus), originals preserved |
| Settings & Localization (EN/TR) | **FULLY VERIFIED** | Cat A | Language toggle persistence, light/dark modes, 8-viewport sweep |
| Security & Rules Matrix (`BUG-025`) | **FULLY VERIFIED** | Rules + Cat A | `52/52` files, `908/908` tests PASS; cross-family `403` both ways |
| PWA / Service Worker Update | **PARTIALLY VERIFIED** | Chromium + WebKit + **Physical** | `4/4` PASS (`82422c8 → a63c45a → f0110ff`); Home Screen standalone install requires real phone |
| Performance (5k+ docs) | **FULLY VERIFIED** (lab) | 5-run Emulator | Real production Firestore latency still requires post-launch monitoring |
| Mobile UX (320px–1920px) | **PARTIALLY VERIFIED** | Browser + **Physical** | `0` overflows across all 8 viewports; OS dynamic text scaling requires real phone |

---

## 3. Unsupported / Not Yet Exposed Features (Honestly Reported)
1. **Child-initiated wallet cash withdrawal request:** `QuickActions.tsx` offers `Send` (to sibling) and `Request` (money *from* parent); cash withdrawal is parent-initiated via `Manage Wallet → Withdraw`. Child withdrawal requests exist only for personal savings goals (`WithdrawalRequestModal`).
2. **Manual matching policy selector in `Goals.tsx`:** The Create Goal modal exposes `None` / `Fixed` / `Percentage` (auto-seed), while `matching.mode: 'manual'` is supported by `api.ts` and `firestore.rules` (and tested end-to-end via fixture policy in `P3-2`).
