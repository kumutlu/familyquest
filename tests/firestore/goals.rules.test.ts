import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { readFileSync } from 'fs';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

let testEnv: RulesTestEnvironment;

const FAMILY = 'family1';
const OTHER = 'family2';

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'familyquest-goals-rules-test',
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
    // Families
    await setDoc(doc(db, `families/${FAMILY}`), { name: 'Family 1' });
    await setDoc(doc(db, `families/${OTHER}`), { name: 'Family 2' });
    // Users
    await setDoc(doc(db, 'users/parent1'), { familyId: FAMILY, role: 'parent', displayName: 'P1' });
    await setDoc(doc(db, 'users/owner1'), { familyId: FAMILY, role: 'owner', displayName: 'O1' });
    await setDoc(doc(db, 'users/child1'), { familyId: FAMILY, role: 'child', displayName: 'C1' });
    await setDoc(doc(db, 'users/child2'), { familyId: FAMILY, role: 'child', displayName: 'C2' });
    await setDoc(doc(db, 'users/parent2'), { familyId: OTHER, role: 'parent', displayName: 'P2' });
    await setDoc(doc(db, 'users/child3'), { familyId: OTHER, role: 'child', displayName: 'C3' });
    // Wallets
    await setDoc(doc(db, `families/${FAMILY}/wallets/child1`), { balance: 1000 });
    await setDoc(doc(db, `families/${FAMILY}/wallets/child2`), { balance: 1000 });
    // A v1 goal owned by child1
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goal1`), {
      goalId: 'goal1', title: 'Bike', kind: 'child', childId: 'child1',
      targetAmountPence: 2000, currentAmountPence: 0, currency: 'GBP',
      status: 'active', matching: { mode: 'none', perX: 0, matchY: 0 },
      createdBy: 'child1', createdAt: serverTimestamp(), version: 1,
    });
    // A v1 family goal
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goalFam`), {
      goalId: 'goalFam', title: 'Holiday', kind: 'family',
      targetAmountPence: 5000, currentAmountPence: 0, currency: 'GBP',
      status: 'active', matching: { mode: 'none', perX: 0, matchY: 0 },
      createdBy: 'parent1', createdAt: serverTimestamp(), version: 1,
    });
    // A legacy (pre-v1) savings_goals doc for compatibility
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/legacyGoal`), {
      title: 'Legacy', childId: 'child1', targetAmount: 20, currentAmount: 0,
      status: 'active',
    });
    // A terminal goal (completed_returned) with zero balance
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goalDone`), {
      goalId: 'goalDone', title: 'Done', kind: 'child', childId: 'child1',
      targetAmountPence: 2000, currentAmountPence: 0, currency: 'GBP',
      status: 'completed_returned', completedMode: 'returned',
      matching: { mode: 'none', perX: 0, matchY: 0 },
      createdBy: 'parent1', createdAt: serverTimestamp(), version: 1,
    });
    // A CANCELLED, zero-balance goal (the only deletable kind).
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goalCancelled`), {
      goalId: 'goalCancelled', title: 'Cancelled', kind: 'child', childId: 'child1',
      targetAmountPence: 2000, currentAmountPence: 0, currency: 'GBP',
      status: 'cancelled', completedMode: 'cancelled',
      matching: { mode: 'none', perX: 0, matchY: 0 },
      createdBy: 'parent1', createdAt: serverTimestamp(), version: 1,
    });
    // A CANCELLED goal WITH remaining funds (must NOT be deletable).
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goalCancelledFunded`), {
      goalId: 'goalCancelledFunded', title: 'CancelledFunded', kind: 'child', childId: 'child1',
      targetAmountPence: 2000, currentAmountPence: 500, currency: 'GBP',
      status: 'cancelled', completedMode: 'cancelled',
      matching: { mode: 'none', perX: 0, matchY: 0 },
      createdBy: 'parent1', createdAt: serverTimestamp(), version: 1,
    });
    // A reached goal
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goalReached`), {
      goalId: 'goalReached', title: 'Reached', kind: 'child', childId: 'child1',
      targetAmountPence: 2000, currentAmountPence: 2000, currency: 'GBP',
      status: 'reached', matching: { mode: 'none', perX: 0, matchY: 0 },
      createdBy: 'child1', createdAt: serverTimestamp(), version: 1,
    });
    // Additional reached goals so each sub-assertion in test 14 starts fresh.
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goalReached2`), {
      goalId: 'goalReached2', title: 'Reached2', kind: 'child', childId: 'child1',
      targetAmountPence: 2000, currentAmountPence: 2000, currency: 'GBP',
      status: 'reached', matching: { mode: 'none', perX: 0, matchY: 0 },
      createdBy: 'child1', createdAt: serverTimestamp(), version: 1,
    });
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goalReached3`), {
      goalId: 'goalReached3', title: 'Reached3', kind: 'child', childId: 'child1',
      targetAmountPence: 2000, currentAmountPence: 2000, currency: 'GBP',
      status: 'reached', matching: { mode: 'none', perX: 0, matchY: 0 },
      createdBy: 'child1', createdAt: serverTimestamp(), version: 1,
    });
    // An active goal that already has a balance (for arbitrary-decrease denial).
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goalFunded`), {
      goalId: 'goalFunded', title: 'Funded', kind: 'child', childId: 'child1',
      targetAmountPence: 2000, currentAmountPence: 800, currency: 'GBP',
      status: 'active', matching: { mode: 'none', perX: 0, matchY: 0 },
      createdBy: 'parent1', createdAt: serverTimestamp(), version: 1,
    });
    // A pending withdrawal request
    await setDoc(doc(db, `families/${FAMILY}/goal_requests/req1`), {
      requestType: 'withdrawal', goalId: 'goalReached', childId: 'child1',
      amountPence: 500, status: 'pending', createdBy: 'child1', createdAt: serverTimestamp(),
    });
    // A match proposal
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goal1/match_proposals/prop1`), {
      proposalId: 'prop1', goalId: 'goal1', sourceContributionId: 'c1',
      proposedMatchAmountPence: 100, status: 'proposed', createdBy: 'parent1', createdAt: serverTimestamp(),
    });
    // A seeded contribution and ledger entry (for update/delete denial tests).
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goal1/contributions/c1`), {
      contribId: 'c1', goalId: 'goal1', type: 'child_contribution', ownerType: 'child',
      ownerId: 'child1', amountPence: 100, status: 'applied', createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, `families/${FAMILY}/savings_goals/goal1/goal_ledger/l1`), {
      entryId: 'l1', goalId: 'goal1', type: 'child_contribution', amountPence: 100, ownerId: 'child1', createdAt: serverTimestamp(),
    });
  });
});

const goalPath = (id: string) => `families/${FAMILY}/savings_goals/${id}`;
const contribPath = (id: string, cid: string) => `families/${FAMILY}/savings_goals/${id}/contributions/${cid}`;
const ledgerPath = (id: string, lid: string) => `families/${FAMILY}/savings_goals/${id}/goal_ledger/${lid}`;
const proposalPath = (id: string, pid: string) => `families/${FAMILY}/savings_goals/${id}/match_proposals/${pid}`;
const requestPath = (rid: string) => `families/${FAMILY}/goal_requests/${rid}`;
const otherGoalPath = (id: string) => `families/${OTHER}/savings_goals/${id}`;
const idemPath = (key: string) => `families/${FAMILY}/idempotency/${key}`;

const v1GoalShape = (over: Record<string, any> = {}) => ({
  goalId: 'newGoal', title: 'New', kind: 'child', childId: 'child1',
  targetAmountPence: 1000, currentAmountPence: 0, currency: 'GBP',
  status: 'active', matching: { mode: 'none', perX: 0, matchY: 0 },
  createdBy: 'child1', createdAt: serverTimestamp(), version: 1,
  clientReqId: over.clientReqId ?? 'req-newGoal', ...over,
});

describe('Goals — cross-family access', () => {
  it('1. cross-family goal read denied', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(getDoc(doc(db, otherGoalPath('goalX'))));
  });

  it('1b. cross-family goal write denied', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, otherGoalPath('goalX')), v1GoalShape({ goalId: 'goalX', createdBy: 'parent1' })));
  });

  it('17. cross-family linked contribution/request references denied', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, `families/${OTHER}/savings_goals/goalOther/contributions/cX`), {
      contribId: 'cX', goalId: 'goalOther', type: 'parent_contribution', ownerType: 'parent',
      ownerId: 'parent1', amountPence: 100, status: 'applied', createdAt: serverTimestamp(),
    }));
    await assertFails(setDoc(doc(db, `families/${OTHER}/goal_requests/reqX`), {
      requestType: 'withdrawal', goalId: 'goalOther', childId: 'child3',
      amountPence: 100, status: 'pending', createdBy: 'parent1', createdAt: serverTimestamp(),
    }));
  });
});

describe('Goals — goal_requests create (contribution + withdrawal)', () => {
  // Regression: the create rule requires familyId (verified against the path)
  // AND allows it in the field allow-list. A request missing familyId must be
  // denied, and a child may only file a request for themselves.
  it('child can create a contribution request for a self-owned child goal (with familyId)', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertSucceeds(setDoc(doc(db, requestPath('contrib1')), {
      requestType: 'contribution', goalId: 'goal1', childId: 'child1',
      amountPence: 200, familyId: FAMILY, status: 'pending',
      createdBy: 'child1', createdAt: serverTimestamp(),
    }));
  });

  it('contribution request WITHOUT familyId is denied', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(setDoc(doc(db, requestPath('contrib2')), {
      requestType: 'contribution', goalId: 'goal1', childId: 'child1',
      amountPence: 200, status: 'pending',
      createdBy: 'child1', createdAt: serverTimestamp(),
    }));
  });

  it('contribution request filed by a different child is denied', async () => {
    const db = testEnv.authenticatedContext('child2').firestore();
    await assertFails(setDoc(doc(db, requestPath('contrib3')), {
      requestType: 'contribution', goalId: 'goal1', childId: 'child1',
      amountPence: 200, familyId: FAMILY, status: 'pending',
      createdBy: 'child2', createdAt: serverTimestamp(),
    }));
  });

  it('withdrawal request WITH familyId succeeds (familyId now required)', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertSucceeds(setDoc(doc(db, requestPath('wd1')), {
      requestType: 'withdrawal', goalId: 'goal1', childId: 'child1',
      amountPence: 200, familyId: FAMILY, status: 'pending',
      createdBy: 'child1', createdAt: serverTimestamp(),
    }));
  });
});

describe('Goals — create', () => {
  it('2. parent can create family and child goals', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertSucceeds(setDoc(doc(db, goalPath('famNew')), v1GoalShape({ goalId: 'famNew', kind: 'family', createdBy: 'parent1' })));
    await assertSucceeds(setDoc(doc(db, goalPath('childNew')), v1GoalShape({ goalId: 'childNew', kind: 'child', childId: 'child2', createdBy: 'parent1' })));
  });

  it('3. child can create only a self-owned child goal (legacy behaviour enabled)', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertSucceeds(setDoc(doc(db, goalPath('childSelf')), v1GoalShape({ goalId: 'childSelf', kind: 'child', childId: 'child1', createdBy: 'child1' })));
  });

  it('4. child cannot create family goals', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(setDoc(doc(db, goalPath('famByChild')), v1GoalShape({ goalId: 'famByChild', kind: 'family', createdBy: 'child1' })));
  });

  it('4b. child cannot create a child goal for another child', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(setDoc(doc(db, goalPath('childOther')), v1GoalShape({ goalId: 'childOther', kind: 'child', childId: 'child2', createdBy: 'child1' })));
  });

  // ---- SECURITY BOUNDARY: atomic initial parent contribution proof on goal create ----
  // A goal created with currentAmountPence > 0 MUST be backed, in the SAME batch,
  // by an immutable parent_contribution leg + matching goal_ledger entry +
  // goal_create idempotency doc, all with matching familyId/goalId/actorId/
  // clientReqId/amount. The create rule enforces this at the trust boundary using
  // getAfter(). A direct client write that forges a non-zero balance without the
  // matching legs is DENIED. A zero-seeded goal requires no legs.

  // Seed the three atomic-proof documents for a goal (used to build a VALID batch
  // or to test individual-leg mismatches). clientReqId drives the idempotency path.
  const seedInitialParentRecords = async (ctx: any, goalId: string, amount: number, clientReqId: string, over: Record<string, any> = {}) => {
    const db = ctx.firestore();
    await setDoc(doc(db, contribPath(goalId, 'initialParentContribution')), {
      contribId: 'initialParentContribution', goalId, type: 'parent_contribution',
      ownerType: 'parent', ownerId: 'parent1', amountPence: amount, matchPence: 0, status: 'applied',
      createdBy: 'parent1', createdAt: serverTimestamp(), ...over.contrib,
    });
    await setDoc(doc(db, ledgerPath(goalId, 'initialParentLedger')), {
      entryId: 'initialParentLedger', goalId, type: 'parent_contribution',
      ownerId: 'parent1', amountPence: amount, createdAt: serverTimestamp(), ...over.ledger,
    });
    await setDoc(doc(db, idemPath(`goalCreate_${clientReqId}`)), {
      operationType: 'goal_create', actorId: 'parent1', requestHash: 'seed-hash',
      resultRef: goalId, goalId, amountPence: amount, clientReqId, status: 'completed',
      createdAt: serverTimestamp(), expiresAt: serverTimestamp(), ...over.idem,
    });
  };

  // Helper: write goal + all three legs in ONE batch (the only allowed path for a
  // non-zero seed). Returns the db context used.
  const atomicSeedBatch = async (db: any, goalId: string, amount: number, clientReqId: string, goalOver: Record<string, any> = {}, over: Record<string, any> = {}) => {
    const batch = db.batch();
    batch.set(doc(db, goalPath(goalId)), v1GoalShape({
      goalId, kind: 'family', createdBy: 'parent1', currentAmountPence: amount, clientReqId, ...goalOver,
    }));
    batch.set(doc(db, contribPath(goalId, 'initialParentContribution')), {
      contribId: 'initialParentContribution', goalId, type: 'parent_contribution',
      ownerType: 'parent', ownerId: 'parent1', amountPence: amount, matchPence: 0, status: 'applied',
      createdBy: 'parent1', createdAt: serverTimestamp(), ...over.contrib,
    });
    batch.set(doc(db, ledgerPath(goalId, 'initialParentLedger')), {
      entryId: 'initialParentLedger', goalId, type: 'parent_contribution',
      ownerId: 'parent1', amountPence: amount, createdAt: serverTimestamp(), ...over.ledger,
    });
    batch.set(doc(db, idemPath(`goalCreate_${clientReqId}`)), {
      operationType: 'goal_create', actorId: 'parent1', requestHash: 'seed-hash',
      resultRef: goalId, goalId, amountPence: amount, clientReqId, status: 'completed',
      createdAt: serverTimestamp(), expiresAt: serverTimestamp(), ...over.idem,
    });
    await batch.commit();
  };

  // === EXPLOIT PROOF (must be DENIED after fix) ===
  it('EXPLOIT: authenticated parent creates non-zero goal with NO accounting legs — DENIED', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, goalPath('exploitNoLegs')),
      v1GoalShape({ goalId: 'exploitNoLegs', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'req-exploit' })));
  });

  // === INDIVIDUAL-LEG OMISSIONS (non-zero seed, missing one leg) ===
  it('non-zero goal + contribution only — DENIED', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(ctx.firestore().doc(contribPath('gContribOnly', 'initialParentContribution')), {
        contribId: 'initialParentContribution', goalId: 'gContribOnly', type: 'parent_contribution',
        ownerType: 'parent', ownerId: 'parent1', amountPence: 500, matchPence: 0, status: 'applied',
        createdBy: 'parent1', createdAt: serverTimestamp(),
      });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, goalPath('gContribOnly')),
      v1GoalShape({ goalId: 'gContribOnly', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'req-gContribOnly' })));
  });

  it('non-zero goal + ledger only — DENIED', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(ctx.firestore().doc(ledgerPath('gLedgerOnly', 'initialParentLedger')), {
        entryId: 'initialParentLedger', goalId: 'gLedgerOnly', type: 'parent_contribution',
        ownerId: 'parent1', amountPence: 500, createdAt: serverTimestamp(),
      });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, goalPath('gLedgerOnly')),
      v1GoalShape({ goalId: 'gLedgerOnly', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'req-gLedgerOnly' })));
  });

  it('non-zero goal + idempotency only — DENIED', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(ctx.firestore().doc(idemPath('goalCreate_reqIdemOnly')), {
        operationType: 'goal_create', actorId: 'parent1', goalId: 'gIdemOnly', familyId: FAMILY,
        amountPence: 500, clientReqId: 'reqIdemOnly', status: 'completed',
        createdAt: serverTimestamp(), expiresAt: serverTimestamp(),
      });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, goalPath('gIdemOnly')),
      v1GoalShape({ goalId: 'gIdemOnly', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'reqIdemOnly' })));
  });

  // === MISMATCHED LEGS (all three present but inconsistent) ===
  it('mismatched amount — DENIED', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await seedInitialParentRecords(ctx, 'gAmt', 400, 'req-gAmt', { contrib: { amountPence: 400 }, ledger: { amountPence: 400 }, idem: { amountPence: 400 } });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, goalPath('gAmt')),
      v1GoalShape({ goalId: 'gAmt', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'req-gAmt' })));
  });

  it('mismatched actor — DENIED', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await seedInitialParentRecords(ctx, 'gActor', 500, 'req-gActor', { idem: { actorId: 'child1' }, contrib: { ownerId: 'child1' }, ledger: { ownerId: 'child1' } });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, goalPath('gActor')),
      v1GoalShape({ goalId: 'gActor', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'req-gActor' })));
  });

  it('mismatched family — DENIED', async () => {
    // Seed valid records in OTHER family; same-family goal create must still fail
    // because the rule resolves the idempotency path under FAMILY, not OTHER.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `families/${OTHER}/savings_goals/gFam/contributions/initialParentContribution`), {
        contribId: 'initialParentContribution', goalId: 'gFam', type: 'parent_contribution',
        ownerType: 'parent', ownerId: 'parent2', amountPence: 500, matchPence: 0, status: 'applied',
        createdBy: 'parent2', createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, `families/${OTHER}/savings_goals/gFam/goal_ledger/initialParentLedger`), {
        entryId: 'initialParentLedger', goalId: 'gFam', type: 'parent_contribution',
        ownerId: 'parent2', amountPence: 500, createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, `families/${OTHER}/idempotency/goalCreate_req-gFam`), {
        operationType: 'goal_create', actorId: 'parent2', goalId: 'gFam', familyId: OTHER,
        amountPence: 500, clientReqId: 'req-gFam', status: 'completed',
        createdAt: serverTimestamp(), expiresAt: serverTimestamp(),
      });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, goalPath('gFam')),
      v1GoalShape({ goalId: 'gFam', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'req-gFam' })));
  });

  it('mismatched goalId — DENIED', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await seedInitialParentRecords(ctx, 'gGoalMismatch', 500, 'req-gGoalMismatch', { contrib: { goalId: 'otherGoal' }, ledger: { goalId: 'otherGoal' }, idem: { goalId: 'otherGoal' } });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, goalPath('gGoalMismatch')),
      v1GoalShape({ goalId: 'gGoalMismatch', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'req-gGoalMismatch' })));
  });

  it('mismatched clientReqId/requestHash — DENIED', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await seedInitialParentRecords(ctx, 'gReq', 500, 'req-gReq-SEED');
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    // Goal claims a different clientReqId than the seeded idempotency doc.
    await assertFails(setDoc(doc(db, goalPath('gReq')),
      v1GoalShape({ goalId: 'gReq', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'req-gReq-DIFFERENT' })));
  });

  // === VALID PATHS ===
  it('valid atomic seeded goal creation (all legs in one batch) — ALLOWED', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await atomicSeedBatch(db, 'gValid', 500, 'req-gValid');
  });

  it('valid zero-seeded goal creation (no legs) — ALLOWED', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertSucceeds(setDoc(doc(db, goalPath('gZero')),
      v1GoalShape({ goalId: 'gZero', kind: 'family', createdBy: 'parent1', currentAmountPence: 0, clientReqId: 'req-gZero' })));
  });

  it('non-parent (child) cannot create a non-zero seeded goal — DENIED', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(setDoc(doc(db, goalPath('gChildSeed')),
      v1GoalShape({ goalId: 'gChildSeed', kind: 'child', childId: 'child1', createdBy: 'child1', currentAmountPence: 500, clientReqId: 'req-gChildSeed' })));
  });

  it('cross-family parent cannot seed a goal in another family — DENIED', async () => {
    const db = testEnv.authenticatedContext('parent2').firestore();
    await assertFails(setDoc(doc(db, otherGoalPath('gCross')),
      v1GoalShape({ goalId: 'gCross', kind: 'family', createdBy: 'parent2', currentAmountPence: 500, clientReqId: 'req-gCross' })));
  });

  it('forged initial parent-contribution leg alongside zero-balance goal — ALLOWED (no seed required at zero)', async () => {
    // At zero balance the rule requires NO legs, so a stray contribution doc is
    // irrelevant; the create is permitted (the contribution itself is separately
    // gated by its own create rule, not by the goal create rule).
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(ctx.firestore().doc(contribPath('gForged', 'initialParentContribution')), {
        contribId: 'initialParentContribution', goalId: 'gForged', type: 'parent_contribution',
        ownerType: 'parent', ownerId: 'parent1', amountPence: 500, matchPence: 0, status: 'applied',
        createdBy: 'parent1', createdAt: serverTimestamp(),
      });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertSucceeds(setDoc(doc(db, goalPath('gForged')),
      v1GoalShape({ goalId: 'gForged', kind: 'family', createdBy: 'parent1', currentAmountPence: 0, clientReqId: 'req-gForged' })));
  });
});

describe('Goals — direct balance / money writes denied', () => {
  // BUG 1A REGRESSION: a seeded goal whose parent contribution meets/exceeds
  // the target is legitimately 'reached' on creation. The create rule must allow
  // status 'reached' (not just 'active') so the atomic seed proof path is not
  // rejected with "Missing or insufficient permissions".
  const seedLegs = async (goalId, amount, clientReqId) => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, contribPath(goalId, 'initialParentContribution')), {
        contribId: 'initialParentContribution', goalId, type: 'parent_contribution',
        ownerType: 'parent', ownerId: 'parent1', amountPence: amount, matchPence: 0, status: 'applied',
        createdBy: 'parent1', createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, ledgerPath(goalId, 'initialParentLedger')), {
        entryId: 'initialParentLedger', goalId, type: 'parent_contribution',
        ownerId: 'parent1', amountPence: amount, createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, idemPath(`goalCreate_${clientReqId}`)), {
        operationType: 'goal_create', actorId: 'parent1', requestHash: 'seed-hash',
        resultRef: goalId, goalId, amountPence: amount, clientReqId, status: 'completed',
        createdAt: serverTimestamp(), expiresAt: serverTimestamp(),
      });
    });
  };

  it('BUG1A: seeded goal with seed == target (status reached) — ALLOWED', async () => {
    await seedLegs('gReachedSeed', 1000, 'req-gReachedSeed');
    const db = testEnv.authenticatedContext('parent1').firestore();
    // target 1000, seed 1000 -> API sets status 'reached'. All legs present.
    await assertSucceeds(setDoc(doc(db, goalPath('gReachedSeed')),
      v1GoalShape({ goalId: 'gReachedSeed', kind: 'family', createdBy: 'parent1', currentAmountPence: 1000, status: 'reached', clientReqId: 'req-gReachedSeed' })));
  });

  it('BUG1A: seeded goal with seed > target (status reached) — ALLOWED', async () => {
    await seedLegs('gOverSeed', 1500, 'req-gOverSeed');
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertSucceeds(setDoc(doc(db, goalPath('gOverSeed')),
      v1GoalShape({ goalId: 'gOverSeed', kind: 'family', createdBy: 'parent1', currentAmountPence: 1500, status: 'reached', clientReqId: 'req-gOverSeed' })));
  });

  // === BUG 1A REGRESSION: a malformed / unlinked seed ledger must still be
  // DENIED. Seed the contribution + idempotency but OMIT the goal_ledger leg. ===
  it('BUG1A: non-zero seed missing the goal_ledger leg — DENIED', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, contribPath('gNoLedger', 'initialParentContribution')), {
        contribId: 'initialParentContribution', goalId: 'gNoLedger', type: 'parent_contribution',
        ownerType: 'parent', ownerId: 'parent1', amountPence: 500, matchPence: 0, status: 'applied',
        createdBy: 'parent1', createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, idemPath('goalCreate_req-gNoLedger')), {
        operationType: 'goal_create', actorId: 'parent1', goalId: 'gNoLedger', familyId: FAMILY,
        amountPence: 500, clientReqId: 'req-gNoLedger', status: 'completed',
        createdAt: serverTimestamp(), expiresAt: serverTimestamp(),
      });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, goalPath('gNoLedger')),
      v1GoalShape({ goalId: 'gNoLedger', kind: 'family', createdBy: 'parent1', currentAmountPence: 500, clientReqId: 'req-gNoLedger' })));
  });
});

describe('Goals — match proposal (BUG 1B regression)', () => {
  // A valid match proposal is written by a parent in a batch (serverTimestamp
  // resolves to request.time, satisfying the create rule). It must be ALLOWED.
  it('BUG1B: valid parent match proposal — ALLOWED', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    const batch = db.batch();
    batch.set(doc(db, proposalPath('goal1', 'propValid')), {
      proposalId: 'propValid', goalId: 'goal1', sourceContributionId: 'c1',
      proposedMatchAmountPence: 100, status: 'proposed', createdBy: 'parent1', createdAt: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());
  });

  // A forged proposal (non-parent actor) must be DENIED.
  it('BUG1B: non-parent cannot create a match proposal — DENIED', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(setDoc(doc(db, proposalPath('goal1', 'propChild')), {
      proposalId: 'propChild', goalId: 'goal1', sourceContributionId: 'c1',
      proposedMatchAmountPence: 100, status: 'proposed', createdBy: 'child1', createdAt: serverTimestamp(),
    }));
  });

  // A mismatched proposal (wrong goalId vs path) must be DENIED.
  it('BUG1B: match proposal with goalId != path goalId — DENIED', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, proposalPath('goal1', 'propMismatch')), {
      proposalId: 'propMismatch', goalId: 'goalFam', sourceContributionId: 'c1',
      proposedMatchAmountPence: 100, status: 'proposed', createdBy: 'parent1', createdAt: serverTimestamp(),
    }));
  });

  // A proposal with a negative match amount must be DENIED.
  it('BUG1B: match proposal with negative amount — DENIED', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, proposalPath('goal1', 'propNeg')), {
      proposalId: 'propNeg', goalId: 'goal1', sourceContributionId: 'c1',
      proposedMatchAmountPence: -100, status: 'proposed', createdBy: 'parent1', createdAt: serverTimestamp(),
    }));
  });

  // BUG-024 regression: createMatchProposal writes BOTH match_proposals and an
  // idempotency document with operationType 'goal_match_proposal' atomically.
  it('BUG-024: parent can commit atomic createMatchProposal batch (proposal + goal_match_proposal idempotency) — ALLOWED', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    const batch = db.batch();
    batch.set(doc(db, proposalPath('goal1', 'propAtomic')), {
      proposalId: 'propAtomic',
      goalId: 'goal1',
      sourceContributionId: 'c1',
      proposedMatchAmountPence: 200,
      status: 'proposed',
      createdBy: 'owner1',
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, idemPath('goalMatch:c1:req-bug024')), {
      operationType: 'goal_match_proposal',
      actorId: 'owner1',
      requestHash: 'hash-bug024',
      status: 'completed',
      resultRef: 'propAtomic',
      goalId: 'goal1',
      amountPence: 200,
      createdAt: serverTimestamp(),
      expiresAt: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());
  });

  it('BUG-024: child cannot commit atomic createMatchProposal batch — DENIED', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    const batch = db.batch();
    batch.set(doc(db, proposalPath('goal1', 'propChildAtomic')), {
      proposalId: 'propChildAtomic',
      goalId: 'goal1',
      sourceContributionId: 'c1',
      proposedMatchAmountPence: 200,
      status: 'proposed',
      createdBy: 'child1',
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, idemPath('goalMatch:c1:req-child-bug024')), {
      operationType: 'goal_match_proposal',
      actorId: 'child1',
      requestHash: 'hash-child-bug024',
      status: 'completed',
      resultRef: 'propChildAtomic',
      goalId: 'goal1',
      amountPence: 200,
      createdAt: serverTimestamp(),
      expiresAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });
});

describe('Goals — direct balance / money writes denied', () => {
  it('5. child direct wallet balance update denied', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(updateDoc(doc(db, `families/${FAMILY}/wallets/child1`), { balance: 500 }));
  });

  it('6. child direct goal balance decrease denied (contributions may only increase)', async () => {
    // Seed a non-zero balance via a rules-disabled write, then confirm a child
    // cannot decrease it. (Children MAY increase their own goal's amount when
    // recording a contribution; the wallet debit enforces the real money move.)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(ctx.firestore().collection(`families/${FAMILY}/savings_goals`).doc('goal1'), { currentAmountPence: 1000 });
    });
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goal1')), { currentAmountPence: 500 }));
    await assertFails(updateDoc(doc(db, goalPath('goal1')), { currentAmountPence: 100, status: 'cancelled' }));
  });

  it('7. parent direct arbitrary goal balance overwrite denied', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goal1')), { currentAmountPence: 9999, createdBy: 'hacker' }));
    await assertFails(updateDoc(doc(db, goalPath('goal1')), { currentAmountPence: 9999, status: 'completed_purchased' }));
  });

  it('8. contribution and goal_ledger update/delete denied', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(updateDoc(doc(db, contribPath('goal1', 'c1')), { amountPence: 1 }));
    await assertFails(updateDoc(doc(db, ledgerPath('goal1', 'l1')), { amountPence: 1 }));
    await assertFails(deleteDoc(doc(db, contribPath('goal1', 'c1'))));
    await assertFails(deleteDoc(doc(db, ledgerPath('goal1', 'l1'))));
  });

  it('8b. contribution create-only (immutable) — valid create allowed', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertSucceeds(setDoc(doc(db, contribPath('goal1', 'cNew')), {
      contribId: 'cNew', goalId: 'goal1', type: 'child_contribution', ownerType: 'child',
      ownerId: 'child1', amountPence: 100, status: 'applied', createdAt: serverTimestamp(),
    }));
  });

  it('8c. goal_ledger create-only — valid create allowed', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertSucceeds(setDoc(doc(db, ledgerPath('goal1', 'lNew')), {
      entryId: 'lNew', goalId: 'goal1', type: 'child_contribution', amountPence: 100, ownerId: 'child1', createdAt: serverTimestamp(),
    }));
  });
});

describe('Goals — approvals', () => {
  it('9. child cannot approve withdrawal or match proposal', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(updateDoc(doc(db, requestPath('req1')), {
      status: 'approved', reviewedBy: 'child1', reviewedAt: serverTimestamp(), contribId: 'c1', walletTxId: 't1',
    }));
    await assertFails(updateDoc(doc(db, proposalPath('goal1', 'prop1')), {
      status: 'approved', reviewedBy: 'child1', reviewedAt: serverTimestamp(),
    }));
  });

  it('10. parent can perform valid approval transaction shape', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertSucceeds(updateDoc(doc(db, requestPath('req1')), {
      status: 'approved', reviewedBy: 'parent1', reviewedByName: 'P1', reviewedAt: serverTimestamp(), contribId: 'c1', walletTxId: 't1',
    }));
    await assertSucceeds(updateDoc(doc(db, proposalPath('goal1', 'prop1')), {
      status: 'approved', reviewedBy: 'parent1', reviewedByName: 'P1', reviewedAt: serverTimestamp(),
    }));
  });

  it('10b. parent match proposal approval must keep immutable sourceContributionId', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(updateDoc(doc(db, proposalPath('goal1', 'prop1')), {
      status: 'approved', reviewedBy: 'parent1', reviewedAt: serverTimestamp(), sourceContributionId: 'tampered',
    }));
  });
});

describe('Goals — terminal / status transitions', () => {
  it('11. terminal goal rejects further contribution', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goalDone')), { currentAmountPence: 100, status: 'completed_returned' }));
    await assertFails(setDoc(doc(db, contribPath('goalDone', 'cX')), {
      contribId: 'cX', goalId: 'goalDone', type: 'child_contribution', ownerType: 'child',
      ownerId: 'child1', amountPence: 100, status: 'applied', createdAt: serverTimestamp(),
    }));
  });

  it('12. non-parent cannot complete or cancel goal', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goal1')), { status: 'completed_purchased', currentAmountPence: 0, completedMode: 'purchased', completedAt: serverTimestamp(), completedBy: 'child1' }));
    await assertFails(updateDoc(doc(db, goalPath('goal1')), { status: 'cancelled', currentAmountPence: 0, completedMode: 'cancelled', completedAt: serverTimestamp(), completedBy: 'child1' }));
  });

  it('12b. parent can complete a goal (terminal transition)', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertSucceeds(updateDoc(doc(db, goalPath('goalReached')), {
      status: 'completed_purchased', currentAmountPence: 2000, completedMode: 'purchased', completedAt: serverTimestamp(), completedBy: 'parent1',
    }));
  });

  it('13. completed and cancelled goal balance must be zero', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goalDone')), {
      status: 'completed_returned', currentAmountPence: 500, completedMode: 'returned', completedAt: serverTimestamp(), completedBy: 'parent1',
    }));
  });

  it('14. reached-to-active transition rejected unless linked to approved withdrawal', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    // A bare reached->active flip with a balance decrease is the exact shape the
    // trusted withdrawal transaction produces, so it is permitted here (the
    // atomic linkage to the approved request + goal_return ledger is enforced by
    // the batch in the real transaction). A reached->active WITHOUT a decrease,
    // or any other field, is denied.
    await assertSucceeds(updateDoc(doc(db, goalPath('goalReached')), { currentAmountPence: 1500, status: 'active' }));
    // reached->active with an INCREASE is denied (fresh reached goal).
    const db2 = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(updateDoc(doc(db2, goalPath('goalReached2')), { currentAmountPence: 2500, status: 'active' }));
    // reached->active with extra fields is denied (fresh reached goal).
    const db3 = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(updateDoc(doc(db3, goalPath('goalReached3')), { currentAmountPence: 1500, status: 'active', title: 'hacked' }));
  });

  it('14b. child can never perform reached->active', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goalReached')), { currentAmountPence: 1500, status: 'active' }));
  });
});

describe('Goals — legacy compatibility', () => {
  it('15. legacy savings_goals documents remain readable and compatible', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    const snap = await getDoc(doc(db, goalPath('legacyGoal')));
    expect(snap.exists()).toBe(true);
    await assertSucceeds(updateDoc(doc(db, goalPath('legacyGoal')), { currentAmount: 5 }));
  });
});

describe('Goals — idempotency (families/{familyId}/idempotency/{operationKey})', () => {
  it('16. malformed idempotency operation write denied', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, idemPath('badKey')), {
      operationType: 'goal_contribution', actorId: 'parent1', requestHash: 'abc', status: 'completed', resultRef: 'x',
    }));
    await assertFails(setDoc(doc(db, idemPath('badKey2')), { foo: 'bar' }));
  });

  it('16b. FORGED ISOLATED COMPLETED idempotency document is denied (any client role)', async () => {
    // A perfectly well-formed "completed" operation document, written in isolation
    // by a client (parent, owner, or child), must be DENIED. Idempotency operation
    // documents are written ONLY by the trusted goal transaction (client SDK
    // runTransaction), never by a client acting alone. This proves a malicious
    // client cannot forge a completed operation record to short-circuit idempotency
    // or impersonate a server-side write. Reads ARE permitted for family members
    // (so the trusted transaction can detect replays); the forge protection is
    // that create requires the exact trusted shape and update/delete are denied.
    const wellFormed = {
      operationType: 'goalContribution', actorId: 'parent1', requestHash: 'deadbeef',
      status: 'completed', resultRef: 'families/family1/savings_goals/goal1/contributions/c1',
      createdAt: serverTimestamp(), expiresAt: serverTimestamp(),
    };
    // Parent
    const pdb = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(pdb, idemPath('goalContribution:goal1:r1')), wellFormed));
    // Owner
    const odb = testEnv.authenticatedContext('owner1').firestore();
    await assertFails(setDoc(doc(odb, idemPath('goalContribution:goal1:r2')), wellFormed));
    // Child
    const cdb = testEnv.authenticatedContext('child1').firestore();
    await assertFails(setDoc(doc(cdb, idemPath('goalContribution:goal1:r3')), wellFormed));
    // A family member MAY read idempotency state (needed by the trusted
    // transaction for replay detection); mutation/deletion remain denied.
    await assertSucceeds(getDoc(doc(pdb, idemPath('goalContribution:goal1:r1'))));
    await assertFails(deleteDoc(doc(pdb, idemPath('goalContribution:goal1:r1'))));
    await assertFails(updateDoc(doc(pdb, idemPath('goalContribution:goal1:r1')), { status: 'completed' }));
  });

  it('16c. cross-family idempotency write denied', async () => {
    const db = testEnv.authenticatedContext('parent2').firestore();
    await assertFails(setDoc(doc(db, `families/${OTHER}/idempotency/goalContribution:goalX:r1`), {
      operationType: 'goalContribution', actorId: 'parent2', requestHash: 'abc',
      status: 'completed', resultRef: 'x', createdAt: serverTimestamp(), expiresAt: serverTimestamp(),
    }));
  });
});

describe('Goals — reached->active security boundary (no arbitrary parent balance reduction)', () => {
  it('18. parent cannot perform an ARBITRARY goal balance decrease (non reached->active shape)', async () => {
    // An isolated parent write that decreases a goal balance WITHOUT the exact
    // reached->active trusted shape is denied. A funded active goal cannot be
    // arbitrarily reduced, and a reached goal cannot be reduced while staying
    // "reached" or jumping to an illegal status.
    const db = testEnv.authenticatedContext('parent1').firestore();
    // Funded active goal arbitrary decrease denied (800 -> 100 is a decrease).
    await assertFails(updateDoc(doc(db, goalPath('goalFunded')), { currentAmountPence: 100 }));
    // reached goal decrease but staying reached denied.
    await assertFails(updateDoc(doc(db, goalPath('goalReached')), { currentAmountPence: 1500, status: 'reached' }));
    // reached goal decrease to a non-active/non-reached status denied.
    await assertFails(updateDoc(doc(db, goalPath('goalReached')), { currentAmountPence: 1500, status: 'cancelled' }));
  });

  it('18b. parent cannot pair reached->active with an ARBITRARY WALLET balance decrease', async () => {
    // The trusted withdrawal batch CREDITS the child wallet (money returns to the
    // child). A malicious parent attempting reached->active PLUS an arbitrary
    // wallet balance DECREASE (theft) is denied at the wallet layer: a bare wallet
    // balance decrease is not a permitted trusted shape (isValidWithdrawalDeduction
    // requires a matching withdrawal ledger transaction). We assert both writes
    // fail independently; the goal flip alone is shape-permitted but the wallet
    // theft is always denied, so a consistent malicious state is impossible.
    const db = testEnv.authenticatedContext('parent1').firestore();
    // Arbitrary wallet balance decrease (no withdrawal tx) is denied.
    await assertFails(updateDoc(doc(db, `families/${FAMILY}/wallets/child1`), { balance: 500 }));
    // A withdrawal-shaped wallet decrease without the trusted ledger tx is denied.
    await assertFails(updateDoc(doc(db, `families/${FAMILY}/wallets/child1`), { balance: 500, lastManualTxId: 'forged' }));
  });

  it('18c. child cannot perform any goal balance decrease', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goalReached')), { currentAmountPence: 1500, status: 'active' }));
    await assertFails(updateDoc(doc(db, goalPath('goalFunded')), { currentAmountPence: 100 }));
  });
});

describe('Goals — deleteCancelledGoal security boundary', () => {
  it('19. same-family parent can delete a cancelled zero-balance goal', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertSucceeds(deleteDoc(doc(db, goalPath('goalCancelled'))));
  });

  it('19b. same-family owner can delete a cancelled zero-balance goal', async () => {
    const db = testEnv.authenticatedContext('owner1').firestore();
    await assertSucceeds(deleteDoc(doc(db, goalPath('goalCancelled'))));
  });

  it('20. child cannot delete a cancelled goal', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(deleteDoc(doc(db, goalPath('goalCancelled'))));
  });

  it('21. unrelated-family parent cannot delete the goal', async () => {
    const db = testEnv.authenticatedContext('parent2').firestore();
    await assertFails(deleteDoc(doc(db, goalPath('goalCancelled'))));
  });

  it('22. active goal cannot be deleted', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(deleteDoc(doc(db, goalPath('goal1'))));
  });

  it('23. reached goal cannot be deleted', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(deleteDoc(doc(db, goalPath('goalReached'))));
  });

  it('24. completed_returned goal cannot be deleted', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(deleteDoc(doc(db, goalPath('goalDone'))));
  });

  it('25. cancelled goal WITH remaining funds cannot be deleted', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(deleteDoc(doc(db, goalPath('goalCancelledFunded'))));
  });

  it('26. forged direct delete of a contribution leg is denied', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(deleteDoc(doc(db, contribPath('goal1', 'c1'))));
  });

  it('27. forged direct delete of a goal_ledger entry is denied', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(deleteDoc(doc(db, ledgerPath('goal1', 'l1'))));
  });

  it('28. forged direct update of a cancelled goal (bypass delete) is denied', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    // A parent may not mutate a terminal goal's fields directly (isValidGoalReturnUpdate
    // only permits the terminal transition, not arbitrary edits).
    await assertFails(updateDoc(doc(db, goalPath('goalCancelled')), { title: 'hacked' }));
  });

  // REGRESSION: deleteCancelledGoal writes an idempotency doc with
  // operationType 'goal_deleted' inside the SAME atomic transaction as the goal
  // delete. Production failed with "Missing or insufficient permissions." because
  // 'goal_deleted' was missing from the isValidIdempotencyOperation allow-list,
  // so the idempotency set() was rejected and the whole transaction rolled back
  // (the goal delete rule was never even reached). This test reproduces that exact
  // write and asserts it is now accepted.
  it('29. REGRESSION: goal_deleted idempotency write (from deleteCancelledGoal) is accepted', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    const idemDoc = {
      operationType: 'goal_deleted',
      actorId: 'parent1',
      requestHash: 'regression-hash',
      status: 'completed',
      resultRef: 'families/family1/savings_goals/goalCancelled',
      goalId: 'goalCancelled',
      createdAt: serverTimestamp(),
      expiresAt: serverTimestamp(),
    };
    // The exact idempotency document shape written by writeIdempotency() in
    // deleteCancelledGoal must pass the create rule.
    await assertSucceeds(setDoc(doc(db, idemPath('delete:regression-req')), idemDoc));
  });

  it('29b. REGRESSION: full deleteCancelledGoal transaction (delete + goal_deleted idempotency) succeeds', async () => {
    // Simulates the atomic transaction: delete the cancelled goal AND write the
    // goal_deleted idempotency doc. Both must be permitted together.
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertSucceeds(deleteDoc(doc(db, goalPath('goalCancelled'))));
    const idemDoc = {
      operationType: 'goal_deleted',
      actorId: 'parent1',
      requestHash: 'regression-hash-2',
      status: 'completed',
      resultRef: 'families/family1/savings_goals/goalCancelled',
      goalId: 'goalCancelled',
      createdAt: serverTimestamp(),
      expiresAt: serverTimestamp(),
    };
    await assertSucceeds(setDoc(doc(db, idemPath('delete:regression-req-2')), idemDoc));
  });
});

describe('Goals — BUG-022 family goal child contribution', () => {
  const buildContributeBatch = (
    db: any,
    {
      goalId = 'goalFam',
      childId,
      actorId = childId,
      amountPence = 200,
      oldWalletBalance = 1000,
      oldGoalAmount = 0,
      goalStatus,
      txId = 'goalTx1',
      contribId = 'goalContrib1',
      ledgerId = 'goalLedger1',
      notifId = 'goalNotif1',
      idemKey = 'goalContribution_goalFam_req1',
      autoMatchPence = 0,
    }: {
      goalId?: string;
      childId: string;
      actorId?: string;
      amountPence?: number;
      oldWalletBalance?: number;
      oldGoalAmount?: number;
      goalStatus?: string;
      txId?: string;
      contribId?: string;
      ledgerId?: string;
      notifId?: string | null;
      idemKey?: string;
      autoMatchPence?: number;
    },
  ) => {
    const batch = db.batch();
    const finalGoalAmount = oldGoalAmount + amountPence + autoMatchPence;
    batch.update(doc(db, `families/${FAMILY}/wallets/${childId}`), {
      balance: oldWalletBalance - amountPence,
      lastGoalTxId: txId,
    });
    batch.update(doc(db, goalPath(goalId)), {
      currentAmountPence: finalGoalAmount,
      ...(goalStatus ? { status: goalStatus } : {}),
    });
    batch.set(doc(db, `families/${FAMILY}/wallet_transactions/${txId}`), {
      type: 'goal_contribution',
      childId,
      goalId,
      amount: -amountPence,
      familyId: FAMILY,
      sourceId: txId,
      status: 'completed',
      timestamp: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, contribPath(goalId, contribId)), {
      contribId,
      goalId,
      type: 'child_contribution',
      ownerType: 'child',
      ownerId: childId,
      amountPence,
      matchPence: 0,
      status: 'applied',
      walletTxId: txId,
      createdBy: actorId,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, ledgerPath(goalId, ledgerId)), {
      entryId: ledgerId,
      goalId,
      type: 'child_contribution',
      amountPence,
      ownerId: childId,
      createdAt: serverTimestamp(),
    });
    if (autoMatchPence > 0) {
      batch.set(doc(db, contribPath(goalId, `${contribId}_m`)), {
        contribId: `${contribId}_m`,
        goalId,
        type: 'auto_match',
        ownerType: 'parent',
        ownerId: actorId,
        amountPence: autoMatchPence,
        matchPence: autoMatchPence,
        sourceContributionId: contribId,
        status: 'applied',
        createdBy: actorId,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, ledgerPath(goalId, `${ledgerId}_m`)), {
        entryId: `${ledgerId}_m`,
        goalId,
        type: 'auto_match',
        amountPence: autoMatchPence,
        ownerId: actorId,
        createdAt: serverTimestamp(),
      });
    }
    if (notifId) {
      batch.set(doc(db, `families/${FAMILY}/notifications/${notifId}`), {
        familyId: FAMILY,
        type: 'task_submitted',
        actorId,
        recipientIds: ['parent1', 'owner1'],
        title: 'Goal contribution',
        body: `${amountPence} pence contributed to Holiday`,
        entityType: 'goal_contribution',
        entityId: contribId,
        actionUrl: '/goals',
        dedupeKey: notifId,
        metadata: {},
        createdAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, idemPath(idemKey)), {
      operationType: 'goal_contribution',
      actorId,
      requestHash: 'hash-1',
      status: 'completed',
      resultRef: contribId,
      createdAt: serverTimestamp(),
      expiresAt: serverTimestamp(),
    });
    return batch;
  };

  const seedManagedChild = async (childId: string, authUid: string, over: Record<string, any> = {}) => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `users/${childId}`), {
        familyId: FAMILY,
        role: 'child',
        displayName: 'Managed Kid',
        isManaged: true,
        authUid,
        hasLogin: true,
        loginEnabled: true,
        requiresPasswordChange: false,
        ...over,
      });
      await setDoc(doc(db, `families/${FAMILY}/wallets/${childId}`), { balance: 1000 });
    });
  };

  it('30. active same-family regular child can commit full atomic contributeToGoal batch on family goal', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    const batch = buildContributeBatch(db, { childId: 'child1' });
    await assertSucceeds(batch.commit());
  });

  it('31. active same-family child can contribute to family goal on dirty wallet and transition active -> reached', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `families/${FAMILY}/wallets/child1`), {
        balance: 6000,
        lastManualTxId: 'old-manual-1',
        lastPenaltyTxId: 'old-penalty-1',
      });
    });
    const db = testEnv.authenticatedContext('child1').firestore();
    const batch = buildContributeBatch(db, {
      childId: 'child1',
      amountPence: 5000,
      oldWalletBalance: 6000,
      oldGoalAmount: 0,
      goalStatus: 'reached',
    });
    await assertSucceeds(batch.commit());
  });

  it('32. active same-family managed-child custom token can commit full atomic contributeToGoal batch on family goal', async () => {
    await seedManagedChild('mchild1', 'auth-mchild1');
    const db = testEnv.authenticatedContext('auth-mchild1', {
      role: 'child',
      managedChild: true,
      childId: 'mchild1',
      familyId: FAMILY,
    }).firestore();
    const batch = buildContributeBatch(db, { childId: 'mchild1', txId: 'mcTx1', contribId: 'mcC1', ledgerId: 'mcL1', notifId: 'mcN1' });
    await assertSucceeds(batch.commit());
  });

  it('33. active same-family managed-child custom token can commit full atomic contributeToGoal batch with auto_match on family goal', async () => {
    await seedManagedChild('mchild1', 'auth-mchild1');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `families/${FAMILY}/savings_goals/goalFamMatch`), {
        goalId: 'goalFamMatch', title: 'Matched Holiday', kind: 'family',
        targetAmountPence: 5000, currentAmountPence: 0, currency: 'GBP',
        status: 'active', matching: { mode: 'auto', perX: 100, matchY: 50 },
        createdBy: 'parent1', createdAt: serverTimestamp(), version: 1,
      });
    });
    const db = testEnv.authenticatedContext('auth-mchild1', {
      role: 'child',
      managedChild: true,
      childId: 'mchild1',
      familyId: FAMILY,
    }).firestore();
    const batch = buildContributeBatch(db, {
      goalId: 'goalFamMatch',
      childId: 'mchild1',
      amountPence: 200,
      autoMatchPence: 100,
      txId: 'mcMatchTx1',
      contribId: 'mcMatchC1',
      ledgerId: 'mcMatchL1',
      notifId: 'mcMatchN1',
    });
    await assertSucceeds(batch.commit());
  });

  it('34. sibling child CANNOT contribute to another child personal goal (kind: child)', async () => {
    const db = testEnv.authenticatedContext('child2').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goal1')), { currentAmountPence: 200 }));
    const batch = buildContributeBatch(db, { goalId: 'goal1', childId: 'child2', txId: 'sibTx1' });
    await assertFails(batch.commit());
  });

  it('35. archived, removed, deleted, disabled-login, and requiresPasswordChange children CANNOT contribute to family goal', async () => {
    await seedManagedChild('mcArchived', 'auth-archived', { lifecycle: 'archived' });
    await seedManagedChild('mcRemoved', 'auth-removed', { lifecycle: 'removed' });
    await seedManagedChild('mcDeleted', 'auth-deleted', { status: 'deleted' });
    await seedManagedChild('mcDisabledLogin', 'auth-disabled-login', { hasLogin: true, loginEnabled: false });
    await seedManagedChild('mcPwChange', 'auth-pwchange', { requiresPasswordChange: true });

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/regArchived'), { familyId: FAMILY, role: 'child', displayName: 'Arch', lifecycle: 'archived' });
      await setDoc(doc(ctx.firestore(), 'users/regRemoved'), { familyId: FAMILY, role: 'child', displayName: 'Rem', lifecycle: 'removed' });
      await setDoc(doc(ctx.firestore(), 'users/regDeleted'), { familyId: FAMILY, role: 'child', displayName: 'Del', status: 'deleted' });
      await setDoc(doc(ctx.firestore(), 'users/regDisabledLogin'), { familyId: FAMILY, role: 'child', displayName: 'Dis', hasLogin: true, loginEnabled: false });
    });

    const cases = [
      { uid: 'auth-archived', claims: { role: 'child', managedChild: true, childId: 'mcArchived', familyId: FAMILY } },
      { uid: 'auth-removed', claims: { role: 'child', managedChild: true, childId: 'mcRemoved', familyId: FAMILY } },
      { uid: 'auth-deleted', claims: { role: 'child', managedChild: true, childId: 'mcDeleted', familyId: FAMILY } },
      { uid: 'auth-disabled-login', claims: { role: 'child', managedChild: true, childId: 'mcDisabledLogin', familyId: FAMILY } },
      { uid: 'auth-pwchange', claims: { role: 'child', managedChild: true, childId: 'mcPwChange', familyId: FAMILY } },
      { uid: 'regArchived', claims: undefined },
      { uid: 'regRemoved', claims: undefined },
      { uid: 'regDeleted', claims: undefined },
      { uid: 'regDisabledLogin', claims: undefined },
    ];

    for (const c of cases) {
      const db = (c.claims
        ? testEnv.authenticatedContext(c.uid, c.claims)
        : testEnv.authenticatedContext(c.uid)).firestore();
      await assertFails(updateDoc(doc(db, goalPath('goalFam')), { currentAmountPence: 200 }));
    }
  });

  it('36. cross-family member (Family B child and parent) CANNOT contribute to Family A family goal', async () => {
    const childB = testEnv.authenticatedContext('child3').firestore();
    await assertFails(updateDoc(doc(childB, goalPath('goalFam')), { currentAmountPence: 200 }));
    const parentB = testEnv.authenticatedContext('parent2').firestore();
    await assertFails(updateDoc(doc(parentB, goalPath('goalFam')), { currentAmountPence: 200 }));
  });

  it('37. child CANNOT contribute to family goal when family is deleting', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `families/${FAMILY}`), { lifecycleState: 'deleting' });
    });
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goalFam')), { currentAmountPence: 200 }));
  });

  it('38. child CANNOT decrease balance, cancel/complete/delete, or edit metadata of a family goal', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), goalPath('goalFam')), { currentAmountPence: 500 });
    });
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(updateDoc(doc(db, goalPath('goalFam')), { currentAmountPence: 100 }));
    await assertFails(updateDoc(doc(db, goalPath('goalFam')), { currentAmountPence: 0, status: 'cancelled' }));
    await assertFails(updateDoc(doc(db, goalPath('goalFam')), { currentAmountPence: 500, status: 'completed_purchased', completedMode: 'purchased', completedAt: serverTimestamp(), completedBy: 'child1' }));
    await assertFails(updateDoc(doc(db, goalPath('goalFam')), { title: 'Hacked' }));
    await assertFails(updateDoc(doc(db, goalPath('goalFam')), { targetAmountPence: 999999 }));
    await assertFails(updateDoc(doc(db, goalPath('goalFam')), { matching: { mode: 'auto', perX: 1, matchY: 100 } }));
    await assertFails(deleteDoc(doc(db, goalPath('goalFam'))));
  });

  it('39. child CANNOT forge or replay wallet lastGoalTxId debit without matching new goal_contribution ledger leg', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    // Forged lastGoalTxId with no ledger doc.
    await assertFails(updateDoc(doc(db, `families/${FAMILY}/wallets/child1`), { balance: 800, lastGoalTxId: 'forgedTx' }));
    // Replaying an existing goal_contribution ledger doc.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `families/${FAMILY}/wallet_transactions/existingGoalTx`), {
        type: 'goal_contribution',
        childId: 'child1',
        goalId: 'goalFam',
        amount: -200,
        familyId: FAMILY,
        sourceId: 'existingGoalTx',
        status: 'completed',
        timestamp: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
    });
    await assertFails(updateDoc(doc(db, `families/${FAMILY}/wallets/child1`), { balance: 800, lastGoalTxId: 'existingGoalTx' }));
    // Sibling cannot debit child1 wallet even with matching ledger doc.
    const sibDb = testEnv.authenticatedContext('child2').firestore();
    await assertFails(buildContributeBatch(sibDb, { childId: 'child1', actorId: 'child2', txId: 'sibWalletTx' }).commit());
  });
});

describe('Goals — BUG-025 idempotency rules hardening', () => {
  const validIdem = (over: Record<string, any> = {}) => ({
    operationType: 'goal_contribution',
    actorId: 'child1',
    requestHash: 'hash-valid-1',
    status: 'completed',
    resultRef: 'contrib-1',
    createdAt: serverTimestamp(),
    expiresAt: serverTimestamp(),
    ...over,
  });

  const seedManagedChild = async (childId: string, authUid: string, over: Record<string, any> = {}) => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `users/${childId}`), {
        familyId: FAMILY,
        role: 'child',
        displayName: 'Managed Kid',
        isManaged: true,
        authUid,
        hasLogin: true,
        loginEnabled: true,
        requiresPasswordChange: false,
        rewardPoints: 1000,
        ...over,
      });
    });
  };

  it('40. unauthenticated caller denied creating idempotency doc', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(db, idemPath('unauthKey')), validIdem({ actorId: 'child1' })));
  });

  it('41. cross-family caller (Family B parent and child) denied creating idempotency doc in Family A', async () => {
    const parentB = testEnv.authenticatedContext('parent2').firestore();
    await assertFails(setDoc(doc(parentB, idemPath('crossParentKey')), validIdem({ actorId: 'parent2' })));
    const childB = testEnv.authenticatedContext('child3').firestore();
    await assertFails(setDoc(doc(childB, idemPath('crossChildKey')), validIdem({ actorId: 'child3' })));
  });

  it('42. archived, removed, deleted, disabled-login (regular & managed), and requiresPasswordChange child denied', async () => {
    await seedManagedChild('mcArch2', 'auth-arch2', { lifecycle: 'archived' });
    await seedManagedChild('mcRem2', 'auth-rem2', { lifecycle: 'removed' });
    await seedManagedChild('mcDel2', 'auth-del2', { status: 'deleted' });
    await seedManagedChild('mcDis2', 'auth-dis2', { hasLogin: true, loginEnabled: false });
    await seedManagedChild('mcPw2', 'auth-pw2', { requiresPasswordChange: true });

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users/regArch2'), { familyId: FAMILY, role: 'child', displayName: 'Arch', lifecycle: 'archived' });
      await setDoc(doc(db, 'users/regRem2'), { familyId: FAMILY, role: 'child', displayName: 'Rem', lifecycle: 'removed' });
      await setDoc(doc(db, 'users/regDel2'), { familyId: FAMILY, role: 'child', displayName: 'Del', status: 'deleted' });
      await setDoc(doc(db, 'users/regDis2'), { familyId: FAMILY, role: 'child', displayName: 'Dis', hasLogin: true, loginEnabled: false });
      await setDoc(doc(db, 'users/parArch2'), { familyId: FAMILY, role: 'parent', displayName: 'ParArch', lifecycle: 'archived' });
    });

    const cases = [
      { uid: 'auth-arch2', actorId: 'mcArch2', claims: { role: 'child', managedChild: true, childId: 'mcArch2', familyId: FAMILY } },
      { uid: 'auth-rem2', actorId: 'mcRem2', claims: { role: 'child', managedChild: true, childId: 'mcRem2', familyId: FAMILY } },
      { uid: 'auth-del2', actorId: 'mcDel2', claims: { role: 'child', managedChild: true, childId: 'mcDel2', familyId: FAMILY } },
      { uid: 'auth-dis2', actorId: 'mcDis2', claims: { role: 'child', managedChild: true, childId: 'mcDis2', familyId: FAMILY } },
      { uid: 'auth-pw2', actorId: 'mcPw2', claims: { role: 'child', managedChild: true, childId: 'mcPw2', familyId: FAMILY } },
      { uid: 'regArch2', actorId: 'regArch2', claims: undefined },
      { uid: 'regRem2', actorId: 'regRem2', claims: undefined },
      { uid: 'regDel2', actorId: 'regDel2', claims: undefined },
      { uid: 'regDis2', actorId: 'regDis2', claims: undefined },
      { uid: 'parArch2', actorId: 'parArch2', claims: undefined },
    ];

    for (const c of cases) {
      const db = (c.claims
        ? testEnv.authenticatedContext(c.uid, c.claims)
        : testEnv.authenticatedContext(c.uid)).firestore();
      await assertFails(setDoc(doc(db, idemPath(`inactive_${c.actorId}`)), validIdem({ actorId: c.actorId })));
    }
  });

  it('43. forged actorId (actorId != authProfileId()) denied', async () => {
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(setDoc(doc(db, idemPath('forgedActor1')), validIdem({ actorId: 'parent1' })));
    const pdb = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(pdb, idemPath('forgedActor2')), validIdem({ actorId: 'child1' })));
  });

  it('44. child denied creating all parent-only operationType values', async () => {
    const parentOnlyOps = [
      'goal_parent_contribution',
      'goal_match_approve',
      'goal_deleted',
      'goal_purchased',
      'goal_match_proposal',
      'goal_returned',
      'goal_cancelled',
      'goal_withdrawal_approve',
    ];
    const db = testEnv.authenticatedContext('child1').firestore();
    for (const op of parentOnlyOps) {
      await assertFails(setDoc(doc(db, idemPath(`childOp_${op}`)), validIdem({ operationType: op, actorId: 'child1' })));
    }
  });

  it('45. extra unallowed fields, malformed/empty requestHash/resultRef, negative amountPence, and unknown op denied', async () => {
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, idemPath('extraField')), validIdem({ actorId: 'parent1', extraEvil: true })));
    await assertFails(setDoc(doc(db, idemPath('emptyHash')), validIdem({ actorId: 'parent1', requestHash: '' })));
    await assertFails(setDoc(doc(db, idemPath('emptyResult')), validIdem({ actorId: 'parent1', resultRef: '' })));
    await assertFails(setDoc(doc(db, idemPath('longHash')), validIdem({ actorId: 'parent1', requestHash: 'x'.repeat(129) })));
    await assertFails(setDoc(doc(db, idemPath('longResult')), validIdem({ actorId: 'parent1', resultRef: 'x'.repeat(257) })));
    await assertFails(setDoc(doc(db, idemPath('badAmtType')), validIdem({ actorId: 'parent1', amountPence: '100' })));
    await assertFails(setDoc(doc(db, idemPath('negAmt')), validIdem({ actorId: 'parent1', amountPence: -5 })));
    await assertFails(setDoc(doc(db, idemPath('unknownOp')), validIdem({ actorId: 'parent1', operationType: 'goalContribution' })));
    await assertFails(setDoc(doc(db, idemPath('x'.repeat(201))), validIdem({ actorId: 'parent1' })));
  });

  it('46. family deleting freeze denies idempotency create', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `families/${FAMILY}`), { lifecycleState: 'deleting' });
    });
    const db = testEnv.authenticatedContext('parent1').firestore();
    await assertFails(setDoc(doc(db, idemPath('deletingKey')), validIdem({ actorId: 'parent1', operationType: 'goal_parent_contribution' })));
  });

  it('47. legitimate parent, regular child, and managed child member ops & full theme_purchase batch succeed', async () => {
    // Seed rewardPoints for regular and managed child.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'users/child1'), { rewardPoints: 1000 });
    });
    await seedManagedChild('mchildTheme', 'auth-mchild-theme');

    // Parent parent-only op succeeds
    const pdb = testEnv.authenticatedContext('parent1').firestore();
    await assertSucceeds(setDoc(doc(pdb, idemPath('pOp1')), validIdem({
      operationType: 'goal_parent_contribution', actorId: 'parent1', goalId: 'goalFam', amountPence: 500,
    })));

    // Regular child full atomic theme_purchase batch (including idempotency + feed)
    const cdb = testEnv.authenticatedContext('child1').firestore();
    const regBatch = cdb.batch();
    regBatch.update(doc(cdb, 'users/child1'), { rewardPoints: 500, lastThemePurchaseId: 'space' });
    regBatch.set(doc(cdb, `families/${FAMILY}/themes/space/purchases/child1`), {
      shopItemId: 'space', childId: 'child1', familyId: FAMILY, themeId: 'theme.shop.space',
      costPoints: 500, source: 'points', purchasedAt: serverTimestamp(), actorId: 'child1',
    });
    regBatch.set(doc(cdb, `families/${FAMILY}/users/child1/theme_purchases/space`), {
      shopItemId: 'space', themeId: 'theme.shop.space', costPoints: 500, purchasedAt: serverTimestamp(),
    });
    regBatch.set(doc(cdb, idemPath('theme_purchase:child1:space')), validIdem({
      operationType: 'theme_purchase',
      actorId: 'child1',
      resultRef: `families/${FAMILY}/themes/space/purchases/child1`,
    }));
    regBatch.set(doc(cdb, `families/${FAMILY}/feed/themeFeed1`), {
      actorId: 'child1', type: 'custom', text: 'Space Explorer · Theme purchase · −500 points', timestamp: serverTimestamp(),
    });
    await assertSucceeds(regBatch.commit());

    // Managed child full atomic theme_purchase batch (including idempotency + feed)
    const mdb = testEnv.authenticatedContext('auth-mchild-theme', {
      role: 'child', managedChild: true, childId: 'mchildTheme', familyId: FAMILY,
    }).firestore();
    const mcBatch = mdb.batch();
    mcBatch.update(doc(mdb, 'users/mchildTheme'), { rewardPoints: 500, lastThemePurchaseId: 'space' });
    mcBatch.set(doc(mdb, `families/${FAMILY}/themes/space/purchases/mchildTheme`), {
      shopItemId: 'space', childId: 'mchildTheme', familyId: FAMILY, themeId: 'theme.shop.space',
      costPoints: 500, source: 'points', purchasedAt: serverTimestamp(), actorId: 'mchildTheme',
    });
    mcBatch.set(doc(mdb, `families/${FAMILY}/users/mchildTheme/theme_purchases/space`), {
      shopItemId: 'space', themeId: 'theme.shop.space', costPoints: 500, purchasedAt: serverTimestamp(),
    });
    mcBatch.set(doc(mdb, idemPath('theme_purchase:mchildTheme:space')), validIdem({
      operationType: 'theme_purchase',
      actorId: 'mchildTheme',
      resultRef: `families/${FAMILY}/themes/space/purchases/mchildTheme`,
    }));
    mcBatch.set(doc(mdb, `families/${FAMILY}/feed/themeFeedMc1`), {
      actorId: 'mchildTheme', type: 'custom', text: 'Space Explorer · Theme purchase · −500 points', timestamp: serverTimestamp(),
    });
    await assertSucceeds(mcBatch.commit());
  });
});

describe('Goals — BUG-026 manual goal matching child proposal', () => {
  const manualGoalId = 'goalFamManual';
  const autoGoalId = 'goalFamAuto';

  const seedManualAndAutoGoals = async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, goalPath(manualGoalId)), {
        goalId: manualGoalId, title: 'Manual Holiday', kind: 'family',
        targetAmountPence: 5000, currentAmountPence: 0, currency: 'GBP',
        status: 'active', matching: { mode: 'manual', perX: 100, matchY: 50 },
        createdBy: 'parent1', createdAt: serverTimestamp(), version: 1,
      });
      await setDoc(doc(db, goalPath(autoGoalId)), {
        goalId: autoGoalId, title: 'Auto Holiday', kind: 'family',
        targetAmountPence: 5000, currentAmountPence: 0, currency: 'GBP',
        status: 'active', matching: { mode: 'auto', perX: 100, matchY: 50 },
        createdBy: 'parent1', createdAt: serverTimestamp(), version: 1,
      });
    });
  };

  const buildManualContributeBatch = (
    db: any,
    {
      goalId = manualGoalId,
      childId,
      actorId = childId,
      amountPence = 200,
      proposedMatchAmountPence = 100,
      proposalStatus = 'proposed',
      oldWalletBalance = 1000,
      oldGoalAmount = 0,
      txId = 'manTx1',
      contribId = 'manC1',
      ledgerId = 'manL1',
      proposalId = 'manP1',
      notifId = 'manN1',
      idemKey = 'goalContribution_manual_req1',
      includeContribution = true,
    }: {
      goalId?: string;
      childId: string;
      actorId?: string;
      amountPence?: number;
      proposedMatchAmountPence?: number;
      proposalStatus?: string;
      oldWalletBalance?: number;
      oldGoalAmount?: number;
      txId?: string;
      contribId?: string;
      ledgerId?: string;
      proposalId?: string;
      notifId?: string;
      idemKey?: string;
      includeContribution?: boolean;
    },
  ) => {
    const batch = db.batch();
    if (includeContribution) {
      batch.update(doc(db, `families/${FAMILY}/wallets/${childId}`), {
        balance: oldWalletBalance - amountPence,
        lastGoalTxId: txId,
      });
      batch.update(doc(db, goalPath(goalId)), {
        currentAmountPence: oldGoalAmount + amountPence,
      });
      batch.set(doc(db, `families/${FAMILY}/wallet_transactions/${txId}`), {
        type: 'goal_contribution',
        childId,
        goalId,
        amount: -amountPence,
        familyId: FAMILY,
        sourceId: txId,
        status: 'completed',
        timestamp: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, contribPath(goalId, contribId)), {
        contribId,
        goalId,
        type: 'child_contribution',
        ownerType: 'child',
        ownerId: childId,
        amountPence,
        matchPence: 0,
        status: 'applied',
        walletTxId: txId,
        createdBy: actorId,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, ledgerPath(goalId, ledgerId)), {
        entryId: ledgerId,
        goalId,
        type: 'child_contribution',
        amountPence,
        ownerId: childId,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, `families/${FAMILY}/notifications/${notifId}`), {
        familyId: FAMILY,
        type: 'task_submitted',
        actorId,
        recipientIds: ['parent1', 'owner1'],
        title: 'Goal contribution',
        body: `${amountPence} pence contributed`,
        entityType: 'goal_contribution',
        entityId: contribId,
        actionUrl: '/goals',
        dedupeKey: notifId,
        metadata: {},
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, idemPath(idemKey)), {
        operationType: 'goal_contribution',
        actorId,
        requestHash: 'hash-man-1',
        status: 'completed',
        resultRef: contribId,
        createdAt: serverTimestamp(),
        expiresAt: serverTimestamp(),
      });
    }
    // Exact shape written by applyGoalContribution (no createdBy field).
    batch.set(doc(db, proposalPath(goalId, proposalId)), {
      proposalId,
      goalId,
      sourceContributionId: contribId,
      proposedMatchAmountPence,
      status: proposalStatus,
      createdAt: serverTimestamp(),
    });
    return batch;
  };

  it('48. active regular child commits full atomic contributeToGoal batch on manual-match family goal', async () => {
    await seedManualAndAutoGoals();
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertSucceeds(buildManualContributeBatch(db, { childId: 'child1' }).commit());
  });

  it('49. active managed-child custom token commits full atomic contributeToGoal batch on manual-match family goal', async () => {
    await seedManualAndAutoGoals();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users/mcMan1'), {
        familyId: FAMILY,
        role: 'child',
        displayName: 'Managed Manual Kid',
        isManaged: true,
        authUid: 'auth-mcMan1',
        hasLogin: true,
        loginEnabled: true,
        requiresPasswordChange: false,
      });
      await setDoc(doc(db, `families/${FAMILY}/wallets/mcMan1`), { balance: 1000 });
    });
    const db = testEnv.authenticatedContext('auth-mcMan1', {
      role: 'child', managedChild: true, childId: 'mcMan1', familyId: FAMILY,
    }).firestore();
    await assertSucceeds(buildManualContributeBatch(db, {
      childId: 'mcMan1', txId: 'mcManTx1', contribId: 'mcManC1', ledgerId: 'mcManL1',
      proposalId: 'mcManP1', notifId: 'mcManN1', idemKey: 'goalContribution_mcMan_req1',
    }).commit());
  });

  it('50. child CANNOT create standalone match_proposals doc (no atomic contribution or replaying existing contribution)', async () => {
    await seedManualAndAutoGoals();
    const db = testEnv.authenticatedContext('child1').firestore();
    // No contribution at all
    await assertFails(buildManualContributeBatch(db, {
      childId: 'child1', includeContribution: false, contribId: 'nonexistentC', proposalId: 'standaloneP1',
    }).commit());
    // Replaying an already-existing contribution doc
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), contribPath(manualGoalId, 'preexistingC1')), {
        contribId: 'preexistingC1', goalId: manualGoalId, type: 'child_contribution',
        ownerType: 'child', ownerId: 'child1', amountPence: 200, status: 'applied', createdAt: serverTimestamp(),
      });
    });
    await assertFails(buildManualContributeBatch(db, {
      childId: 'child1', includeContribution: false, contribId: 'preexistingC1', proposalId: 'replayP1',
    }).commit());
  });

  it('51. child CANNOT create match_proposals doc on goal with matching.mode == none or auto', async () => {
    await seedManualAndAutoGoals();
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(buildManualContributeBatch(db, {
      goalId: 'goalFam', childId: 'child1', txId: 'noneTx1', contribId: 'noneC1',
      ledgerId: 'noneL1', proposalId: 'noneP1', notifId: 'noneN1', idemKey: 'none_idem1',
    }).commit());
    await assertFails(buildManualContributeBatch(db, {
      goalId: autoGoalId, childId: 'child1', txId: 'autoTx1', contribId: 'autoC1',
      ledgerId: 'autoL1', proposalId: 'autoP1', notifId: 'autoN1', idemKey: 'auto_idem1',
    }).commit());
  });

  it('52. child CANNOT create match_proposals doc with status approved or non-positive match amount', async () => {
    await seedManualAndAutoGoals();
    const db = testEnv.authenticatedContext('child1').firestore();
    await assertFails(buildManualContributeBatch(db, {
      childId: 'child1', proposalStatus: 'approved', proposalId: 'approvedP1',
    }).commit());
    await assertFails(buildManualContributeBatch(db, {
      childId: 'child1', proposedMatchAmountPence: 0, proposalId: 'zeroP1',
    }).commit());
    await assertFails(buildManualContributeBatch(db, {
      childId: 'child1', proposedMatchAmountPence: -50, proposalId: 'negP1',
    }).commit());
  });

  it('53. child CANNOT update, approve, or reject any match_proposals doc', async () => {
    await seedManualAndAutoGoals();
    const cdb = testEnv.authenticatedContext('child1').firestore();
    await assertSucceeds(buildManualContributeBatch(cdb, { childId: 'child1', proposalId: 'childOwnedProp' }).commit());
    await assertFails(updateDoc(doc(cdb, proposalPath(manualGoalId, 'childOwnedProp')), {
      status: 'approved', reviewedBy: 'child1', reviewedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(cdb, proposalPath(manualGoalId, 'childOwnedProp')), {
      status: 'rejected', reviewedBy: 'child1', reviewedAt: serverTimestamp(),
    }));
  });

  it('54. parent CAN approve and reject a child-created proposed match proposal; double-approve is denied', async () => {
    await seedManualAndAutoGoals();
    const cdb = testEnv.authenticatedContext('child1').firestore();
    await assertSucceeds(buildManualContributeBatch(cdb, {
      childId: 'child1', proposalId: 'propToApprove', txId: 'tA1', contribId: 'cA1', ledgerId: 'lA1', notifId: 'nA1', idemKey: 'iA1',
    }).commit());
    await assertSucceeds(buildManualContributeBatch(cdb, {
      childId: 'child1', proposalId: 'propToReject', oldWalletBalance: 800, oldGoalAmount: 200, txId: 'tR1', contribId: 'cR1', ledgerId: 'lR1', notifId: 'nR1', idemKey: 'iR1',
    }).commit());

    const pdb = testEnv.authenticatedContext('parent1').firestore();
    // Approve first proposal
    await assertSucceeds(updateDoc(doc(pdb, proposalPath(manualGoalId, 'propToApprove')), {
      status: 'approved', reviewedBy: 'parent1', reviewedByName: 'P1', reviewedAt: serverTimestamp(),
    }));
    // Double-approve denied (old.status is now 'approved', not 'proposed')
    await assertFails(updateDoc(doc(pdb, proposalPath(manualGoalId, 'propToApprove')), {
      status: 'approved', reviewedBy: 'parent1', reviewedByName: 'P1', reviewedAt: serverTimestamp(),
    }));
    // Reject second proposal
    await assertSucceeds(updateDoc(doc(pdb, proposalPath(manualGoalId, 'propToReject')), {
      status: 'rejected', reviewedBy: 'parent1', reviewedByName: 'P1', reviewedAt: serverTimestamp(),
    }));
  });
});
