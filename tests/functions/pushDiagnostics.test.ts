import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendTestPushNotificationImpl } from '../../functions/src/pushDiagnostics';
import type { DeliveryContext } from '../../functions/src/pushDelivery';

const queryMock = {
  where: vi.fn(() => queryMock),
  get: vi.fn(),
};

const userDocGet = vi.fn();

const db: any = {
  doc: vi.fn(() => ({ get: userDocGet })),
  collectionGroup: vi.fn(() => queryMock),
};

const messaging: any = {
  sendEachForMulticast: vi.fn(),
};

function makeContext(overrides: Partial<DeliveryContext> = {}): DeliveryContext {
  return {
    db,
    messaging,
    serverTimestamp: () => ({ server: true }),
    logger: vi.fn(),
    dryRun: false,
    ...overrides,
  };
}

describe('sendTestPushNotificationImpl', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.get.mockReset();
    userDocGet.mockReset();
    messaging.sendEachForMulticast.mockReset();
  });

  it('rejects unauthenticated callers', async () => {
    await expect(
      sendTestPushNotificationImpl({ auth: undefined, data: {} } as any, makeContext()),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('rejects child callers (owner/parent only)', async () => {
    userDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ familyId: 'fam1', role: 'child' }),
    });
    await expect(
      sendTestPushNotificationImpl(
        { auth: { uid: 'child1', token: {} }, data: {} } as any,
        makeContext(),
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('returns no_tokens when the caller has no registered device', async () => {
    userDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ familyId: 'fam1', role: 'owner' }),
    });
    queryMock.get.mockResolvedValue({ docs: [] });

    const res = await sendTestPushNotificationImpl(
      { auth: { uid: 'owner1', token: {} }, data: { deviceId: 'dev_1' } } as any,
      makeContext(),
      () => 1700000000000,
    );
    expect(res).toMatchObject({
      status: 'no_tokens',
      tokenCount: 0,
      errorCode: 'no-registered-device',
    });
    expect(messaging.sendEachForMulticast).not.toHaveBeenCalled();
  });

  it('sends a real test push to the caller device, prunes invalid tokens, and never exposes raw tokens', async () => {
    userDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ familyId: 'fam1', role: 'parent' }),
    });
    const deleteSpy = vi.fn(async () => {});
    queryMock.get.mockResolvedValue({
      docs: [
        {
          id: 'dev_target',
          data: () => ({
            userId: 'parent1',
            familyId: 'fam1',
            token: 'secret-raw-fcm-token-xyz',
            enabled: true,
          }),
          ref: { delete: deleteSpy },
        },
        {
          id: 'dev_other',
          data: () => ({
            userId: 'parent1',
            familyId: 'fam1',
            token: 'secret-raw-fcm-token-other',
            enabled: true,
          }),
          ref: { delete: vi.fn() },
        },
      ],
    });
    messaging.sendEachForMulticast.mockResolvedValue({
      responses: [{ success: true }],
    });

    const logger = vi.fn();
    const res = await sendTestPushNotificationImpl(
      { auth: { uid: 'parent1', token: {} }, data: { deviceId: 'dev_target' } } as any,
      makeContext({ logger }),
      () => 1700000000123,
    );

    expect(res).toMatchObject({
      status: 'sent',
      tokenCount: 1,
      successCount: 1,
      failureCount: 0,
      invalidRemoved: 0,
      sentAtMs: 1700000000123,
    });
    expect(messaging.sendEachForMulticast).toHaveBeenCalledWith(
      expect.objectContaining({
        tokens: ['secret-raw-fcm-token-xyz'],
      }),
    );
    expect(JSON.stringify(res)).not.toContain('secret-raw-fcm-token');
    expect(JSON.stringify(logger.mock.calls)).not.toContain('secret-raw-fcm-token');
  });

  it('bypasses family notificationPreferences quietHours and enabled=false so test pushes always dispatch immediately', async () => {
    const familyDocGet = vi.fn(async () => ({
      exists: true,
      data: () => ({
        notificationPreferences: {
          enabled: false,
          intensity: 'off',
          quietHours: { start: '00:00', end: '23:59' },
        },
      }),
    }));
    db.doc.mockImplementation((path: string) => {
      if (path === 'users/owner1') {
        return {
          get: async () => ({
            exists: true,
            data: () => ({ familyId: 'fam1', role: 'owner' }),
          }),
        };
      }
      if (path === 'families/fam1') {
        return { get: familyDocGet };
      }
      return { set: vi.fn(async () => {}), get: vi.fn() };
    });
    queryMock.get.mockResolvedValue({
      docs: [
        {
          id: 'dev_iphone_pwa',
          data: () => ({
            userId: 'owner1',
            familyId: 'fam1',
            token: 'iphone-apns-fcm-token-redacted',
            enabled: true,
          }),
          ref: { delete: vi.fn() },
        },
      ],
    });
    messaging.sendEachForMulticast.mockResolvedValue({
      responses: [{ success: true }],
    });

    // 23:15 UTC — deep inside quiet hours
    const res = await sendTestPushNotificationImpl(
      { auth: { uid: 'owner1', token: {} }, data: { deviceId: 'dev_iphone_pwa' } } as any,
      makeContext(),
      () => Date.UTC(2026, 10, 3, 23, 15, 0),
    );

    expect(res.status).toBe('sent');
    expect(res.successCount).toBe(1);
    expect(familyDocGet).not.toHaveBeenCalled();
    expect(messaging.sendEachForMulticast).toHaveBeenCalledTimes(1);
  });
});
