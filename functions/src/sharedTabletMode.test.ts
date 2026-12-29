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
  getSharedTabletChildRewardsImpl,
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
    requiresApproval: false,
    isActive: true,
  });
  db.documents.set('families/fam-1/tasks/t-shared-null', {
    title: 'Masayı kur',
    type: 'daily',
    assigneeId: null,
    pointsReward: 12,
    requiresApproval: true,
    isActive: true,
  });
  db.documents.set('families/fam-1/tasks/t-shared-empty', {
    title: 'Oyuncakları topla',
    type: 'daily',
    assigneeId: '',
    pointsReward: 8,
    requiresApproval: true,
    isActive: true,
  });
  db.documents.set('families/fam-1/tasks/t-shared-whitespace', {
    title: 'Çiçekleri sula',
    type: 'one-time',
    assigneeId: '   ',
    pointsReward: 20,
    requiresApproval: false,
    isActive: true,
  });
  db.documents.set('families/fam-2/tasks/t-other-family', {
    title: 'Başka aile görevi',
    type: 'daily',
    assigneeId: null,
    pointsReward: 99,
    requiresApproval: false,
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

    // After 5-minute lockout expires, correct PIN unlocks and returns Ali's personal + shared tasks only
    advance(PIN_LOCKOUT_DURATION_MS + 1000);
    const unlocked = await unlockSharedTabletChildImpl(
      { data: { deviceToken: paired.deviceToken, childId: 'child-1', pin: '2468', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(unlocked.idleTimeoutMs).toBe(TABLET_SESSION_IDLE_TIMEOUT_MS);
    expect(unlocked.tasks.map((t) => t.id).sort()).toEqual([
      't-ali-approval',
      't-ali-auto',
      't-shared-empty',
      't-shared-null',
      't-shared-whitespace',
      't-unassigned',
    ]);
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

    // Reject completing another child's task or another family's task
    await expect(
      completeSharedTabletTaskImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: unlocked.sessionToken, taskId: 't-ayse-only' } } as any,
        ctx,
      ),
    ).rejects.toThrow('TASK_NOT_ASSIGNED');

    await expect(
      completeSharedTabletTaskImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: unlocked.sessionToken, taskId: 't-other-family' } } as any,
        ctx,
      ),
    ).rejects.toThrow('TASK_NOT_FOUND');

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

  it('shows All Children shared tasks to both siblings with strict isolation, independent completion, recurrence, rejection retry, and reassignment protection', async () => {
    const { db, ctx, advance, getNow } = setupFixture();
    await createSharedTabletPairingCodeImpl({ auth: { uid: 'parent-1' }, data: {} } as any, ctx);
    const paired = await pairSharedTabletImpl({ data: { pairingCode: 'ABCD2345' } } as any, ctx);
    await setChildTabletPinImpl({ auth: { uid: 'parent-1' }, data: { childId: 'child-1', pin: '1111' } } as any, ctx);
    await setChildTabletPinImpl({ auth: { uid: 'parent-1' }, data: { childId: 'child-2', pin: '2222' } } as any, ctx);

    const unlockAli = () =>
      unlockSharedTabletChildImpl(
        { data: { deviceToken: paired.deviceToken, childId: 'child-1', pin: '1111', tzOffsetMinutes: 0 } } as any,
        ctx,
      );
    const unlockAyse = () =>
      unlockSharedTabletChildImpl(
        { data: { deviceToken: paired.deviceToken, childId: 'child-2', pin: '2222', tzOffsetMinutes: 0 } } as any,
        ctx,
      );

    // 1. Ali turn: visibility, isolation, sibling rejection, shared task completion, rejection retry, auto-approved & one-time
    let ali = await unlockAli();
    expect(ali.tasks.map((t) => t.id).sort()).toEqual([
      't-ali-approval',
      't-ali-auto',
      't-shared-empty',
      't-shared-null',
      't-shared-whitespace',
      't-unassigned',
    ]);
    const aliJson = JSON.stringify(ali);
    expect(aliJson).not.toContain('t-ayse-only');
    expect(aliJson).not.toContain('Kitap oku');
    expect(aliJson).not.toContain('child-2');
    expect(aliJson).not.toContain('t-other-family');
    expect(aliJson).not.toContain('Başka aile görevi');

    await expect(
      completeSharedTabletTaskImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: ali.sessionToken, taskId: 't-ayse-only', tzOffsetMinutes: 0 } } as any,
        ctx,
      ),
    ).rejects.toThrow('TASK_NOT_ASSIGNED');

    // Ali completes shared task (assigneeId: null) -> pending_approval + notification, no direct XP/wallet mutation
    const aliShared = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ali.sessionToken, taskId: 't-shared-null', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(aliShared.status).toBe('pending_approval');
    expect(aliShared.alreadyCompleted).toBe(false);
    expect(aliShared.completionId).toBe('child-1__t-shared-null__2026-12-29');
    expect(db.documents.get(`families/fam-1/task_completions/${aliShared.completionId}`)?.assigneeId).toBe('child-1');
    expect(db.documents.get(`families/fam-1/notifications/task_submitted:${aliShared.completionId}`)).toBeTruthy();
    expect(db.documents.get('users/child-1')?.rewardPoints).toBe(50);
    expect(db.documents.get('users/child-1')?.lifetimeXP).toBe(100);

    const aliSharedDup = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ali.sessionToken, taskId: 't-shared-null', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(aliSharedDup.alreadyCompleted).toBe(true);
    expect(aliSharedDup.completionId).toBe(aliShared.completionId);

    // Rejection retry for Ali on empty-string shared task
    const aliEmpty = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ali.sessionToken, taskId: 't-shared-empty', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    const aliEmptyDoc = db.documents.get(`families/fam-1/task_completions/${aliEmpty.completionId}`)!;
    db.documents.set(`families/fam-1/task_completions/${aliEmpty.completionId}`, { ...aliEmptyDoc, status: 'rejected' });

    const aliAfterReject = await getSharedTabletChildTasksImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ali.sessionToken, tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(aliAfterReject.tasks.find((t) => t.id === 't-shared-empty')?.status).toBe('rejected');

    const aliRetry = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ali.sessionToken, taskId: 't-shared-empty', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(aliRetry.alreadyCompleted).toBe(false);
    expect(aliRetry.completionId).toBe('child-1__t-shared-empty__2026-12-29__attempt-2');

    // Auto-approved shared tasks (missing & whitespace assigneeId)
    const aliMissing = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ali.sessionToken, taskId: 't-unassigned', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(aliMissing.status).toBe('approved');
    expect(aliMissing.requiresApproval).toBe(false);

    const day1Ms = getNow();
    const aliOneTime = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ali.sessionToken, taskId: 't-shared-whitespace', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(aliOneTime.status).toBe('approved');
    // Replace sentinel timestamps with Day 1 epoch ms to verify next-day hiding
    const aliOneTimeDoc = db.documents.get(`families/fam-1/task_completions/${aliOneTime.completionId}`)!;
    db.documents.set(`families/fam-1/task_completions/${aliOneTime.completionId}`, {
      ...aliOneTimeDoc,
      completedAt: day1Ms,
      approvedAt: day1Ms,
    });

    // 2. Ayse turn: visibility, isolation, sibling's completions do NOT leak or block, independent completion
    const ayse = await unlockAyse();
    expect(ayse.tasks.map((t) => t.id).sort()).toEqual([
      't-ayse-only',
      't-shared-empty',
      't-shared-null',
      't-shared-whitespace',
      't-unassigned',
    ]);
    const ayseJson = JSON.stringify(ayse);
    expect(ayseJson).not.toContain('t-ali-approval');
    expect(ayseJson).not.toContain('t-ali-auto');
    expect(ayseJson).not.toContain('Odayı topla');
    expect(ayseJson).not.toContain('child-1');
    expect(ayseJson).not.toContain('t-other-family');

    // All shared tasks remain pending for Ayse despite Ali's completions & rejection retry
    expect(ayse.tasks.find((t) => t.id === 't-shared-null')?.status).toBe('pending');
    expect(ayse.tasks.find((t) => t.id === 't-shared-null')?.completionId).toBeNull();
    expect(ayse.tasks.find((t) => t.id === 't-shared-empty')?.status).toBe('pending');
    expect(ayse.tasks.find((t) => t.id === 't-unassigned')?.status).toBe('pending');
    expect(ayse.tasks.find((t) => t.id === 't-shared-whitespace')?.status).toBe('pending');

    await expect(
      completeSharedTabletTaskImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: ayse.sessionToken, taskId: 't-ali-approval', tzOffsetMinutes: 0 } } as any,
        ctx,
      ),
    ).rejects.toThrow('TASK_NOT_ASSIGNED');

    // Ayse independently completes the same shared task (assigneeId: null)
    const ayseShared = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ayse.sessionToken, taskId: 't-shared-null', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(ayseShared.status).toBe('pending_approval');
    expect(ayseShared.alreadyCompleted).toBe(false);
    expect(ayseShared.completionId).toBe('child-2__t-shared-null__2026-12-29');
    expect(db.documents.get(`families/fam-1/task_completions/${ayseShared.completionId}`)?.assigneeId).toBe('child-2');

    const ayseSharedDup = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ayse.sessionToken, taskId: 't-shared-null', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(ayseSharedDup.alreadyCompleted).toBe(true);
    expect(ayseSharedDup.completionId).toBe(ayseShared.completionId);

    // 3. Reassignment enforcement even after prior completion!
    const sharedNullDoc = db.documents.get('families/fam-1/tasks/t-shared-null')!;
    db.documents.set('families/fam-1/tasks/t-shared-null', { ...sharedNullDoc, assigneeId: 'child-2' });

    ali = await unlockAli();
    expect(ali.tasks.some((t) => t.id === 't-shared-null')).toBe(false);
    await expect(
      completeSharedTabletTaskImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: ali.sessionToken, taskId: 't-shared-null', tzOffsetMinutes: 0 } } as any,
        ctx,
      ),
    ).rejects.toThrow('TASK_NOT_ASSIGNED');

    // 4. Day 2 recurrence reset & per-child one-time hiding
    advance(24 * 60 * 60 * 1000);
    const aliDay2 = await unlockAli();
    // Ali no longer sees completed Day-1 one-time task or reassigned task; daily shared tasks reset to pending
    expect(aliDay2.tasks.some((t) => t.id === 't-shared-whitespace')).toBe(false);
    expect(aliDay2.tasks.some((t) => t.id === 't-shared-null')).toBe(false);
    expect(aliDay2.tasks.find((t) => t.id === 't-unassigned')?.status).toBe('pending');
    expect(aliDay2.tasks.find((t) => t.id === 't-shared-empty')?.status).toBe('pending');

    const aliDay2Done = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: aliDay2.sessionToken, taskId: 't-unassigned', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(aliDay2Done.completionId).toBe('child-1__t-unassigned__2026-12-30');

    // Ayse still sees reassigned task (reset to pending on Day 2) AND still sees the one-time shared task she hasn't completed
    const ayseDay2 = await unlockAyse();
    expect(ayseDay2.tasks.find((t) => t.id === 't-shared-null')?.status).toBe('pending');
    expect(ayseDay2.tasks.find((t) => t.id === 't-shared-whitespace')?.status).toBe('pending');
    expect(ayseDay2.tasks.find((t) => t.id === 't-unassigned')?.status).toBe('pending');
    expect(ayseDay2.tasks.find((t) => t.id === 't-shared-empty')?.status).toBe('pending');

    const ayseDay2OneTime = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ayseDay2.sessionToken, taskId: 't-shared-whitespace', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(ayseDay2OneTime.status).toBe('approved');
    expect(ayseDay2OneTime.alreadyCompleted).toBe(false);
    const ayseDay2Reassigned = await completeSharedTabletTaskImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ayseDay2.sessionToken, taskId: 't-shared-null', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect(ayseDay2Reassigned.completionId).toBe('child-2__t-shared-null__2026-12-30');
  });

  it('serves read-only child rewards matching shop eligibility, ordering, pending request isolation, and empty states', async () => {
    const { db, ctx, advance } = setupFixture();
    // child-1 (Ali): 50 pts; child-2 (Ayşe): 120 pts
    db.documents.set('users/child-2', {
      role: 'child',
      familyId: 'fam-1',
      displayName: 'Ayşe',
      rewardPoints: 120,
      lifetimeXP: 40,
    });

    await createSharedTabletPairingCodeImpl({ auth: { uid: 'parent-1' }, data: {} } as any, ctx);
    const paired = await pairSharedTabletImpl({ data: { pairingCode: 'ABCD2345' } } as any, ctx);
    await setChildTabletPinImpl({ auth: { uid: 'parent-1' }, data: { childId: 'child-1', pin: '1111' } } as any, ctx);
    await setChildTabletPinImpl({ auth: { uid: 'parent-1' }, data: { childId: 'child-2', pin: '2222' } } as any, ctx);

    // 1. Empty rewards state
    const aliUnlockEmpty = await unlockSharedTabletChildImpl(
      { data: { deviceToken: paired.deviceToken, childId: 'child-1', pin: '1111', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    expect((aliUnlockEmpty as any).availablePoints).toBe(50);
    const emptyRewards = await getSharedTabletChildRewardsImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: aliUnlockEmpty.sessionToken } } as any,
      ctx,
    );
    expect(emptyRewards.availablePoints).toBe(50);
    expect(emptyRewards.rewards).toEqual([]);

    // 2. Seed real Queki reward schema + edge cases
    db.documents.set('families/fam-1/rewards/r-game', {
      title: 'Extra Game Time',
      description: '30 minutes after homework',
      cost: 40,
      icon: 'Gamepad2',
      imageUrl: 'https://cdn.queki.app/rewards/game.png',
      inventory: null,
      isActive: true,
    });
    db.documents.set('families/fam-1/rewards/r-pizza', {
      title: 'Pizza Night',
      cost: 100,
      icon: 'Pizza',
      imageUrl: 'javascript:alert(1)',
      inventory: 2,
      isActive: true,
    });
    db.documents.set('families/fam-1/rewards/r-snack', {
      title: 'Ice Cream',
      cost: 20,
      icon: 'Gift',
      inventory: 1,
      isActive: true,
    });
    db.documents.set('families/fam-1/rewards/r-oos', {
      title: 'Movie Ticket',
      cost: 10,
      icon: 'Ticket',
      inventory: 0,
      isActive: true,
    });
    db.documents.set('families/fam-1/rewards/r-archived', {
      title: 'Archived Reward',
      cost: 5,
      icon: 'Gift',
      isActive: false,
    });
    db.documents.set('families/fam-1/rewards/r-sibling-only', {
      title: 'Ayse Special',
      cost: 10,
      icon: 'Gift',
      assigneeId: 'child-2',
      isActive: true,
    });
    db.documents.set('families/fam-2/rewards/r-other-family', {
      title: 'Other Family Reward',
      cost: 10,
      icon: 'Gift',
      isActive: true,
    });

    // Redemptions: Ali has 1 pending_approval + 1 completed; Ayse has 1 pending (must NOT leak to Ali!)
    db.documents.set('families/fam-1/redemptions/red-1', {
      rewardId: 'r-game',
      userId: 'child-1',
      status: 'pending_approval',
      costPaid: 40,
    });
    db.documents.set('families/fam-1/redemptions/red-2', {
      rewardId: 'r-snack',
      userId: 'child-1',
      status: 'completed',
      costPaid: 20,
    });
    db.documents.set('families/fam-1/redemptions/red-3', {
      rewardId: 'r-pizza',
      userId: 'child-2',
      status: 'pending',
      costPaid: 100,
    });

    const userBefore = JSON.stringify(db.documents.get('users/child-1'));
    const notifCountBefore = [...db.documents.keys()].filter((k) => k.includes('/notifications/')).length;
    const redCountBefore = [...db.documents.keys()].filter((k) => k.includes('/redemptions/')).length;

    // 3. Ali requests rewards (passing spoofed childId/familyId — MUST be ignored!)
    const aliRes = await getSharedTabletChildRewardsImpl(
      {
        data: {
          deviceToken: paired.deviceToken,
          sessionToken: aliUnlockEmpty.sessionToken,
          childId: 'child-2',
          familyId: 'fam-2',
        },
      } as any,
      ctx,
    );
    expect(aliRes.child.id).toBe('child-1');
    expect(aliRes.availablePoints).toBe(50);
    // Ordering: available+affordable cheaper first (r-snack 20, r-game 40) -> unaffordable (r-pizza 100) -> out_of_stock (r-oos 10)
    expect(aliRes.rewards.map((r) => r.id)).toEqual(['r-snack', 'r-game', 'r-pizza', 'r-oos']);
    const aliJson = JSON.stringify(aliRes);
    expect(aliJson).not.toContain('Archived Reward');
    expect(aliJson).not.toContain('Ayse Special');
    expect(aliJson).not.toContain('Other Family Reward');
    expect(aliJson).not.toContain('javascript:');
    expect(aliJson).not.toContain('child-2');

    expect(aliRes.rewards.find((r) => r.id === 'r-snack')).toMatchObject({
      affordable: true,
      missingPoints: 0,
      hasPendingRequest: false,
      pendingRequestCount: 0,
      inventory: 1,
    });
    expect(aliRes.rewards.find((r) => r.id === 'r-game')).toMatchObject({
      affordable: true,
      missingPoints: 0,
      imageUrl: 'https://cdn.queki.app/rewards/game.png',
      hasPendingRequest: true,
      pendingRequestCount: 1,
      inventory: null,
    });
    expect(aliRes.rewards.find((r) => r.id === 'r-pizza')).toMatchObject({
      affordable: false,
      missingPoints: 50,
      imageUrl: null,
      hasPendingRequest: false, // Ayse's pending redemption MUST NOT leak to Ali
      pendingRequestCount: 0,
      inventory: 2,
    });
    expect(aliRes.rewards.find((r) => r.id === 'r-oos')).toMatchObject({
      availability: 'out_of_stock',
      affordable: false,
      missingPoints: 0,
    });

    // Strictly read-only on users, redemptions, and notifications
    expect(JSON.stringify(db.documents.get('users/child-1'))).toBe(userBefore);
    expect([...db.documents.keys()].filter((k) => k.includes('/notifications/')).length).toBe(notifCountBefore);
    expect([...db.documents.keys()].filter((k) => k.includes('/redemptions/')).length).toBe(redCountBefore);

    // 4. Ayse unlocks (120 pts): can afford r-pizza, sees her own pending request, does NOT see Ali's
    const ayseUnlock = await unlockSharedTabletChildImpl(
      { data: { deviceToken: paired.deviceToken, childId: 'child-2', pin: '2222', tzOffsetMinutes: 0 } } as any,
      ctx,
    );
    const ayseRes = await getSharedTabletChildRewardsImpl(
      { data: { deviceToken: paired.deviceToken, sessionToken: ayseUnlock.sessionToken } } as any,
      ctx,
    );
    expect(ayseRes.availablePoints).toBe(120);
    expect(ayseRes.rewards.map((r) => r.id)).toEqual(['r-sibling-only', 'r-snack', 'r-game', 'r-pizza', 'r-oos']);
    expect(ayseRes.rewards.find((r) => r.id === 'r-pizza')).toMatchObject({
      affordable: true,
      missingPoints: 0,
      hasPendingRequest: true,
      pendingRequestCount: 1,
    });
    expect(ayseRes.rewards.find((r) => r.id === 'r-game')).toMatchObject({
      hasPendingRequest: false, // Ali's pending redemption MUST NOT leak to Ayse
      pendingRequestCount: 0,
    });

    // 5. Expired / unauthorized session rejection
    advance(TABLET_SESSION_IDLE_TIMEOUT_MS + 1000);
    await expect(
      getSharedTabletChildRewardsImpl(
        { data: { deviceToken: paired.deviceToken, sessionToken: ayseUnlock.sessionToken } } as any,
        ctx,
      ),
    ).rejects.toThrow('SESSION_EXPIRED');
    await expect(
      getSharedTabletChildRewardsImpl(
        { data: { deviceToken: '', sessionToken: 'invalid' } } as any,
        ctx,
      ),
    ).rejects.toThrow('DEVICE_TOKEN_REQUIRED');
  });
});
