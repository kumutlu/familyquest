// ---------------------------------------------------------------------------
// FIRESTORE RULES — SHARED KITCHEN TABLET MODE (server-owned collections)
// ---------------------------------------------------------------------------
// All 7 shared-tablet collections (3 root lookup + 4 family-scoped) hold
// pairing code hashes, device/session token hashes, or salted child PIN
// hashes. Every client (unauthenticated, stranger, other-family parent, child,
// parent, and even family owner) MUST be denied both read and write access.
// ---------------------------------------------------------------------------

import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { readFileSync } from 'fs';
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';

let testEnv: any;
const projectId = 'familyquest-shared-tablet-rules';
const familyId = 'familyST';
const otherFamilyId = 'familyOTHER';
const ownerUid = 'owner1';
const parentUid = 'parent1';
const childUid = 'child1';
const otherParentUid = 'otherParent1';
const strangerUid = 'stranger1';

const SERVER_ONLY_PATHS = [
  'sharedTabletPairingLookup/hash-pair-1',
  'sharedTabletDeviceLookup/hash-dev-1',
  'sharedTabletSessionLookup/hash-sess-1',
  `families/${familyId}/shared_tablet_pairings/pair-1`,
  `families/${familyId}/shared_tablets/dev-1`,
  `families/${familyId}/child_tablet_pins/${childUid}`,
  `families/${familyId}/shared_tablet_sessions/sess-1`,
];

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
    await setDoc(doc(db, 'families', familyId), { name: 'Family', currencyCode: 'GBP' });
    await setDoc(doc(db, 'families', otherFamilyId), { name: 'Other', currencyCode: 'GBP' });
    await setDoc(doc(db, 'users', ownerUid), { familyId, role: 'owner', displayName: 'Owner' });
    await setDoc(doc(db, 'users', parentUid), { familyId, role: 'parent', displayName: 'Parent' });
    await setDoc(doc(db, 'users', childUid), { familyId, role: 'child', displayName: 'Alex' });
    await setDoc(doc(db, 'users', otherParentUid), { familyId: otherFamilyId, role: 'parent', displayName: 'Other' });
    await setDoc(doc(db, 'users', strangerUid), { familyId: null, role: 'parent', displayName: 'Stranger' });

    for (const p of SERVER_ONLY_PATHS) {
      await setDoc(doc(db, p), { status: 'active', secretHash: 'deadbeef' });
    }
  });
});

describe('Shared Kitchen Tablet Mode — server-owned Firestore rules', () => {
  it('denies read, create, update, and delete on all 7 collections for every client role', async () => {
    const contexts = [
      { label: 'unauthenticated', db: testEnv.unauthenticatedContext().firestore() },
      { label: 'stranger', db: testEnv.authenticatedContext(strangerUid).firestore() },
      { label: 'otherParent', db: testEnv.authenticatedContext(otherParentUid).firestore() },
      { label: 'child', db: testEnv.authenticatedContext(childUid).firestore() },
      { label: 'parent', db: testEnv.authenticatedContext(parentUid).firestore() },
      { label: 'owner', db: testEnv.authenticatedContext(ownerUid).firestore() },
    ];

    for (const { db } of contexts) {
      for (const path of SERVER_ONLY_PATHS) {
        const ref = doc(db, path);
        await assertFails(getDoc(ref));
        await assertFails(setDoc(ref, { status: 'tampered' }));
        await assertFails(updateDoc(ref, { status: 'revoked' }));
        await assertFails(deleteDoc(ref));
      }
    }
  });
});
