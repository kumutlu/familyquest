# Queki — Security Verification & RBAC Report

- **Repository:** `kumutlu/familyquest` (`todo-theme`)
- **Starting SHA:** `20d1e3a`
- **Verification Environment:** Firebase Auth, Firestore, and Cloud Functions Emulators (isolated QA accounts only; zero production access or mutations).
- **Rules Test Result:** `npm run test:rules` — **52/52 test files, 881/881 tests PASSED** (+12 new RBAC tests in `tests/firestore/managedChildReadRbac.rules.test.ts`, 0 new 1,000-expression warnings; pre-existing expected-denial stderr count unchanged at 175).

## 1. Critical Finding & Hardening Applied (`firestore.rules`)

During the Full-App QA RBAC audit of `firestore.rules`, **10 child-scoped `allow read` rules** were found to verify only `isAuthenticated() && resource.data.<childField> == authProfileId()` without verifying whether a managed-child caller is still active, unarchived, undeleted, and login-enabled (`isTrustedManagedChildCaller()` / `isActiveManagedChildDoc()`). Because Firebase ID tokens remain valid for up to 1 hour after revocation, an archived, removed, deleted, or login-disabled managed child holding a previously issued token could continue reading these collections directly via the Firestore SDK:

| Collection | Prior Gap | Hardening Applied |
| --- | --- | --- |
| `families/{familyId}/redemptions/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/wallet_transactions/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/transfer_requests/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/money_requests/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/petbox_requests/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/goal_requests/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/profile_update_requests/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/notification_state/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/daily_progress/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/gamification_summaries/{id}` | Missing managed-child status/family check | `isTrustedManagedChildRead(familyId)` |
| `families/{familyId}/wallets/{childId}` | Already checked `isTrustedManagedChild()`; tightened explicit cross-family equality | Added `request.auth.token.get('familyId', '') == familyId` |

Helper added (single cached `get()` on `users/{childId}`, zero extra reads for parents/unauthenticated callers, fully compatible with `list` queries):

```javascript
function isTrustedManagedChildRead(familyId) {
  return isAuthenticated()
    && (!isManagedChildCaller()
      || (isTrustedManagedChildCaller() && request.auth.token.get('familyId', '') == familyId));
}
```

Already-protected collections confirmed via audit (`isFamilyMember(familyId)` or equivalent): `announcements`, `notifications` (existing docs), `push_tokens` (existing docs), `notification_deliveries`, `notification_reads`, `gamification_events*`, `gamification_state*`, `tasks`, `task_completions`, `behaviour_events`, `rewards`, `savings_goals` (+ subcollections), `feed`, `challenges`, `funds`, `fund_transactions`, `reversals`, `reversal_events`, `avatar_unlocks`, `theme_purchases`, `themes`, `idempotency`.

> **Minor Follow-Up Note:** `families/{familyId}/join_requests/{requestId}` retains `isFamilyMember(familyId) || (isAuthenticated() && resource.data.uid == authProfileId())` (adult/joiner self-read, left intentionally minimal).

## 2. Role & Access Control Permission Matrix

| Capability / Resource | Owner | Parent | Managed Child (Active) | Archived / Removed / Disabled Child | Unauthenticated | Family B Member |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| Read own family tasks / rewards / goals | Allow | Allow | Allow | **Deny** | Deny | **Deny** |
| Read own `wallets`, `wallet_transactions`, `redemptions`, `transfer_requests`, `money_requests`, `petbox_requests`, `goal_requests`, `profile_update_requests`, `notification_state`, `daily_progress`, `gamification_summaries` | Allow | Allow | Allow (own only) | **Deny** (7 states verified) | Deny | **Deny** |
| Read sibling's private wallet / redemption / request docs | Allow | Allow | **Deny** | **Deny** | Deny | **Deny** |
| Approve own task / transfer / money / QR request | Allow | Allow | **Deny** | **Deny** | Deny | **Deny** |
| Directly edit `rewardPoints` / `lifetimeXP` / `wallets.balance` | Guarded (`getAfter` ledger) | Guarded (`getAfter` ledger) | **Deny** | **Deny** | Deny | **Deny** |
| Change family ownership / delete family | Allow (Owner) | **Deny** | **Deny** | **Deny** | Deny | **Deny** |
| Generate child QR pairing token (`generateChildQrToken`) | Allow | Allow | **Deny** | **Deny** | Deny | **Deny** |
| Approve child QR pairing request | Allow | Allow | **Deny** | **Deny** | Deny | **Deny** |
| Change child display name without approval | Allow | Allow | **Deny** (routes to approval) | **Deny** | Deny | **Deny** |
| Save starter/owned cosmetic avatar directly | Allow | Allow | Allow (verified `profile-edit.spec.ts`) | **Deny** | Deny | **Deny** |

## 3. Emulator Security Verification Evidence

- **`tests/firestore/managedChildReadRbac.rules.test.ts` (12/12 PASS):** Verifies both `getDoc` and filtered `getDocs` across all 11 child-scoped collections for active child (allow own, deny sibling, deny cross-family even with matching `childId`), parent (allow), unauthenticated (deny), and all 7 revoked/inactive managed-child states (`lifecycle: 'archived'`, `lifecycle: 'removed'`, `disabled: true`, `hasLogin: true && loginEnabled: false`, `status: 'disabled'`, `status: 'deleted'`, missing `users/{childId}`).
- **Cross-family QR denial (`tests/e2e/quekiFullAppQa.spec.ts`):** Family B owner calling `generateChildQrToken` with Family A child ID received HTTP error (`ok === false`). Family A owner received an opaque token containing neither `familyId` nor `childId`.
- **Route isolation (`tests/e2e/quekiRoutesUxPerfQa.spec.ts`):** Child forced navigation to `/wallets` redirected to `/` without exposing `Child Wallets`.
- **Profile approval boundary (`tests/e2e/profile-edit.spec.ts`):** Child display-name change routes for parent approval; cosmetic starter avatar saves directly without approval request.
- **QR token / credential redaction:** All tokens, passwords, recovery links, and emails in QA logs and docs are redacted or synthetic emulator-only values (`@example.com` / `@test.com`).

## 4. Gamification Freeze & Architecture Guards

- `npm run ci:freeze`: **PASS** (`FREEZE GUARD: no new legacy gamification writers outside V4 directories.`).
- `tools/architecture/writer-inventory.test.ts`: **3/3 PASS** (allowlisted `childQrOnboarding.ts` for `new_child_join` zero-balance init only — verified lines 662–663 never mutate existing balances).
- `vitest run --dir tools`: **5/5 files, 111/111 PASS**.
- `node scripts/gamification-inventory.cjs --check`: **PASS** (`docs/gamification-v4/00-freeze-inventory.md` refreshed).
- `node tools/eslint-rules/lint-gamification.cjs`: **27 pre-existing violations** (Queki v2 UI files reading `rewardPoints` / `currentStreak` / `xpTotal` outside `src/services/gamification/`). Allowlist was **not** extended; logged in `BUG_REGISTER.md` (BUG-012) as P2 architecture debt.
