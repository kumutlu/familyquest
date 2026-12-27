import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireCurrentFamilyAuthority: vi.fn<() => Promise<void>>(),
  runTransaction: vi.fn(),
  getDoc: vi.fn(),
}));

vi.mock('../auth/clientFamilyAuthority', () => ({
  requireCurrentFamilyAuthority: mocks.requireCurrentFamilyAuthority,
}));

vi.mock('./firebase', () => ({
  db: {},
  auth: { currentUser: { uid: 'parent-1' } },
  functions: {},
  googleProvider: {},
}));

vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...actual,
    collection: vi.fn((_db: unknown, name: string) => ({ path: name })),
    doc: vi.fn((...args: any[]) =>
      args.length === 1
        ? { id: 'fam-1', path: 'families/fam-1' }
        : { id: args[2], path: `${args[1]}/${args[2]}` },
    ),
    serverTimestamp: vi.fn(() => 'SERVER_TIME'),
    runTransaction: mocks.runTransaction,
    getDoc: mocks.getDoc,
  };
});

import { createFamilyAndParent } from './api';

describe('createFamilyAndParent — BUG-028 email-verification token propagation retry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCurrentFamilyAuthority.mockResolvedValue(undefined);
  });

  it('retries once after refreshing authority on transient permission-denied and creates one family', async () => {
    const sets: any[] = [];
    const updates: any[] = [];
    const permErr = Object.assign(new Error('permission denied'), { code: 'permission-denied' });

    mocks.runTransaction
      .mockRejectedValueOnce(permErr)
      .mockImplementationOnce(async (_db: unknown, cb: (tx: any) => Promise<void>) => {
        const tx = {
          get: vi.fn().mockResolvedValue({
            exists: () => true,
            id: 'parent-1',
            data: () => ({ role: 'parent' }),
          }),
          set: vi.fn((ref: any, data: any) => sets.push({ ref, data })),
          update: vi.fn((ref: any, data: any) => updates.push({ ref, data })),
        };
        await cb(tx);
      });

    mocks.getDoc.mockResolvedValue({
      exists: () => true,
      id: 'parent-1',
      data: () => ({ uid: 'parent-1', role: 'owner', familyId: 'fam-1' }),
    });

    const result = await createFamilyAndParent('parent-1', 'Deniz', 'Deniz Family');
    expect(result.familyId).toBe('fam-1');
    expect(mocks.requireCurrentFamilyAuthority).toHaveBeenCalledTimes(2);
    expect(mocks.runTransaction).toHaveBeenCalledTimes(2);
    expect(sets).toHaveLength(1);
    expect(updates).toHaveLength(1);
  });

  it('rethrows permission-denied when retry also fails', async () => {
    const permErr = Object.assign(new Error('still denied'), { code: 'permission-denied' });
    mocks.runTransaction.mockRejectedValue(permErr);

    await expect(createFamilyAndParent('parent-1', 'Deniz', 'Deniz Family')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(mocks.requireCurrentFamilyAuthority).toHaveBeenCalledTimes(2);
    expect(mocks.runTransaction).toHaveBeenCalledTimes(2);
  });

  it('does not retry on non-permission-denied errors', async () => {
    const unavailErr = Object.assign(new Error('offline'), { code: 'unavailable' });
    mocks.runTransaction.mockRejectedValueOnce(unavailErr);

    await expect(createFamilyAndParent('parent-1', 'Deniz', 'Deniz Family')).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(mocks.requireCurrentFamilyAuthority).toHaveBeenCalledTimes(1);
    expect(mocks.runTransaction).toHaveBeenCalledTimes(1);
  });
});
