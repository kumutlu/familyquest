// ---------------------------------------------------------------------------
// QUEKI — PUSH LIFECYCLE SYNC, CLICK BRIDGE & DIAGNOSTICS CLIENT API
// ---------------------------------------------------------------------------
//
// Kept in a dedicated module so existing test suites that mock
// `./pushNotifications` with minimal stubs remain 100% compatible.
//
// SECURITY:
// Never stores, logs, returns, or renders raw FCM tokens, PushSubscription
// endpoints, VAPID keys, or private credentials.
// ---------------------------------------------------------------------------

import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import * as pushNotificationsModule from './pushNotifications';
import type { PushPermission, PushSupport } from './pushNotifications';

function safePushExport<K extends keyof typeof pushNotificationsModule>(
  key: K,
): (typeof pushNotificationsModule)[K] | undefined {
  try {
    if (key in pushNotificationsModule) {
      return pushNotificationsModule[key];
    }
  } catch {
    // Ignore Vitest partial-mock Proxy errors when callers mock ./pushNotifications minimally.
  }
  return undefined;
}

const DEVICE_ID_KEY = safePushExport('DEVICE_ID_KEY') ?? 'fq_push_device_id';
const LEGACY_MESSAGING_SW_SCOPE_SUFFIX =
  safePushExport('LEGACY_MESSAGING_SW_SCOPE_SUFFIX') ?? '/firebase-messaging/';
const SW_SCOPE = safePushExport('SW_SCOPE') ?? '/';
const TOKEN_ID_KEY = safePushExport('TOKEN_ID_KEY') ?? 'fq_push_device_token_id';
const TOKEN_USER_KEY = safePushExport('TOKEN_USER_KEY') ?? 'fq_push_device_user_id';

export interface ServiceWorkerDiagnosticStatus {
  supported: boolean;
  hasController: boolean;
  rootScopeRegistered: boolean;
  activeScriptPath: string | null;
  activeState: string;
  legacyMessagingWorkerPresent: boolean;
}

export interface RecentPushDeliveryAttempt {
  notificationId: string;
  status: 'completed' | 'skipped' | 'failed' | 'pending';
  tokenCount: number;
  successCount: number;
  failureCount: number;
  lastErrorCode: string | null;
  attemptedAtMs: number | null;
}

export interface PushDiagnosticsSnapshot {
  support: PushSupport;
  permission: PushPermission;
  iosDevice: boolean;
  standalonePwa: boolean;
  serviceWorker: ServiceWorkerDiagnosticStatus;
  hasPushSubscription: boolean;
  hasStoredToken: boolean;
  isDeviceRegistered: boolean;
  maskedDeviceId: string | null;
  lastSeenAtMs: number | null;
  recentDelivery: RecentPushDeliveryAttempt | null;
}

export interface SendTestPushResponse {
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

function toMillis(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { toMillis?: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return null;
}

export function maskDeviceRecordId(rawId: string | null | undefined): string | null {
  if (!rawId || typeof rawId !== 'string') return null;
  if (rawId.length <= 8) return `${rawId.slice(0, 2)}…`;
  return `${rawId.slice(0, 4)}…${rawId.slice(-4)}`;
}

/**
 * Silently refreshes the current device's FCM registration once per session
 * when ALL of the following hold:
 *  - Browser supports Web Push and `Notification.permission === 'granted'`
 *  - This device was previously opted in (`fq_push_device_token_id` present)
 *  - Either the Firestore record belongs to `userId` and is `enabled: true`,
 *    or this exact `userId` previously opted in on this device and the old
 *    token was pruned after rotation/revocation.
 *
 * Never prompts for permission (`permission !== 'granted'` returns immediately).
 * Also migrates legacy `/firebase-messaging/` registrations onto root `/sw.js`.
 */
export async function syncRegisteredDeviceToken(
  familyId: string | null | undefined,
  userId: string | null | undefined,
): Promise<boolean> {
  if (!familyId || !userId) return false;
  const isSupportedFn = safePushExport('isPushSupportedInBrowser');
  const getPermFn = safePushExport('getPushPermissionState');
  const registerFn = safePushExport('registerCurrentDevice');
  if (
    typeof isSupportedFn !== 'function' ||
    typeof getPermFn !== 'function' ||
    typeof registerFn !== 'function'
  ) {
    return false;
  }
  if (!isSupportedFn()) return false;
  if (getPermFn() !== 'granted') return false;
  if (typeof localStorage === 'undefined') return false;

  const tokenId = localStorage.getItem(TOKEN_ID_KEY);
  if (!tokenId) return false;

  const boundUserId = localStorage.getItem(TOKEN_USER_KEY);
  if (boundUserId && boundUserId !== userId) {
    // Guard against another user's localStorage marker on a shared browser.
    return false;
  }

  try {
    const ref = doc(db, 'families', familyId, 'users', userId, 'push_tokens', tokenId);
    const snap = await getDoc(ref);

    if (snap.exists()) {
      const data = snap.data() as { enabled?: boolean; userId?: string };
      if (data.userId && data.userId !== userId) return false;
      if (data.enabled === false) return false;
    } else if (boundUserId !== userId) {
      // Without an existing Firestore doc for this user or a matching userId
      // marker, do not auto-register.
      return false;
    }

    const result = await registerFn(familyId, userId);
    return result.status === 'enabled';
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// SERVICE WORKER -> REACT ROUTER NOTIFICATION CLICK BRIDGE
// ---------------------------------------------------------------------------

export { subscribeNotificationClicks } from './pushClickBridge';

// ---------------------------------------------------------------------------
// DIAGNOSTICS SNAPSHOT & TEST PUSH CALLABLE
// ---------------------------------------------------------------------------

async function inspectServiceWorkerStatus(): Promise<{
  sw: ServiceWorkerDiagnosticStatus;
  hasPushSubscription: boolean;
}> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return {
      sw: {
        supported: false,
        hasController: false,
        rootScopeRegistered: false,
        activeScriptPath: null,
        activeState: 'unsupported',
        legacyMessagingWorkerPresent: false,
      },
      hasPushSubscription: false,
    };
  }

  let rootReg: ServiceWorkerRegistration | undefined;
  let legacyPresent = false;

  try {
    if (typeof navigator.serviceWorker.getRegistrations === 'function') {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        if (typeof reg.scope === 'string') {
          const scopePath = (() => {
            try {
              return new URL(reg.scope).pathname;
            } catch {
              return reg.scope;
            }
          })();
          if (scopePath === SW_SCOPE) {
            rootReg = reg;
          } else if (reg.scope.endsWith(LEGACY_MESSAGING_SW_SCOPE_SUFFIX)) {
            legacyPresent = true;
          }
        }
      }
    } else if (typeof navigator.serviceWorker.getRegistration === 'function') {
      rootReg = await navigator.serviceWorker.getRegistration(SW_SCOPE);
    }
  } catch {
    // Ignore inspection errors.
  }

  const worker = rootReg?.active || rootReg?.waiting || rootReg?.installing || null;
  let activeScriptPath: string | null = null;
  if (worker?.scriptURL) {
    try {
      activeScriptPath = new URL(worker.scriptURL).pathname;
    } catch {
      activeScriptPath = null;
    }
  }

  let hasPushSubscription = false;
  if (rootReg?.pushManager && typeof rootReg.pushManager.getSubscription === 'function') {
    try {
      const sub = await rootReg.pushManager.getSubscription();
      hasPushSubscription = Boolean(sub);
    } catch {
      hasPushSubscription = false;
    }
  }

  return {
    sw: {
      supported: true,
      hasController: Boolean(navigator.serviceWorker.controller),
      rootScopeRegistered: Boolean(rootReg),
      activeScriptPath,
      activeState: worker?.state ?? 'none',
      legacyMessagingWorkerPresent: legacyPresent,
    },
    hasPushSubscription,
  };
}

export async function inspectPushDiagnostics(params: {
  familyId: string | null | undefined;
  userId: string | null | undefined;
  latestNotificationId?: string | null;
}): Promise<PushDiagnosticsSnapshot> {
  const isIosFn = safePushExport('isIosDevice');
  const isStandaloneFn = safePushExport('isStandalonePwa');
  const requiresIosFn = safePushExport('requiresIosHomeScreenInstall');
  const isSupportedFn = safePushExport('isPushSupportedInBrowser');
  const getPermFn = safePushExport('getPushPermissionState');

  const ios = typeof isIosFn === 'function' ? isIosFn() : false;
  const standalone = typeof isStandaloneFn === 'function' ? isStandaloneFn() : false;
  const support: PushSupport =
    typeof requiresIosFn === 'function' && requiresIosFn()
      ? 'ios_install_required'
      : typeof isSupportedFn === 'function' && isSupportedFn()
        ? 'supported'
        : 'unsupported';
  const permission: PushPermission =
    typeof getPermFn === 'function' ? getPermFn() : 'unsupported';
  const { sw, hasPushSubscription } = await inspectServiceWorkerStatus();

  const storedDeviceId =
    typeof localStorage !== 'undefined'
      ? localStorage.getItem(TOKEN_ID_KEY) || localStorage.getItem(DEVICE_ID_KEY)
      : null;

  let isDeviceRegistered = false;
  let hasStoredToken = false;
  let lastSeenAtMs: number | null = null;

  if (params.familyId && params.userId && storedDeviceId) {
    try {
      const tokenRef = doc(
        db,
        'families',
        params.familyId,
        'users',
        params.userId,
        'push_tokens',
        storedDeviceId,
      );
      const snap = await getDoc(tokenRef);
      if (snap.exists()) {
        const data = snap.data() as {
          enabled?: unknown;
          token?: unknown;
          lastSeenAt?: unknown;
        };
        hasStoredToken = typeof data.token === 'string' && data.token.length > 0;
        isDeviceRegistered = data.enabled === true && hasStoredToken;
        lastSeenAtMs = toMillis(data.lastSeenAt);
      }
    } catch {
      // Keep safe defaults on read failure.
    }
  }

  let recentDelivery: RecentPushDeliveryAttempt | null = null;
  if (params.familyId && params.latestNotificationId) {
    try {
      const deliveryRef = doc(
        db,
        'families',
        params.familyId,
        'notification_deliveries',
        params.latestNotificationId,
      );
      const deliverySnap = await getDoc(deliveryRef);
      if (deliverySnap.exists()) {
        const d = deliverySnap.data() as {
          status?: unknown;
          tokenCount?: unknown;
          successCount?: unknown;
          failureCount?: unknown;
          lastErrorCode?: unknown;
          completedAt?: unknown;
          attemptedAt?: unknown;
        };
        const status =
          d.status === 'completed' || d.status === 'skipped' || d.status === 'failed'
            ? d.status
            : 'pending';
        recentDelivery = {
          notificationId: params.latestNotificationId,
          status,
          tokenCount: typeof d.tokenCount === 'number' ? d.tokenCount : 0,
          successCount: typeof d.successCount === 'number' ? d.successCount : 0,
          failureCount: typeof d.failureCount === 'number' ? d.failureCount : 0,
          lastErrorCode: typeof d.lastErrorCode === 'string' ? d.lastErrorCode : null,
          attemptedAtMs: toMillis(d.completedAt ?? d.attemptedAt),
        };
      } else {
        recentDelivery = {
          notificationId: params.latestNotificationId,
          status: 'pending',
          tokenCount: 0,
          successCount: 0,
          failureCount: 0,
          lastErrorCode: null,
          attemptedAtMs: null,
        };
      }
    } catch {
      recentDelivery = null;
    }
  }

  return {
    support,
    permission,
    iosDevice: ios,
    standalonePwa: standalone,
    serviceWorker: sw,
    hasPushSubscription,
    hasStoredToken,
    isDeviceRegistered,
    maskedDeviceId: maskDeviceRecordId(storedDeviceId),
    lastSeenAtMs,
    recentDelivery,
  };
}

export async function sendTestPushToCurrentDevice(): Promise<SendTestPushResponse> {
  const callable = httpsCallable<{ deviceId?: string }, SendTestPushResponse>(
    functions,
    'sendTestPushNotification',
  );
  const getDeviceIdFn = safePushExport('getDeviceId');
  const deviceId = typeof getDeviceIdFn === 'function' ? getDeviceIdFn() : undefined;
  const response = await callable({ deviceId });
  return response.data;
}
