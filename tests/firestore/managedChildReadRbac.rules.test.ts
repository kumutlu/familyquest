// ---------------------------------------------------------------------------
// FIRESTORE RULES — MANAGED CHILD READ RBAC MATRIX
// ---------------------------------------------------------------------------
// Verifies that every child-scoped `allow read` rule requires an active,
// non-archived, non-removed, non-deleted, non-disabled, login-enabled managed
// child document matching the caller's authUid and target familyId.
// ---------------------------------------------------------------------------

import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  getDocs,
  collection,
  query,
  where,
  setDoc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';
import { readFileSync } from 'fs';
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';

let testEnv: any;
const projectId = 'familyquest-managed-child-read-rbac';
const familyId = 'familyA';
const otherFamilyId = 'familyB';
const parentId = 'parentA';
const childId = 'childA1';
const siblingId = 'childA2';
const childAuthUid = 'auth-childA1';
const managedClaims = {
  role: 'child',
  managedChild: true,
  childId,
  familyId,
};

interface CollectionSpec {
  name: string;
  ownPath: (fam: string) => string;
  siblingPath: string;
  queryField?: string;
}

const childScopedCollections: CollectionSpec[] = [
  {
    name: 'redemptions',
    ownPath: (fam) => `families/${fam}/redemptions/r-own`,
    siblingPath: `families/${familyId}/redemptions/r-sib`,
    queryField: 'userId',
  },
  {
    name: 'wallet_transactions',
    ownPath: (fam) => `families/${fam}/wallet_transactions/wt-own`,
    siblingPath: `families/${familyId}/wallet_transactions/wt-sib`,
    queryField: 'childId',
  },
  {
    name: 'wallets',
    ownPath: (fam) => `families/${fam}/wallets/${childId}`,
    siblingPath: `families/${familyId}/wallets/${siblingId}`,
  },
  {
    name: 'goal_requests',
    ownPath: (fam) => `families/${fam}/goal_requests/gr-own`,
    siblingPath: `families/${familyId}/goal_requests/gr-sib`,
    queryField: 'childId',
  },
  {
    name: 'transfer_requests',
    ownPath: (fam) => `families/${fam}/transfer_requests/tr-own`,
    siblingPath: `families/${familyId}/transfer_requests/tr-sib`,
    queryField: 'fromChildId',
  },
  {
    name: 'money_requests',
    ownPath: (fam) => `families/${fam}/money_requests/mr-own`,
    siblingPath: `families/${familyId}/money_requests/mr-sib`,
    queryField: 'requesterId',
  },
  {
    name: 'petbox_requests',
    ownPath: (fam) => `families/${fam}/petbox_requests/pb-own`,
    siblingPath: `families/${familyId}/petbox_requests/pb-sib`,
    queryField: 'childId',
  },
  {
    name: 'profile_update_requests',
    ownPath: (fam) => `families/${fam}/profile_update_requests/pur-own`,
    siblingPath: `families/${familyId}/profile_update_requests/pur-sib`,
    queryField: 'childId',
  },
  {
    name: 'notification_state',
    ownPath: (fam) => `families/${fam}/notification_state/${childId}`,
    siblingPath: `families/${familyId}/notification_state/${siblingId}`,
  },
  {
    name: 'daily_progress',
    ownPath: (fam) => `families/${fam}/daily_progress/dp-own`,
    siblingPath: `families/${familyId}/daily_progress/dp-sib`,
    queryField: 'childId',
  },
  {
    name: 'gamification_summaries',
    ownPath: (fam) => `families/${fam}/gamification_summaries/${childId}`,
    siblingPath: `families/${familyId}/gamification_summaries/${siblingId}`,
  },
];

async function seedDocsForOwner(db: any, fam: string, targetChild: string, otherChild: string, suffix: string) {
  await setDoc(doc(db, `families/${fam}/redemptions/r-${suffix}`), { familyId: fam, userId: targetChild });
  await setDoc(doc(db, `families/${fam}/wallet_transactions/wt-${suffix}`), { familyId: fam, childId: targetChild });
  await setDoc(doc(db, `families/${fam}/wallets/${targetChild}`), { balance: 100 });
  await setDoc(doc(db, `families/${fam}/goal_requests/gr-${suffix}`), { familyId: fam, childId: targetChild });
  await setDoc(doc(db, `families/${fam}/transfer_requests/tr-${suffix}`), {
    familyId: fam,
    fromChildId: targetChild,
    toChildId: otherChild,
  });
  await setDoc(doc(db, `families/${fam}/money_requests/mr-${suffix}`), {
    familyId: fam,
    requesterId: targetChild,
    requestedFromId: otherChild,
  });
  await setDoc(doc(db, `families/${fam}/petbox_requests/pb-${suffix}`), { familyId: fam, childId: targetChild });
  await setDoc(doc(db, `families/${fam}/profile_update_requests/pur-${suffix}`), { familyId: fam, childId: targetChild });
  await setDoc(doc(db, `families/${fam}/notification_state/${targetChild}`), { familyId: fam, count: 1 });
  await setDoc(doc(db, `families/${fam}/daily_progress/dp-${suffix}`), { familyId: fam, childId: targetChild });
  await setDoc(doc(db, `families/${fam}/gamification_summaries/${targetChild}`), { familyId: fam, total: 10 });
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context: any) => {
    const db = context.firestore();
    await setDoc(doc(db, 'families', familyId), { name: 'Family A', currencyCode: 'GBP' });
    await setDoc(doc(db, 'families', otherFamilyId), { name: 'Family B', currencyCode: 'GBP' });
    await setDoc(doc(db, 'users', parentId), { familyId, role: 'parent', displayName: 'Parent A' });
    await setDoc(doc(db, 'users', childId), {
      familyId,
      role: 'child',
      isManaged: true,
      authUid: childAuthUid,
      displayName: 'Alex',
      requiresPasswordChange: false,
    });
    await setDoc(doc(db, 'users', siblingId), {
      familyId,
      role: 'child',
      isManaged: true,
      displayName: 'Sam',
    });

    await seedDocsForOwner(db, familyId, childId, 'parentA', 'own');
    await seedDocsForOwner(db, familyId, siblingId, 'parentA', 'sib');
    // Seed a cross-family record carrying the same childId to verify path familyId isolation
    await seedDocsForOwner(db, otherFamilyId, childId, 'otherParent', 'own');
  });
});

describe('managed-child read RBAC matrix — active caller', () => {
  it('allows an active managed child to get and list their own records in all hardened collections', async () => {
    const db = testEnv.authenticatedContext(childAuthUid, managedClaims).firestore();
    for (const spec of childScopedCollections) {
      await assertSucceeds(getDoc(doc(db, spec.ownPath(familyId))));
      if (spec.queryField) {
        const q = query(
          collection(db, `families/${familyId}/${spec.name}`),
          where(spec.queryField, '==', childId),
        );
        await assertSucceeds(getDocs(q));
      }
    }
  });

  it('denies an active managed child reading sibling records in the same family', async () => {
    const db = testEnv.authenticatedContext(childAuthUid, managedClaims).firestore();
    for (const spec of childScopedCollections) {
      await assertFails(getDoc(doc(db, spec.siblingPath)));
    }
  });

  it('denies an active managed child reading records in another family even with matching childId', async () => {
    const db = testEnv.authenticatedContext(childAuthUid, managedClaims).firestore();
    for (const spec of childScopedCollections) {
      await assertFails(getDoc(doc(db, spec.ownPath(otherFamilyId))));
      if (spec.queryField) {
        const q = query(
          collection(db, `families/${otherFamilyId}/${spec.name}`),
          where(spec.queryField, '==', childId),
        );
        await assertFails(getDocs(q));
      }
    }
  });

  it('allows a same-family parent to read child records (regression)', async () => {
    const db = testEnv.authenticatedContext(parentId).firestore();
    for (const spec of childScopedCollections) {
      await assertSucceeds(getDoc(doc(db, spec.ownPath(familyId))));
    }
  });

  it('denies an unauthenticated caller reading any child-scoped record', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    for (const spec of childScopedCollections) {
      await assertFails(getDoc(doc(db, spec.ownPath(familyId))));
    }
  });
});

describe('managed-child read RBAC matrix — inactive/revoked user docs with valid JWT claims', () => {
  const inactiveCases: Array<{ label: string; mutate: (db: any) => Promise<void> }> = [
    {
      label: 'archived (lifecycle: archived)',
      mutate: (db) => updateDoc(doc(db, 'users', childId), { lifecycle: 'archived' }),
    },
    {
      label: 'removed (lifecycle: removed)',
      mutate: (db) => updateDoc(doc(db, 'users', childId), { lifecycle: 'removed' }),
    },
    {
      label: 'disabled account (disabled: true)',
      mutate: (db) => updateDoc(doc(db, 'users', childId), { disabled: true }),
    },
    {
      label: 'disabled login (hasLogin: true, loginEnabled: false)',
      mutate: (db) => updateDoc(doc(db, 'users', childId), { hasLogin: true, loginEnabled: false }),
    },
    {
      label: 'status disabled (status: disabled)',
      mutate: (db) => updateDoc(doc(db, 'users', childId), { status: 'disabled' }),
    },
    {
      label: 'deleted status (status: deleted)',
      mutate: (db) => updateDoc(doc(db, 'users', childId), { status: 'deleted' }),
    },
    {
      label: 'deleted user document (missing users/{childId})',
      mutate: (db) => deleteDoc(doc(db, 'users', childId)),
    },
  ];

  for (const testCase of inactiveCases) {
    it(`denies ${testCase.label} from get/list reading all hardened child-scoped collections`, async () => {
      await testEnv.withSecurityRulesDisabled(async (context: any) => {
        await testCase.mutate(context.firestore());
      });
      const db = testEnv.authenticatedContext(childAuthUid, managedClaims).firestore();
      for (const spec of childScopedCollections) {
        await assertFails(getDoc(doc(db, spec.ownPath(familyId))));
        if (spec.queryField) {
          const q = query(
            collection(db, `families/${familyId}/${spec.name}`),
            where(spec.queryField, '==', childId),
          );
          await assertFails(getDocs(q));
        }
      }
    });
  }
});
