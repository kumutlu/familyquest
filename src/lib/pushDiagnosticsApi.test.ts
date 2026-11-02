import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const firestore = vi.hoisted(() => ({
  doc: vi.fn((_db: unknown, ...parts: string[]) => ({
    id: parts.at(-1),
    path: parts.join('/'),
  })),
  getDoc: vi.fn(),
}));

const functionsMocks = vi.hoisted(() => ({
  callable: vi.fn(),
  httpsCallable: vi.fn(),
}));

const pushNotifMocks = vi.hoisted(() => ({
  getDeviceId: vi.fn(() => 'dev_abcdefgh1234'),
  getPushPermissionState: vi.fn(() => 'granted' as const),
  isIosDevice: vi.fn(() => false),
  isPushSupportedInBrowser: vi.fn(() => true),
  isStandalonePwa: vi.fn(() => true),
  registerCurrentDevice: vi.fn(async () => ({
    support: 'supported' as const,
    permission: 'granted' as const,
    status: 'enabled' as const,
    lastRegisteredAt: 1000,
    error: null,
  })),
  requiresIosHomeScreenInstall: vi.fn(() => false),
  DEVICE_ID_KEY: 'fq_push_device_id',
  LEGACY_MESSAGING_SW_SCOPE_SUFFIX: '/firebase-messaging/',
  SW_SCOPE: '/',
  TOKEN_ID_KEY: 'fq_push_device_token_id',
  TOKEN_USER_KEY: 'fq_push_device_user_id',
}));

vi.mock('firebase/firestore', () => ({ ...firestore }));
vi.mock('firebase/functions', () => ({
  httpsCallable: (...args: unknown[]) => functionsMocks.httpsCallable(...args),
}));
vi.mock('./firebase', () => ({ db: { name: 'mock-db' }, functions: { region: 'europe-west1' } }));
vi.mock('./pushNotifications', () => ({ ...pushNotifMocks }));

import {
  inspectPushDiagnostics,
  maskDeviceRecordId,
  sendTestPushToCurrentDevice,
  subscribeNotificationClicks,
  syncRegisteredDeviceToken,
} from './pushDiagnosticsApi';

describe('pushDiagnosticsApi', () => {
  let messageListeners: Array<(ev: MessageEvent) => void> = [];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    messageListeners = [];
    functionsMocks.httpsCallable.mockReturnValue(functionsMocks.callable);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        controller: { state: 'activated' },
        addEventListener: vi.fn((type: string, cb: (ev: MessageEvent) => void) => {
          if (type === 'message') messageListeners.push(cb);
        }),
        getRegistrations: vi.fn(async () => [
          {
            scope: 'https://queki.app/',
            active: { scriptURL: 'https://queki.app/sw.js', state: 'activated' },
            pushManager: {
              getSubscription: vi.fn(async () => ({ endpoint: 'https://web.push.apple.com/secret' })),
            },
          },
        ]),
      },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (navigator as any).serviceWorker;
  });

  it('masks device record IDs and never reveals full tokens in inspectPushDiagnostics', async () => {
    expect(maskDeviceRecordId('dev_abcdefgh1234')).toBe('dev_…1234');
    localStorage.setItem('fq_push_device_token_id', 'dev_abcdefgh1234');

    firestore.getDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          enabled: true,
          token: 'SUPER_SECRET_RAW_FCM_TOKEN_DO_NOT_LEAK',
          lastSeenAt: 1700000000000,
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          status: 'completed',
          tokenCount: 1,
          successCount: 1,
          failureCount: 0,
          completedAt: 1700000005000,
        }),
      });

    const snap = await inspectPushDiagnostics({
      familyId: 'fam1',
      userId: 'u1',
      latestNotificationId: 'notif_1',
    });

    expect(snap.isDeviceRegistered).toBe(true);
    expect(snap.hasStoredToken).toBe(true);
    expect(snap.hasPushSubscription).toBe(true);
    expect(snap.maskedDeviceId).toBe('dev_…1234');
    expect(snap.serviceWorker.activeScriptPath).toBe('/sw.js');
    expect(snap.recentDelivery?.status).toBe('completed');
    expect(JSON.stringify(snap)).not.toContain('SUPER_SECRET_RAW_FCM_TOKEN_DO_NOT_LEAK');
    expect(JSON.stringify(snap)).not.toContain('web.push.apple.com/secret');
  });

  it('syncRegisteredDeviceToken refreshes an enabled opted-in device and skips other users', async () => {
    localStorage.setItem('fq_push_device_token_id', 'dev_abcdefgh1234');
    localStorage.setItem('fq_push_device_user_id', 'other_user');
    expect(await syncRegisteredDeviceToken('fam1', 'u1')).toBe(false);
    expect(pushNotifMocks.registerCurrentDevice).not.toHaveBeenCalled();

    localStorage.setItem('fq_push_device_user_id', 'u1');
    firestore.getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ enabled: true, userId: 'u1' }),
    });
    expect(await syncRegisteredDeviceToken('fam1', 'u1')).toBe(true);
    expect(pushNotifMocks.registerCurrentDevice).toHaveBeenCalledWith('fam1', 'u1');
  });

  it('subscribeNotificationClicks forwards safe app routes and blocks cross-origin routes', () => {
    const navigated: string[] = [];
    const unsub = subscribeNotificationClicks((route) => navigated.push(route));

    for (const listener of messageListeners) {
      listener({ data: { type: 'QUEKI_NOTIFICATION_CLICK', route: '//evil.example/phish' } } as MessageEvent);
      listener({ data: { type: 'QUEKI_NOTIFICATION_CLICK', route: 'https://evil.example' } } as MessageEvent);
      listener({ data: { type: 'QUEKI_NOTIFICATION_CLICK', route: '/tasks' } } as MessageEvent);
    }

    expect(navigated).toEqual(['/tasks']);
    unsub();
  });

  it('sendTestPushToCurrentDevice invokes sendTestPushNotification with current deviceId', async () => {
    functionsMocks.callable.mockResolvedValueOnce({
      data: {
        status: 'sent',
        tokenCount: 1,
        successCount: 1,
        failureCount: 0,
        invalidRemoved: 0,
        sentAtMs: 123,
        dryRun: false,
        errorCode: null,
        errorMessage: null,
      },
    });
    const res = await sendTestPushToCurrentDevice();
    expect(functionsMocks.httpsCallable).toHaveBeenCalledWith(
      { region: 'europe-west1' },
      'sendTestPushNotification',
    );
    expect(functionsMocks.callable).toHaveBeenCalledWith({ deviceId: 'dev_abcdefgh1234' });
    expect(res.status).toBe('sent');
  });
});
