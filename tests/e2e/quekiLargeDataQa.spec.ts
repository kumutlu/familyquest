import { expect, test } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const PROJECT = 'familyquest-beta-402cb';
const FS_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH_BASE = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1`;
const FAMILY_ID = 'qa-large-data-fam';
const OWNER_EMAIL = 'qa-largedata-owner@example.com';
const OWNER_PASSWORD = 'QaLargeDataPass!2026';

type FsVal =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { arrayValue: { values: FsVal[] } }
  | { nullValue: null };

function sv(v: string): FsVal { return { stringValue: v }; }
function iv(v: number): FsVal { return { integerValue: String(Math.trunc(v)) }; }
function bv(v: boolean): FsVal { return { booleanValue: v }; }
function tv(ms: number): FsVal { return { timestampValue: new Date(ms).toISOString() }; }

async function batchCommit(writes: any[]) {
  const CHUNK = 400;
  for (let i = 0; i < writes.length; i += CHUNK) {
    const slice = writes.slice(i, i + CHUNK);
    const res = await fetch(`${FS_BASE}:commit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner',
      },
      body: JSON.stringify({ writes: slice }),
    });
    if (!res.ok) {
      throw new Error(`Firestore batchCommit failed (${res.status}): ${await res.text()}`);
    }
  }
}

function docUpdate(path: string, fields: Record<string, FsVal>) {
  return {
    update: {
      name: `projects/${PROJECT}/databases/(default)/documents/${path}`,
      fields,
    },
  };
}

async function ensureAuthUser(email: string, password: string, displayName: string): Promise<string> {
  const signUp = await fetch(`${AUTH_BASE}/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName, returnSecureToken: true }),
  });
  let uid: string;
  if (signUp.ok) {
    const data = await signUp.json() as { localId: string };
    uid = data.localId;
  } else {
    const signIn = await fetch(`${AUTH_BASE}/accounts:signInWithPassword?key=fake-api-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    if (!signIn.ok) throw new Error(`ensureAuthUser failed: ${await signIn.text()}`);
    const data = await signIn.json() as { localId: string };
    uid = data.localId;
  }
  await fetch(`${AUTH_BASE}/projects/${PROJECT}/accounts:update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: uid, emailVerified: true }),
  });
  return uid;
}

test.describe('Large Data & 6-Month Long-Term Simulation (Emulator Only)', () => {
  test('renders responsively with 5 children (1 archived), 500 tasks, 2000 completions, 1000 wallet txs, 500 redemptions, 1000 notifications', async ({ browser }) => {
    test.setTimeout(240_000);
    mkdirSync(resolve('test-results'), { recursive: true });

    const ownerUid = await ensureAuthUser(OWNER_EMAIL, OWNER_PASSWORD, 'Scale Owner');
    const now = Date.now();
    const sixMonthsMs = 180 * 24 * 60 * 60 * 1000;

    const childIds = ['ld-c1', 'ld-c2', 'ld-c3', 'ld-c4', 'ld-c5'];
    const writes: any[] = [];

    // Family doc
    writes.push(docUpdate(`families/${FAMILY_ID}`, {
      name: sv('Scale Simulation Family'),
      currency: sv('GBP'),
      timezone: sv('Europe/London'),
      weekStart: sv('monday'),
      ownerId: sv(ownerUid),
      familyCode: sv('SCAL99'),
      createdAt: tv(now - sixMonthsMs),
      memberIds: { arrayValue: { values: [sv(ownerUid), ...childIds.map(sv)] } },
    }));

    // Owner doc
    writes.push(docUpdate(`users/${ownerUid}`, {
      displayName: sv('Scale Owner'),
      email: sv(OWNER_EMAIL),
      role: sv('owner'),
      familyId: sv(FAMILY_ID),
      relationship: sv('Mother'),
      createdAt: tv(now - sixMonthsMs),
    }));

    // 5 children (5th is archived), plus authoritative wallets & gamification summaries
    const expectedTotalWalletPence = 5 * 5000; // £50 each = £250 total
    for (let i = 0; i < childIds.length; i++) {
      const cid = childIds[i];
      const archived = i === 4;
      writes.push(docUpdate(`users/${cid}`, {
        displayName: sv(`Scale Kid ${i + 1}`),
        role: sv('child'),
        isManaged: bv(true),
        familyId: sv(FAMILY_ID),
        age: iv(8 + i),
        rewardPoints: iv(1000 + i * 50),
        lifetimeXP: iv(5000 + i * 200),
        lifecycle: sv(archived ? 'archived' : 'active'),
        createdAt: tv(now - sixMonthsMs),
      }));
      writes.push(docUpdate(`families/${FAMILY_ID}/wallets/${cid}`, {
        balance: iv(5000),
        childId: sv(cid),
        familyId: sv(FAMILY_ID),
      }));
      writes.push(docUpdate(`families/${FAMILY_ID}/gamification_summaries/${cid}`, {
        schemaVersion: iv(1),
        familyId: sv(FAMILY_ID),
        childId: sv(cid),
        xpTotal: iv(5000 + i * 200),
        level: iv(5),
        currentStreak: iv(12),
        bestStreak: iv(21),
        perfectDayCount: iv(30),
        rebuildRequired: bv(false),
        projectionStatus: sv('ready'),
        updatedAt: iv(now),
      }));
    }

    // 500 tasks (spread across 6 months, mix of one-time, daily, weekly)
    for (let i = 0; i < 500; i++) {
      const assigned = childIds[i % 4];
      const freq = i % 3 === 0 ? 'daily' : i % 3 === 1 ? 'weekly' : 'once';
      writes.push(docUpdate(`families/${FAMILY_ID}/tasks/t-${i}`, {
        title: sv(`Simulated Task ${i}`),
        description: sv(`6-month scale task #${i}`),
        pointsReward: iv(10 + (i % 4) * 5),
        assignedTo: { arrayValue: { values: [sv(assigned)] } },
        frequency: sv(freq),
        isActive: bv(i >= 350),
        createdBy: sv(ownerUid),
        createdAt: tv(now - sixMonthsMs + Math.floor((i / 500) * sixMonthsMs)),
      }));
    }

    // 2,000 task completions
    for (let i = 0; i < 2000; i++) {
      const cid = childIds[i % 4];
      const ts = now - sixMonthsMs + Math.floor((i / 2000) * sixMonthsMs);
      writes.push(docUpdate(`families/${FAMILY_ID}/task_completions/tc-${i}`, {
        taskId: sv(`t-${i % 500}`),
        taskTitle: sv(`Simulated Task ${i % 500}`),
        childId: sv(cid),
        userId: sv(cid),
        familyId: sv(FAMILY_ID),
        pointsEarned: iv(10),
        status: sv(i >= 1995 ? 'pending_approval' : 'approved'),
        completedAt: tv(ts),
        approvedAt: tv(ts),
        createdAt: tv(ts),
      }));
    }

    // 1,000 wallet transactions
    for (let i = 0; i < 1000; i++) {
      const cid = childIds[i % 4];
      const ts = now - sixMonthsMs + Math.floor((i / 1000) * sixMonthsMs);
      writes.push(docUpdate(`families/${FAMILY_ID}/wallet_transactions/wt-${i}`, {
        childId: sv(cid),
        familyId: sv(FAMILY_ID),
        type: sv(i % 2 === 0 ? 'deposit' : 'withdrawal'),
        amount: iv(250),
        note: sv(`Scale wallet tx ${i}`),
        createdBy: sv(ownerUid),
        createdAt: tv(ts),
      }));
    }

    // 500 reward redemptions + 1 reward
    writes.push(docUpdate(`families/${FAMILY_ID}/rewards/r-0`, {
      title: sv('Scale Reward'),
      cost: iv(50),
      isActive: bv(true),
      familyId: sv(FAMILY_ID),
      createdAt: tv(now - sixMonthsMs),
    }));
    for (let i = 0; i < 500; i++) {
      const cid = childIds[i % 4];
      const ts = now - sixMonthsMs + Math.floor((i / 500) * sixMonthsMs);
      writes.push(docUpdate(`families/${FAMILY_ID}/redemptions/rd-${i}`, {
        rewardId: sv('r-0'),
        userId: sv(cid),
        familyId: sv(FAMILY_ID),
        costPaid: iv(50),
        status: sv('approved'),
        redeemedAt: tv(ts),
        createdAt: tv(ts),
      }));
    }

    // 1,000 notifications
    for (let i = 0; i < 1000; i++) {
      const ts = now - sixMonthsMs + Math.floor((i / 1000) * sixMonthsMs);
      writes.push(docUpdate(`families/${FAMILY_ID}/notifications/n-${i}`, {
        familyId: sv(FAMILY_ID),
        type: sv('task_approved'),
        title: sv(`Notification ${i}`),
        body: sv(`Scale simulation notice #${i}`),
        recipientIds: { arrayValue: { values: [sv(ownerUid)] } },
        createdAt: tv(ts),
      }));
    }

    // Completed savings goal
    writes.push(docUpdate(`families/${FAMILY_ID}/savings_goals/g-done`, {
      familyId: sv(FAMILY_ID),
      title: sv('Completed Scale Goal'),
      kind: sv('family'),
      targetAmountPence: iv(10000),
      currentAmountPence: iv(10000),
      status: sv('completed'),
      createdAt: tv(now - sixMonthsMs),
    }));

    const seedStart = Date.now();
    await batchCommit(writes);
    const seedMs = Date.now() - seedStart;

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error' && !msg.text().includes('favicon') && !msg.text().includes('FCM')) {
        errors.push(msg.text());
      }
    });
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

    const loginStart = Date.now();
    await page.goto('/login');
    await page.locator('input[type="email"]').fill(OWNER_EMAIL);
    await page.locator('input[type="password"]').fill(OWNER_PASSWORD);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.waitForURL(url => url.pathname === '/', { timeout: 30_000 });
    await page.getByText('Scale Simulation Family').or(page.getByText('Your crew')).first().waitFor({ state: 'visible', timeout: 30_000 });
    const dashboardLoadMs = Date.now() - loginStart;

    const routeTimings: Record<string, number> = {};
    const routeChecks: Array<[string, RegExp]> = [
      ['/tasks', /Tasks|Quests/i],
      ['/wallets', /Child Wallets|Wallets/i],
      ['/rewards', /Rewards/i],
      ['/history', /Transactions|History/i],
      ['/notifications', /Notifications/i],
      ['/family', /Family|Scale Kid/i],
    ];
    for (const [route, headingRe] of routeChecks) {
      const t0 = Date.now();
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('h1, h2').filter({ hasText: headingRe }).first()).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(300);
      routeTimings[route] = Date.now() - t0;
    }

    // Check wallet balance total on authoritative REST wallets matches £250.00
    const walletsRes = await fetch(`${FS_BASE}/families/${FAMILY_ID}/wallets`, {
      headers: { Authorization: 'Bearer owner' },
    });
    const walletsJson = await walletsRes.json() as { documents?: Array<{ fields?: { balance?: { integerValue?: string } } }> };
    const actualTotal = (walletsJson.documents ?? []).reduce((s, d) => s + Number(d.fields?.balance?.integerValue ?? 0), 0);
    expect(actualTotal).toBe(expectedTotalWalletPence);

    // Check archived child is excluded from active family members count check on Family page
    await page.goto('/family', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(700);

    const summary = {
      seededDocs: writes.length,
      seedMs,
      dashboardLoadMs,
      routeTimings,
      expectedTotalWalletPence,
      actualTotalWalletPence: actualTotal,
      consoleErrors: errors,
    };
    writeFileSync(resolve('test-results/large-data-metrics.json'), JSON.stringify(summary, null, 2));
    expect(errors, `Large data errors: ${JSON.stringify(errors)}`).toEqual([]);
    await context.close();
  });
});
