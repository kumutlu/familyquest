import { describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({}),
  FieldValue: { serverTimestamp: () => 'SERVER_TIMESTAMP' },
}));
vi.mock('firebase-functions/v2/https', () => ({
  HttpsError: class HttpsError extends Error {
    constructor(public code: string, message: string) {
      super(message);
    }
  },
  onCall: (_options: unknown, handler: unknown) => handler,
}));

import {
  completeSharedTabletTaskImpl,
  createSharedTabletPairingCodeImpl,
  getSharedTabletChildTasksImpl,
  getSharedTabletRosterImpl,
  lockSharedTabletSessionImpl,
  pairSharedTabletImpl,
  PIN_LOCKOUT_DURATION_MS,
  PIN_MAX_FAILED_ATTEMPTS,
  revokeSharedTabletImpl,
  setChildTabletPinImpl,
  TABLET_SESSION_IDLE_TIMEOUT_MS,
  unlockSharedTabletChildImpl,
  type SharedTabletContext,
} from './sharedTabletMode';

function createFakeDb() {
  const documents = new Map<string, Record<string, any>>();
  let autoId = 1;

  const makeRef = (path: string): any => ({
    path,
    id: path.split('/').at(-1),
    get: async () => {
      const value = documents.get(path);
      return {
        exists: value !== undefined,
        id: path.split('/').at(-1),
        ref: makeRef(path),
        data: () => value,
      };
    },
    set: async (data: Record<string, any>) => {
      documents.set(path, { ...data });
    },
  });

  const db: any = {
    documents,
    doc: makeRef,
    collection: (collPath: string) => ({
      doc: (docId?: string) => makeRef(`${collPath}/${docId || `auto-${autoId++}`}`),
      get: async () => {
        const prefix = `${collPath}/`;
        const docs = [...documents.entries()]
          .filter(([key]) => key.startsWith(prefix) && !key.slice(prefix.length).includes('/'))
          .map(([key, data]) => ({
            id: key.split('/').at(-1)!,
            ref: makeRef(key),
            data: () => data,
          }));
        return { empty: docs.length === 0, docs };
      },
      where: (field: string, op: string, value: any) => ({
        get: async () => {
          const prefix = `${collPath}/`;
          const docs = [...documents.entries()]
            .filter(([key, data]) => {
              if (!key.startsWith(prefix) || key.slice(prefix.length).includes('/')) return false;
              if (op === '==') return data[field] === value;
              return false;
            })
            .map(([key, data]) => ({
              id: key.split('/').at(-1)!,
              ref: makeRef(key),
              data: () => data,
            }));
          return { empty: docs.length === 0, docs };
        },
      }),
    }),
    runTransaction: async (fn: (tx: any) => Promise<any>) => {
      const writes: Array<['set' | 'update' | 'delete', any, Record<string, any>]> = [];
      const tx = {
        get: (target: any) => target.get(),
        set: (target: any, data: Record<string, any>) => writes.push(['set', target, data]),
        update: (target: any, data: Record<string, any>) => writes.push(['update', target, data]),
        delete: (target: any) => writes.push(['delete', target, {}]),
      };
      const result = await fn(tx);
      for (const [kind, target, data] of writes) {
        if (kind === 'delete') {
          documents.delete(target.path);
        } else if (kind === 'set') {
          documents.set(target.path, { ...data });
        } else {
          const cur = documents.get(target.path) || {};
          documents.set(target.path, { ...cur, ...data });
        }
      }
      return result;
    },
  };

  return db;
}

function setupFixture() {
  const db = createFakeDb();
  let now = Date.parse('2026-12-29T12:00:00Z'); // Tuesday
  let tokenSeq = 1;
  const ctx: SharedTabletContext = {
    db,
    nowMs: () => now,
    generatePairingCode: () => 'ABCD2345',
    generateSalt: () => '00112233445566778899aabbccddeeff',
    generateToken: () => `tok_${String(tokenSeq++).padStart(32, '0')}`,
  };

  db.documents.set('families/fam-1', { name: 'Yılmaz Ailesi' });
  db.documents.set('users/parent-1', { role: 'owner', familyId: 'fam-1', displayName: 'Anne' });
  db.documents.set('users/child-1', { role: 'child', familyId: 'fam-1', displayName: 'Ali', rewardPoints: 50, lifetimeXP: 100 });
  db.documents.set('users/child-2', { role: 'child', familyId: 'fam-1', displayName: 'Ayşe', rewardPoints: 20, lifetimeXP: 40 });
  db.documents.set('users/other-parent', { role: 'parent', familyId: 'fam-2', displayName: 'Diğer' });

  db.documents.set('families/fam-1/tasks/t-ali-approval', {
    title: 'Odayı topla',
    type: 'daily',
    assigneeId: 'child-1',
    pointsReward: 15,
    requiresApproval: true,
    isActive: true,
  });
  db.documents.set('families/fam-1/tasks/t-ali-auto', {
    title: 'Diş fırçala',
    type: 'daily',
    assigneeId: 'child-1',
    pointsReward: 5,
    requiresApproval: false,
    isActive: true,
  });
  db.documents.set('families/fam-1/tasks/t-ayse-only', {
    title: 'Kitap oku',
    type: 'daily',
    assigneeId: 'child-2',
    pointsReward: 10,
    requiresApproval: true,
    isActive: true,
  });
  db.documents.set('families/fam-1/tasks/t-unassigned', {
    title: 'Ortak görev',
    type: 'daily',
    pointsReward: 10,
    requiresApproval: true,
    isActive: true,
  });

  const advance = (ms: number) => {
    now += ms;
  };

  return { db, ctx, advance, getNow: () => now };
}

describe('sharedTabletMode Cloud Functions', () => {
  it('enforces parent auth for pairing, single-use pairing consumption, and revoke', async () => {
    const { ctx } = setupFixture();

    await expect(
      createSharedTabletPairingCodeImpl({ auth: { uid: 'child-1' }, data: {} } as any, ctx),
    ).rejects.toThrow('PARENT_REQUIRED');

    const created = await createSharedTabletPairingCodeImpl(
      { auth: { uid: 'parent-1' }, data: {} } as any,
      ctx,
    );
    expect(created.pairingCode).toBe('ABCD-2345');

    const paired = await pairSharedTabletImpl(
      { data: { pairingCode: 'abcd-2345', deviceLabel: 'Mutfak Tableti' } } as any,
      ctx,
    );
    expect(paired.familyName).toBe('Yılmaz Ailesi');
    expect(paired.deviceToken).toBeTruthy();

    // Replay of consumed single-use code MUST fail
    await expect(
      pairSharedTabletImpl({ data: { pairingCode: 'ABCD2345' } } as any, ctx),
    ).rejects.toThrow('PAIRING_CODE_EXPIRED');

    const roster = await getSharedTabletRosterImpl(
      { data: { deviceToken: paired.deviceToken } } as any,
      ctx,
    );
    expect(roster.children.map((c) => c.displayName)).toEqual(['Ali', 'Ayşe']);

    await revokeSharedTabletImpl(
      { auth: { uid: 'parent-1' }, data: { deviceId: paired.deviceId } } as any,
      ctx,
    );
    await expect(
      getSharedTabletRosterImpl({ data: { deviceToken: paired.deviceToken } } as any, ctx),
    ).rejects.toThrow('DEVICE_REVOKED');
  });

  it('enforces child PIN setup, brute-force lockout after 5 failures, and resets on success', async () => {
    const { ctx, advance } = setupFixture();
    await createSharedTabletPairingCodeImpl({ auth: { uid: 'parent-1' }, data: {} } as any, ctx);
    const paired = await pairSharedTabletImpl({ data: { pairingCode: 'ABCD2345' } } as any, ctx);

    await expect(
      setChildTabletPinImpl({ auth: { uid: 'child-1' }, data: { childId: 'child-1', pin: '1234' } } as any, ctx),
    ).rejects.toThrow('PARENT_REQUIRED');

    await setChildTabletPinImpl({ auth: { uid: 'parent-1' }, data: { childId: 'child-1', pin: '2468' } } as any, ctx);

    // 4 wrong attempts -> INVALID_PIN with decreasing remaining count
    for (let i = 1; i < PIN_MAX_FAILED_ATTEMPTS; i += 1) {
      await expect(
        unlockSharedTabletChildImpl(
          { data: { deviceToken: paired.deviceToken, childId: 'child-1', pin: '0000' } } as any,
          ctx,
        ),
      ).rejects.toThrow(`INVALID_PIN:${PIN_MAX_FAILED_ATTEMPTS - i}`);
    }

    // 5th wrong attempt -> locked out
    await expect(
      unlockSharedTabletChildImpl(
        { data: { deviceToken: paired.deviceToken, childId: 'child-1', pin: '0000' } } as any,
        ctx,
      ),
    ).rejects.toThrow('PIN_LOCKED');

    // Even the correct PIN is blocked while locked out
    await expect(
      unlockSharedTabletChildImpl(
        { data: { deviceToken: paired.deviceToken, childId: 'child-1', pin: '2468' } } as any,
        ctx,
      ),
    ).rejects.toThrow('PIN_LOCKED');

    // After 5-minute lockout expires, correct PIN unlocks and returns ONLY Ali's assigned tasks
    advance(PIN_LOCKOUT_DURATION_MS + 1000);
    const unlocked = await unlockSharedTabletChildImpl(
      { data: { deviceToken: paired.deviceToken, childId: 'child-1', pin: '2468', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(unlocked.idleTimeoutMs).toBe(TABLET_SESSION_IDLE_TIMEOUT_MS);
    expect(unlocked.tasks.map((t) => t.id).sort()).toEqual(['t-ali-approval', 't-ali-auto']);
  });

  it('enforces assignment, double-completion guard, approval/reward preservation, and 30s idle lock', async () => {
    const { db, ctx, advance } = setupFixture();
    await createSharedTabletPairingCodeImpl({ auth: { uid: 'parent-1' }, data: {} } as any, ctx);
    const paired = await pairSharedTabletImpl({ data: { pairingCode: 'ABCD2345' } } as any, ctx);
    await setChildTabletPinImpl({ auth: { uid: 'parent-1' }, data: { childId: 'child-1', pin: '1357' } } as any, ctx);

    const unlocked = await unlockSharedTabletChildImpl(
      { data: { deviceToken: paired.deviceToken, childId: 'child-1', pin: '1357', tzOffsetMinutes: 0 } } as any,
      ctx,
    );

    // Reject completing another child's task or unassigned task
    await expect(
      completeSharedTabletTaskImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: unlocked.sessionToken, taskId: 't-ayse-only' } } as any,
        ctx,
      ),
    ).rejects.toThrow('TASK_NOT_ASSIGNED');

    await expect(
      completeSharedTabletTaskImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: unlocked.sessionToken, taskId: 't-unassigned' } } as any,
        ctx,
      ),
    ).rejects.toThrow('TASK_NOT_ASSIGNED');

    // Requires-approval task creates pending_approval + parent notification; no direct XP/wallet mutation
    const first = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: unlocked.sessionToken, taskId: 't-ali-approval', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(first.status).toBe('pending_approval');
    expect(first.alreadyCompleted).toBe(false);
    expect(db.documents.get(`families/fam-1/notifications/task_submitted:${first.completionId}`)).toBeTruthy();
    expect(db.documents.get('users/child-1')?.rewardPoints).toBe(50);
    expect(db.documents.get('users/child-1')?.lifetimeXP).toBe(100);

    // Double completion protection -> zero duplicate writes
    const dup = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: unlocked.sessionToken, taskId: 't-ali-approval', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(dup.alreadyCompleted).toBe(true);
    expect(dup.completionId).toBe(first.completionId);

    // Auto-approved task creates approved completion doc directly (trigger awards points on server)
    const autoDone = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: unlocked.sessionToken, taskId: 't-ali-auto', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(autoDone.status).toBe('approved');
    expect(autoDone.requiresApproval).toBe(false);

    // 30-second inactivity lock enforced server-side
    advance(TABLET_SESSION_IDLE_TIMEOUT_MS + 500);
    await expect(
      getSharedTabletChildTasksImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: unlocked.sessionToken, tzOffsetMinutes: 0 } } as any,
        ctx,
      ),
    ).rejects.toThrow('SESSION_EXPIRED');

    // Re-unlock & explicit "Bitti" lock revokes immediately
    const unlocked2 = await unlockSharedTabletChildImpl(
      { data: { deviceToken: paired.deviceToken, childId: 'child-1', pin: '1357', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    await lockSharedTabletSessionImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: unlocked2.sessionToken } } as any,
      ctx,
    );
    await expect(
      getSharedTabletChildTasksImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: unlocked2.sessionToken, tzOffsetMinutes: 0 } } as any,
        ctx,
      ),
    ).rejects.toThrow('SESSION_EXPIRED');
  });
});
