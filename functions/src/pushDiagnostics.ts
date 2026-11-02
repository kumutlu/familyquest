// ---------------------------------------------------------------------------
// QUEKI — PROTECTED PUSH NOTIFICATION DIAGNOSTICS CALLABLE
// ---------------------------------------------------------------------------
//
// Owner/parent-only diagnostic endpoint that sends a real test push to the
// authenticated caller's registered device(s) (or a specific deviceId owned by
// the caller) and returns the FCM delivery result without EVER exposing raw
// device tokens, VAPID keys, or private credentials.
// ---------------------------------------------------------------------------

import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import {
  buildPushMessage,
  loadEnabledTokens,
  sendToTokens,
  type DeliveryContext,
} from './pushDelivery';

export interface SendTestPushInput {
  deviceId?: string;
}

export interface SendTestPushResult {
  status: 'sent' | 'failed' | 'no_tokens';
  tokenCount: number;
  successCount: number;
  failureCount: number;
  invalidRemoved: number;
  sentAtMs: number;
  dryRun: boolean;
  errorCode: string | null;
  errorMessage: string | null;
}

export async function sendTestPushNotificationImpl(
  request: CallableRequest<SendTestPushInput | undefined>,
  ctx: DeliveryContext,
  nowMs: () => number = () => Date.now(),
): Promise<SendTestPushResult> {
  const authUid = request.auth?.uid;
  if (!authUid) {
    throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
  }

  const tokenClaims = (request.auth?.token ?? {}) as Record<string, unknown>;
  const callerProfileId =
    tokenClaims.managedChild === true && typeof tokenClaims.childId === 'string'
      ? tokenClaims.childId
      : authUid;

  const userSnap = await ctx.db.doc(`users/${callerProfileId}`).get();
  if (!userSnap.exists) {
    throw new HttpsError('permission-denied', 'NOT_AUTHORIZED');
  }

  const userData = userSnap.data() as {
    familyId?: unknown;
    role?: unknown;
    status?: unknown;
  };
  const familyId =
    typeof userData?.familyId === 'string' ? userData.familyId.trim() : '';
  const role = typeof userData?.role === 'string' ? userData.role : '';

  if (
    !familyId ||
    userData?.status === 'deleted' ||
    (role !== 'owner' && role !== 'parent')
  ) {
    throw new HttpsError('permission-denied', 'NOT_AUTHORIZED');
  }

  const requestedDeviceId =
    typeof request.data?.deviceId === 'string'
      ? request.data.deviceId.trim()
      : '';

  const allCallerTokens = await loadEnabledTokens(ctx, familyId, [callerProfileId]);
  const targetTokens = requestedDeviceId
    ? allCallerTokens.filter((record) => record.id === requestedDeviceId)
    : allCallerTokens;

  const sentAtMs = nowMs();

  if (targetTokens.length === 0) {
    return {
      status: 'no_tokens',
      tokenCount: 0,
      successCount: 0,
      failureCount: 0,
      invalidRemoved: 0,
      sentAtMs,
      dryRun: Boolean(ctx.dryRun),
      errorCode: 'no-registered-device',
      errorMessage: 'No enabled push token is registered for this device.',
    };
  }

  const testId = `diag_test_${sentAtMs}`;
  const message = buildPushMessage({
    id: testId,
    familyId,
    type: 'diagnostic_test',
    actorId: callerProfileId,
    recipientIds: [callerProfileId],
    title: 'Queki Push Test',
    body: 'Test push notification from Queki Settings.',
    actionUrl: '/settings',
    dedupeKey: testId,
  });

  const sendResult = await sendToTokens(ctx, message, targetTokens);

  let invalidRemoved = 0;
  if (sendResult.invalid.length > 0) {
    await Promise.all(
      sendResult.invalid.map((record) =>
        record.delete().catch(() => undefined),
      ),
    );
    invalidRemoved = sendResult.invalid.length;
  }

  const log = ctx.logger ?? (() => {});
  log({
    event: 'push_diagnostic_test',
    familyId,
    userId: callerProfileId,
    tokenCount: targetTokens.length,
    successCount: sendResult.successCount,
    failureCount: sendResult.failureCount,
    invalidRemoved,
    errorCode: sendResult.lastErrorCode ?? null,
  });

  return {
    status: sendResult.successCount > 0 ? 'sent' : 'failed',
    tokenCount: targetTokens.length,
    successCount: sendResult.successCount,
    failureCount: sendResult.failureCount,
    invalidRemoved,
    sentAtMs,
    dryRun: Boolean(ctx.dryRun),
    errorCode: sendResult.lastErrorCode ?? null,
    errorMessage: sendResult.lastErrorMessage ?? null,
  };
}

const isEmulator =
  process.env.FUNCTIONS_EMULATOR === 'true' ||
  process.env.FIRESTORE_EMULATOR_HOST != null;

export const sendTestPushNotification = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  (request) =>
    sendTestPushNotificationImpl(request, {
      db: getFirestore(),
      messaging: getMessaging(),
      serverTimestamp: () => FieldValue.serverTimestamp(),
      dryRun: isEmulator,
      logger: (entry) => console.log('[push-delivery]', JSON.stringify(entry)),
    }),
);
