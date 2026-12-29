// ---------------------------------------------------------------------------
// FAMILYQUEST — CLOUD FUNCTIONS ENTRY POINT
// ---------------------------------------------------------------------------
//
// Trusted backend only. These functions run with the Admin SDK and are NOT
// subject to client security rules. They are the single place push delivery
// is triggered, keeping the existing business notification system untouched.
// ---------------------------------------------------------------------------

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { setGlobalOptions } from 'firebase-functions';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  deliverNotification,
  removeAllUserTokens,
  shouldPurgeTokensOnUserWrite,
  type DeliveryContext,
  type PushNotificationInput,
} from './pushDelivery';
import { AdminGamificationRepository } from './gamificationRepository';
import { AdminBehaviourRepository } from './behaviourRepository';
import { createGamificationTriggers } from './gamificationTriggers';
import {
  createV4TaskApprovalEngine,
  createStage7WriterVerifier,
} from './gamification/v4/taskApprovalAdapter';
import {
  createStage7EvidenceProvider,
} from './gamification/v4/stage7EvidenceProvider';
import { loadProvisionedGate1Artifact } from './gamification/v4/provisionedGate1Artifact';
import { finalizeGamificationDaysOnce } from './gamificationScheduler';
import { ensureFamilyGamificationInitialized } from './familyGamificationInit';
// Phase 4 (B4): install the dynamic, production-capable cutover resolver into the
// routing shim. Production families have no cutover config document, so the
// resolver fails closed to `legacy` — behaviour is byte-for-byte unchanged until
// an operator activates a family via cutoverAdmin. The wiring lives in
// runtimeCutoverWiring.ts so this entry point names none of the forbidden
// Stage 7 wiring primitives.
import { installRuntimeCutoverResolver } from './gamification/runtimeCutoverWiring';

// Region chosen to be close to the project's European user base.
const REGION = 'europe-west1';

setGlobalOptions({ region: REGION, maxInstances: 10, timeoutSeconds: 60 });

// Initialise Admin SDK. In the emulator / deployed environment the project is
// resolved automatically; a service-account file is only used when explicitly
// provided (keeps secrets out of source).
if (process.env.FCM_SERVICE_ACCOUNT_PATH) {
  initializeApp({ credential: cert(process.env.FCM_SERVICE_ACCOUNT_PATH) });
} else {
  initializeApp();
}

const db = getFirestore();
installRuntimeCutoverResolver(db);
const messaging = getMessaging();
const gamificationRepository = new AdminGamificationRepository(db);
// Stage 7 / Task 7.1: the REAL V4 task-approval engine is constructed and
// injected here so the writer is production-ACTIVATABLE. It is NOT active:
// `processApprovedCompletion` resolves the route first and the default resolver
// is all-legacy, so this engine is never called.
//
// Even if a family were routed to v4, the REAL Stage 7 verifier below runs
// first and refuses before any write unless, for THAT family and THAT writer:
//   Gate 1 approved replay evidence + Task 5.2 migration marker (wallet hash
//   BEFORE == AFTER) + Stage 6 pre-cutover verification are ALL green AND the
//   runtime cutover config has the writer flag enabled.
// Evidence is loaded by the READ-ONLY Stage 7 evidence provider (Gate 1
// approved replay artifact + Task 5.2 migration marker). The artifact is only
// present when an operator provisions it via STAGE7_GATE1_ARTIFACT (a JSON
// string, no secrets), so the deployed bundle has NO evidence today and the
// verifier fails closed. The provider performs reads only.
const provisionedGate1Artifact = loadProvisionedGate1Artifact();

const gamificationTriggers = createGamificationTriggers({
  repository: gamificationRepository,
  now: () => Date.now(),
  v4TaskApproval: createV4TaskApprovalEngine({
    db,
    verifyStage7: createStage7WriterVerifier({
      db,
      writer: 'task_approval',
      loadEvidence: createStage7EvidenceProvider({
        db,
        writer: 'task_approval',
        loadGate1Artifact: async () => provisionedGate1Artifact,
      }),
    }),
  }),
});

export const onTaskCompletionWritten = gamificationTriggers.onTaskCompletionWritten;
export const onGamificationReversalCreated = gamificationTriggers.onGamificationReversalCreated;

const behaviourRepository = new AdminBehaviourRepository(db);

/**
 * Server-authoritative behaviour awarding. The client only creates the
 * behaviour event; reward points, XP projection, level and the immutable
 * gamification event are all derived here, idempotently.
 */
export const onBehaviourEventCreated = onDocumentCreated(
  'families/{familyId}/behaviour_events/{behaviourEventId}',
  async (event) => {
    const result = await behaviourRepository.processBehaviourEvent({
      familyId: event.params.familyId,
      behaviourEventId: event.params.behaviourEventId,
      processingAt: event.time ? Date.parse(event.time) : Date.now(),
    });
    if (result.status === 'ignored') {
      console.warn('[behaviour-ignored]', JSON.stringify({
        familyId: event.params.familyId,
        behaviourEventId: event.params.behaviourEventId,
        reason: result.reason,
      }));
    }
  },
);

/**
 * Backstop for family creation. The client already stamps
 * `gamificationMigration` inside the family-creation transaction, so this is
 * normally a no-op; it exists so that a family created through any other path
 * can never be left in the `inactive` state that makes the processor silently
 * ignore every task completion.
 */
export const onFamilyCreatedInitializeGamification = onDocumentCreated(
  'families/{familyId}',
  async (event) => {
    const familyId = event.params.familyId;
    const result = await ensureFamilyGamificationInitialized(
      db,
      familyId,
      event.time ? new Date(event.time) : new Date(),
    );
    if (result.outcome === 'initialized' || result.outcome === 'malformed') {
      console.warn(
        '[gamification-init]',
        JSON.stringify({ familyId, outcome: result.outcome }),
      );
    }
  },
);

export const finalizeGamificationDays = onSchedule('every 60 minutes', async () => {
  await finalizeGamificationDaysOnce({ repository: gamificationRepository, now: () => Date.now() });
});

const isEmulator =
  process.env.FUNCTIONS_EMULATOR === 'true' || process.env.FIRESTORE_EMULATOR_HOST != null;

function makeContext(): DeliveryContext {
  return {
    db,
    messaging,
    serverTimestamp: () => FieldValue.serverTimestamp(),
    // Emulator / tests never send a real push.
    dryRun: isEmulator,
    logger: (entry) => console.log('[push-delivery]', JSON.stringify(entry)),
  };
}

/**
 * Trusted push delivery. Triggered when a new notification document is created
 * by any business API. The notification document is the canonical event; we
 * only read it and never mutate it.
 */
export const onNotificationCreated = onDocumentCreated(
  'families/{familyId}/notifications/{notificationId}',
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as Record<string, unknown>;
    const input: PushNotificationInput = {
      id: snap.id,
      familyId: event.params.familyId,
      type: String(data.type ?? ''),
      actorId: String(data.actorId ?? ''),
      recipientIds: Array.isArray(data.recipientIds) ? (data.recipientIds as string[]) : [],
      title: String(data.title ?? ''),
      body: String(data.body ?? ''),
      actionUrl: typeof data.actionUrl === 'string' ? data.actionUrl : undefined,
      dedupeKey: typeof data.dedupeKey === 'string' ? data.dedupeKey : undefined,
      entityType: typeof data.entityType === 'string' ? data.entityType : undefined,
      entityId: typeof data.entityId === 'string' ? data.entityId : undefined,
    };

    try {
      await deliverNotification(makeContext(), input);
    } catch (err) {
      // A push failure must NEVER roll back the original business event. We
      // only log; the notification document and business data are untouched.
      console.error(
        '[push-delivery] delivery-error',
        JSON.stringify({ notificationId: input.id, message: (err as Error)?.message }),
      );
    }
  },
);

/**
 * Push-token lifecycle cleanup. When a user is deleted, or switches family,
 * every one of their push tokens (across all families) is removed so no stale
 * delivery target remains indefinitely.
 */
export const onUserWritten = onDocumentWritten(
  'users/{userId}',
  async (event) => {
    const uid = event.params.userId;
    const beforeData = event.data?.before?.data() as { familyId?: unknown } | undefined;
    const afterData = event.data?.after?.data() as
      | { familyId?: unknown; exists?: boolean; status?: unknown }
      | undefined;

    if (shouldPurgeTokensOnUserWrite(beforeData, afterData)) {
      try {
        const removed = await removeAllUserTokens(makeContext(), uid);
        console.log('[push-delivery] tokens-cleaned', JSON.stringify({ userId: uid, removed }));
      } catch (err) {
        console.error(
          '[push-delivery] tokens-cleanup-error',
          JSON.stringify({ userId: uid, message: (err as Error)?.message }),
        );
      }
    }
  },
);

// Parent-created child login (Phase 1) + managed login lifecycle (Phase 4A).
// Trusted callables; see childLogin.ts.
export {
  createChildLogin,
  getChildCredentialStatus,
  signInChild,
  resetChildPassword,
  disableChildLogin,
  enableChildLogin,
  revokeChildSessions,
  changeChildUsername,
  completeChildPasswordChange,
} from './childLogin';

// Managed child deletion (Phase 4B).
// Trusted callable; see childDeletion.ts.
export { deleteChild } from './childDeletion';
export {
  deleteFamily,
  getFamilyDeletionStatus,
  leaveFamily,
  processFamilyDeletion,
  recoverFamilyDeletionJobs,
  purgeExpiredFamilyDeletionReceipts,
} from './familyDeletion';
export { deleteAccount } from './accountDeletion';

// Server-authoritative member lifecycle (archive / restore / remove / changeRole
// / transferOwnership). All authorization is enforced here, never in the client.
export {
  archiveMember,
  restoreMember,
  removeMemberFromFamily,
  changeMemberRole,
  transferOwnership,
} from './memberLifecycle';

export {
  requestFamilyJoin,
  regenerateFamilyCode,
} from './familyMembership';

// Role-authoritative invitation records; see familyInvitations.ts. The
// resulting family role is always derived server-side from the stored
// invitation, never from client input or URL parameters.
export {
  createFamilyInvitation,
  previewInvitation,
  acceptInvitation,
} from './familyInvitations';

// High-entropy, single-use, owner-created parent/adult invitations. These v2
// callables derive family and role exclusively from server-owned records.
export {
  createAdultInvitation,
  previewAdultInvitation,
  acceptAdultInvitation,
  completeAdultInvitationProfile,
  revokeAdultInvitation,
} from './adultInvitations';

// Child join request with mandatory parent approval; see childJoinRequest.ts.
export {
  submitChildJoinRequest,
  getChildJoinRequestStatus,
  cancelChildJoinRequest,
  approveChildJoinRequest,
  rejectChildJoinRequest,
  purgeExpiredChildJoinRequests,
} from './childJoinRequest';

// Family Challenge claim — trusted server path. The client only invokes this
// callable; all reward distribution is server-authoritative (Admin SDK).
export { claimFamilyChallenge } from './challengeClaim';

// One-time QR child device onboarding callables; see childQrOnboarding.ts.
export {
  generateChildQrToken,
  scanChildQrToken,
  submitChildQrJoinRequest,
  getChildQrJoinStatus,
  approveChildQrJoinRequest,
  rejectChildQrJoinRequest,
  exchangeApprovedChildQrRequest,
} from './childQrOnboarding';

// Owner/parent-only push notification diagnostic test callable.
export { sendTestPushNotification } from './pushDiagnostics';

// Shared kitchen tablet mode callables (one-time pairing, child PIN, 30s idle lock).
export {
  createSharedTabletPairingCode,
  setChildTabletPin,
  listSharedTablets,
  revokeSharedTablet,
  pairSharedTablet,
  getSharedTabletRoster,
  unlockSharedTabletChild,
  getSharedTabletChildTasks,
  getSharedTabletChildRewards,
  completeSharedTabletTask,
  lockSharedTabletSession,
} from './sharedTabletMode';

