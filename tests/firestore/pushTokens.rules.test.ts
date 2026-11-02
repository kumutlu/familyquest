import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, serverTimestamp, getDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { readFileSync } from 'fs';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'familyquest-push-rules-test',
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'families/family1'), { name: 'Family 1' });
    await setDoc(doc(db, 'families/family2'), { name: 'Family 2' });
    await setDoc(doc(db, 'users/owner1'), { familyId: 'family1', role: 'owner', displayName: 'Owner' });
    await setDoc(doc(db, 'users/parent1'), { familyId: 'family1', role: 'parent', displayName: 'Parent' });
    await setDoc(doc(db, 'users/child1'), { familyId: 'family1', role: 'child', displayName: 'C1' });
    await setDoc(doc(db, 'users/child2'), { familyId: 'family1', role: 'child', displayName: 'C2' });
    await setDoc(doc(db, 'users/mc1'), {
      uid: 'mc1',
      authUid: 'auth_mc1',
      isManaged: true,
      requiresPasswordChange: false,
      familyId: 'family1',
      role: 'child',
      displayName: 'MC1',
    });
    await setDoc(doc(db, 'users/owner2'), { familyId: 'family2', role: 'owner', displayName: 'Owner2' });
  });
});

// A well-formed push token owned by owner1 in family1.
function validToken(overrides: Record<string, unknown> = {}) {
  return {
    userId: 'owner1',
    familyId: 'family1',
    token: 'fcm-token-abc',
    platform: 'desktop',
    browser: 'chrome',
    deviceLabel: 'chrome on desktop',
    appVersion: 'familyquest-web',
    userAgentSummary: 'Mozilla/5.0',
    enabled: true,
    permission: 'granted',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastSeenAt: serverTimestamp(),
    ...overrides,
  };
}

const tokenPath = 'families/family1/users/owner1/push_tokens/tok1';

describe('Push tokens (families/{familyId}/users/{userId}/push_tokens/{id})', () => {
  it('owner can create a valid push token for themselves', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(setDoc(doc(db, tokenPath), validToken()));
  });

  it('user CANNOT create a push token for another userId', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(
      setDoc(doc(db, tokenPath), validToken({ userId: 'owner2' })),
    );
  });

  it('user CANNOT create a push token with a familyId that is not their family', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(
      setDoc(doc(db, tokenPath), validToken({ familyId: 'family2' })),
    );
  });

  it('user CANNOT create a push token with unexpected fields', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(
      setDoc(doc(db, tokenPath), validToken({ evil: 'exfiltrate' })),
    );
  });

  it('user CANNOT create a push token with enabled != true', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(
      setDoc(doc(db, tokenPath), validToken({ enabled: false })),
    );
  });

  it('user can read their own push token but another member cannot', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const ownerDb = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(getDoc(doc(ownerDb, tokenPath)));

    const otherDb = testEnv.authenticatedContext('child2').firestore();
    await assertFails(getDoc(doc(otherDb, tokenPath)));
  });

  it('user can update allowed fields but not immutable identity fields', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(
      updateDoc(doc(db, tokenPath), { enabled: false, permission: 'denied', updatedAt: serverTimestamp(), lastSeenAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(doc(db, tokenPath), { userId: 'owner2' }),
    );
    await assertFails(
      updateDoc(doc(db, tokenPath), { familyId: 'family2' }),
    );
  });

  it('user can delete their own push token but another member cannot', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const ownerDb = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(deleteDoc(doc(ownerDb, tokenPath)));

    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const otherDb = testEnv.authenticatedContext('child2').firestore();
    await assertFails(deleteDoc(doc(otherDb, tokenPath)));
  });
});

describe('Notification deliveries (families/{familyId}/notification_deliveries/{id})', () => {
  it('family member can read a delivery record', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'families/family1/notification_deliveries/d1'), {
        notificationId: 'd1',
        status: 'completed',
        tokenCount: 1,
        successCount: 1,
        failureCount: 0,
        deliveryVersion: 1,
      });
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(getDoc(doc(db, 'families/family1/notification_deliveries/d1')));
  });

  it('cross-family user CANNOT read a delivery record', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'families/family1/notification_deliveries/d1'), {
        notificationId: 'd1',
        status: 'completed',
        tokenCount: 1,
        successCount: 1,
        failureCount: 0,
        deliveryVersion: 1,
      });
    });
    const db = testEnv.authenticatedContext('owner2').firestore();
    await assertFails(getDoc(doc(db, 'families/family1/notification_deliveries/d1')));
  });

  it('client CANNOT write a delivery record (backend-only)', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(
      setDoc(doc(db, 'families/family1/notification_deliveries/d1'), {
        notificationId: 'd1',
        status: 'completed',
        tokenCount: 1,
        successCount: 1,
        failureCount: 0,
        deliveryVersion: 1,
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// Focused regression coverage for the production permission-denied bug:
// registerCurrentDevice() does getDoc() FIRST (a read on a possibly
// non-existent document), then updateDoc()/setDoc(). The read rule must not
// throw on a missing document, otherwise the whole flow is denied.
// ---------------------------------------------------------------------------
describe('Push token registration flow (get-then-write)', () => {
  it('user can GET their own token document even when it does NOT exist yet', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    // No document has been written; this is the first-time registration pre-read.
    await assertSucceeds(getDoc(doc(db, tokenPath)));
  });

  it('user can GET their own existing token document', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(getDoc(doc(db, tokenPath)));
  });

  it('user CANNOT GET a sibling user\'s token document', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('child2').firestore();
    await assertFails(getDoc(doc(db, 'families/family1/users/owner1/push_tokens/tok1')));
  });

  it('user CANNOT GET a token under a parent path they do not own', async () => {
    // owner1 trying to read owner2's token under family1/users/owner2.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'families/family1/users/owner2/push_tokens/tokX'), validToken({ userId: 'owner2' }));
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(getDoc(doc(db, 'families/family1/users/owner2/push_tokens/tokX')));
  });

  it('user can CREATE their own token (first-time registration)', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(setDoc(doc(db, tokenPath), validToken()));
  });

  it('user can UPDATE their own existing token (token rotation)', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(
      updateDoc(doc(db, tokenPath), {
        enabled: true,
        permission: 'granted',
        deviceLabel: 'chrome on desktop',
        updatedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      }),
    );
  });

  it('owner can rotate token and refresh platform, browser, appVersion, userAgentSummary via updateDoc(ref, base)', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    const now = serverTimestamp();
    const base = {
      userId: 'owner1',
      familyId: 'family1',
      token: 'fcm-token-rotated-xyz-987',
      platform: 'mobile',
      browser: 'safari',
      enabled: true,
      permission: 'granted',
      appVersion: 'familyquest-web-v2',
      userAgentSummary: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)',
      updatedAt: now,
      lastSeenAt: now,
    };
    await assertSucceeds(updateDoc(doc(db, tokenPath), base));
    const snap = await getDoc(doc(db, tokenPath));
    expect(snap.data()?.token).toBe('fcm-token-rotated-xyz-987');
    expect(snap.data()?.platform).toBe('mobile');
    expect(snap.data()?.browser).toBe('safari');
    expect(snap.data()?.appVersion).toBe('familyquest-web-v2');
  });

  it('updating token to empty string, non-string, or >1000 chars is rejected', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    const ts = () => ({ updatedAt: serverTimestamp(), lastSeenAt: serverTimestamp() });

    await assertFails(updateDoc(doc(db, tokenPath), { token: '', ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { token: 12345 as unknown as string, ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { token: 'x'.repeat(1001), ...ts() }));
  });

  it('updating metadata fields outside allowed type/size bounds is rejected', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    const ts = () => ({ updatedAt: serverTimestamp(), lastSeenAt: serverTimestamp() });

    await assertFails(updateDoc(doc(db, tokenPath), { platform: '', ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { platform: 'p'.repeat(41), ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { browser: '', ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { browser: 'b'.repeat(41), ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { appVersion: '', ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { appVersion: 'v'.repeat(81), ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { userAgentSummary: '', ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { userAgentSummary: 'u'.repeat(301), ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { deviceLabel: 'd'.repeat(121), ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { deviceLabel: 99 as unknown as string, ...ts() }));
  });

  it('mutating createdAt, userId, or familyId on update is rejected', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    const ts = () => ({ updatedAt: serverTimestamp(), lastSeenAt: serverTimestamp() });

    await assertFails(updateDoc(doc(db, tokenPath), { createdAt: new Date(0), ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { userId: 'child1', ...ts() }));
    await assertFails(updateDoc(doc(db, tokenPath), { familyId: 'family2', ...ts() }));
  });

  it('user can DELETE their own token', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(deleteDoc(doc(db, tokenPath)));
  });

  it('user CANNOT CREATE a token under another family', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(
      setDoc(doc(db, 'families/family2/users/owner1/push_tokens/tok1'), validToken({ familyId: 'family2' })),
    );
  });

  it('forged userId in create is rejected', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(setDoc(doc(db, tokenPath), validToken({ userId: 'owner2' })));
  });

  it('forged familyId in create is rejected', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(setDoc(doc(db, tokenPath), validToken({ familyId: 'family2' })));
  });

  it('create with permission != granted is rejected', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(setDoc(doc(db, tokenPath), validToken({ permission: 'default' })));
  });

  it('create with empty token string is rejected', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(setDoc(doc(db, tokenPath), validToken({ token: '' })));
  });

  it('create with unexpected fields is rejected', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(setDoc(doc(db, tokenPath), validToken({ evil: 'exfiltrate' })));
  });

  it('changing createdAt on update is rejected (immutable)', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(
      updateDoc(doc(db, tokenPath), {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      }),
    );
  });

  it('update without updatedAt == request.time is rejected', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(
      updateDoc(doc(db, tokenPath), { enabled: false, permission: 'denied' }),
    );
  });

  it('user CANNOT update a sibling user\'s token', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('child2').firestore();
    await assertFails(
      updateDoc(doc(db, 'families/family1/users/owner1/push_tokens/tok1'), {
        enabled: false,
        permission: 'denied',
        updatedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      }),
    );
  });

  it('user CANNOT delete a sibling user\'s token', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), tokenPath), validToken());
    });
    const db = testEnv.authenticatedContext('child2').firestore();
    await assertFails(deleteDoc(doc(db, 'families/family1/users/owner1/push_tokens/tok1')));
  });

  it('managed child session can GET missing doc, CREATE, READ, rotate token via UPDATE, and DELETE their own push token, and CANNOT read/write sibling or owner tokens', async () => {
    const mcTokenPath = 'families/family1/users/mc1/push_tokens/dev1';
    const child1TokenPath = 'families/family1/users/child1/push_tokens/dev1';
    const owner1TokenPath = 'families/family1/users/owner1/push_tokens/dev1';

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      await setDoc(doc(adminDb, child1TokenPath), validToken({ userId: 'child1', familyId: 'family1' }));
      await setDoc(doc(adminDb, owner1TokenPath), validToken({ userId: 'owner1', familyId: 'family1' }));
    });

    const mcDb = testEnv
      .authenticatedContext('auth_mc1', {
        role: 'child',
        familyId: 'family1',
        childId: 'mc1',
        managedChild: true,
      })
      .firestore();

    // 1. GET missing doc (first-time pre-read)
    const missingSnap = await assertSucceeds(getDoc(doc(mcDb, mcTokenPath)));
    expect(missingSnap.exists()).toBe(false);

    // 2. CREATE own token
    await assertSucceeds(
      setDoc(doc(mcDb, mcTokenPath), validToken({ userId: 'mc1', familyId: 'family1', token: 'fcm-mc1-initial' })),
    );

    // 3. READ own existing token
    const createdSnap = await assertSucceeds(getDoc(doc(mcDb, mcTokenPath)));
    expect(createdSnap.data()?.token).toBe('fcm-mc1-initial');

    // 4. Rotate token + refresh metadata via UPDATE (same shape as registerCurrentDevice base)
    const now = serverTimestamp();
    await assertSucceeds(
      updateDoc(doc(mcDb, mcTokenPath), {
        userId: 'mc1',
        familyId: 'family1',
        token: 'fcm-mc1-rotated',
        platform: 'mobile',
        browser: 'safari',
        enabled: true,
        permission: 'granted',
        appVersion: 'familyquest-web',
        userAgentSummary: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)',
        updatedAt: now,
        lastSeenAt: now,
      }),
    );
    const rotatedSnap = await assertSucceeds(getDoc(doc(mcDb, mcTokenPath)));
    expect(rotatedSnap.data()?.token).toBe('fcm-mc1-rotated');

    // 5. DELETE own token
    await assertSucceeds(deleteDoc(doc(mcDb, mcTokenPath)));

    // 6. CANNOT read or write child1's or owner1's push tokens
    for (const [targetUid, targetPath] of [
      ['child1', child1TokenPath],
      ['owner1', owner1TokenPath],
    ] as const) {
      await assertFails(getDoc(doc(mcDb, targetPath)));
      await assertFails(
        setDoc(doc(mcDb, `families/family1/users/${targetUid}/push_tokens/forged`), validToken({ userId: targetUid, familyId: 'family1' })),
      );
      await assertFails(
        updateDoc(doc(mcDb, targetPath), {
          token: 'hijacked-token',
          updatedAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
        }),
      );
      await assertFails(deleteDoc(doc(mcDb, targetPath)));
    }
  });
});
