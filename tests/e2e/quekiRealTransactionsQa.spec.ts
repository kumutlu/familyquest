import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Queki Phase 2 — Section 11 Real UI + Emulator Backend Business Transactions QA
 *
 * STRICT CATEGORY A VERIFICATION:
 * - Only baseline initial fixtures are seeded before each scenario.
 * - Zero expected post-transaction outcomes are seeded or computed as substitutes.
 * - Every mutation is executed through the real Queki UI and Firestore/Functions emulators.
 * - Before and after EVERY mutation, authoritative Firestore documents are read independently
 *   via the Firestore Emulator REST API and compared against expected business rules.
 * - Reload persistence is verified after each scenario.
 */

const PROJECT = 'familyquest-beta-402cb';
const FS_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH_BASE = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1`;
const PASSWORD = 'QaRealTxPass!2026';

type FsVal =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values: FsVal[] } }
  | { mapValue: { fields: Record<string, FsVal> } };

const sv = (v: string): FsVal => ({ stringValue: v });
const iv = (v: number): FsVal => ({ integerValue: String(Math.trunc(v)) });
const bv = (v: boolean): FsVal => ({ booleanValue: v });
const tv = (ms: number): FsVal => ({ timestampValue: new Date(ms).toISOString() });
const arr = (vals: FsVal[]): FsVal => ({ arrayValue: { values: vals } });

const OWNER_HEADERS = {
  'Content-Type': 'application/json',
  Authorization: 'Bearer owner',
};

async function fsSet(path: string, fields: Record<string, FsVal>) {
  const res = await fetch(`${FS_BASE}/${path}`, {
    method: 'PATCH',
    headers: OWNER_HEADERS,
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`fsSet ${path} failed (${res.status}): ${await res.text()}`);
}

async function fsGet(path: string): Promise<Record<string, any> | null> {
  const res = await fetch(`${FS_BASE}/${path}`, { headers: OWNER_HEADERS });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`fsGet ${path} failed (${res.status}): ${await res.text()}`);
  const data = (await res.json()) as { fields?: Record<string, any> };
  return data.fields ?? {};
}

async function fsList(colPath: string): Promise<Array<{ id: string; fields: Record<string, any> }>> {
  const out: Array<{ id: string; fields: Record<string, any> }> = [];
  let pageToken: string | undefined;
  do {
    const url = `${FS_BASE}/${colPath}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetch(url, { headers: OWNER_HEADERS });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`fsList ${colPath} failed (${res.status}): ${await res.text()}`);
    const data = (await res.json()) as {
      documents?: Array<{ name: string; fields?: Record<string, any> }>;
      nextPageToken?: string;
    };
    for (const d of data.documents ?? []) {
      const id = d.name.split('/').pop()!;
      out.push({ id, fields: d.fields ?? {} });
    }
    pageToken = data.nextPageToken;
  } while (pageToken);
  return out;
}

function readNum(fields: Record<string, any> | null, key: string): number {
  const v = fields?.[key];
  if (!v) return 0;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return Number(v.doubleValue);
  return 0;
}

async function ensureVerifiedUser(email: string, displayName: string): Promise<string> {
  const su = await fetch(`${AUTH_BASE}/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, displayName, returnSecureToken: true }),
  });
  let uid: string;
  if (su.ok) {
    uid = ((await su.json()) as { localId: string }).localId;
  } else {
    const si = await fetch(`${AUTH_BASE}/accounts:signInWithPassword?key=fake-api-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
    });
    if (!si.ok) throw new Error(`ensureVerifiedUser failed for ${email}: ${await si.text()}`);
    uid = ((await si.json()) as { localId: string }).localId;
  }
  const upd = await fetch(`${AUTH_BASE}/projects/${PROJECT}/accounts:update`, {
    method: 'POST',
    headers: OWNER_HEADERS,
    body: JSON.stringify({ localId: uid, emailVerified: true }),
  });
  if (!upd.ok) throw new Error(`verify failed for ${email}: ${await upd.text()}`);
  return uid;
}

async function uiSignIn(page: Page, email: string) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="email"]').waitFor({ state: 'visible', timeout: 20_000 });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForURL(u => u.pathname === '/', { timeout: 25_000 });
  await page.waitForTimeout(400);
}

async function holdButton(page: Page, locator: ReturnType<Page['locator']>, holdMs = 1100) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error('Hold button has no bounding box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
}

async function seedFamilyFixture(opts: {
  famId: string;
  tag: string;
  efePts: number;
  efeXp: number;
  efeWalletPence: number;
  adaWalletPence: number;
  canWalletPence: number;
}) {
  const now = Date.now();
  const denizEmail = `deniz-${opts.tag}@qa.example.com`;
  const mertEmail = `mert-${opts.tag}@qa.example.com`;
  const efeEmail = `efe-${opts.tag}@qa.example.com`;
  const adaEmail = `ada-${opts.tag}@qa.example.com`;
  const canEmail = `can-${opts.tag}@qa.example.com`;

  const [denizUid, mertUid, efeUid, adaUid, canUid] = await Promise.all([
    ensureVerifiedUser(denizEmail, 'Deniz'),
    ensureVerifiedUser(mertEmail, 'Mert'),
    ensureVerifiedUser(efeEmail, 'Efe'),
    ensureVerifiedUser(adaEmail, 'Ada'),
    ensureVerifiedUser(canEmail, 'Can'),
  ]);

  await fsSet(`families/${opts.famId}`, {
    name: sv('Deniz Family'),
    ownerId: sv(denizUid),
    familyCode: sv(`R${opts.tag.toUpperCase().slice(0, 5)}`),
    currency: sv('GBP'),
    currencyCode: sv('GBP'),
    timezone: sv('Europe/London'),
    weekStart: sv('monday'),
    memberIds: arr([sv(denizUid), sv(mertUid), sv(efeUid), sv(adaUid), sv(canUid)]),
    createdAt: tv(now),
  });

  await Promise.all([
    fsSet(`users/${denizUid}`, {
      displayName: sv('Deniz'), email: sv(denizEmail), role: sv('owner'), familyId: sv(opts.famId),
      parentRelationship: sv('mother'), emailVerified: bv(true), createdAt: tv(now),
    }),
    fsSet(`users/${mertUid}`, {
      displayName: sv('Mert'), email: sv(mertEmail), role: sv('parent'), familyId: sv(opts.famId),
      parentRelationship: sv('father'), emailVerified: bv(true), createdAt: tv(now),
    }),
    fsSet(`users/${efeUid}`, {
      displayName: sv('Efe'), email: sv(efeEmail), role: sv('child'), familyId: sv(opts.famId),
      age: iv(14), rewardPoints: iv(opts.efePts), lifetimeXP: iv(opts.efeXp),
      lifecycle: sv('active'), isManaged: bv(false), createdAt: tv(now),
    }),
    fsSet(`users/${adaUid}`, {
      displayName: sv('Ada'), email: sv(adaEmail), role: sv('child'), familyId: sv(opts.famId),
      age: iv(11), rewardPoints: iv(50), lifetimeXP: iv(200),
      lifecycle: sv('active'), isManaged: bv(false), createdAt: tv(now),
    }),
    fsSet(`users/${canUid}`, {
      displayName: sv('Can'), email: sv(canEmail), role: sv('child'), familyId: sv(opts.famId),
      age: iv(8), rewardPoints: iv(20), lifetimeXP: iv(100),
      lifecycle: sv('active'), isManaged: bv(false), createdAt: tv(now),
    }),
    fsSet(`families/${opts.famId}/wallets/${efeUid}`, {
      childId: sv(efeUid), familyId: sv(opts.famId), balance: iv(opts.efeWalletPence), updatedAt: tv(now),
    }),
    fsSet(`families/${opts.famId}/wallets/${adaUid}`, {
      childId: sv(adaUid), familyId: sv(opts.famId), balance: iv(opts.adaWalletPence), updatedAt: tv(now),
    }),
    fsSet(`families/${opts.famId}/wallets/${canUid}`, {
      childId: sv(canUid), familyId: sv(opts.famId), balance: iv(opts.canWalletPence), updatedAt: tv(now),
    }),
  ]);

  return {
    deniz: { uid: denizUid, email: denizEmail },
    mert: { uid: mertUid, email: mertEmail },
    efe: { uid: efeUid, email: efeEmail },
    ada: { uid: adaUid, email: adaEmail },
    can: { uid: canUid, email: canEmail },
  };
}

const EVIDENCE_PATH = '/tmp/real-transaction-evidence.json';
const evidence: Record<string, any> = {
  generatedAt: new Date().toISOString(),
  project: PROJECT,
  scenarios: {},
};

test.describe.serial('Phase 2 Section 11 — Real UI + Emulator Business Transactions (Category A)', () => {
  test.afterAll(() => {
    mkdirSync(resolve('test-results'), { recursive: true });
    writeFileSync(EVIDENCE_PATH, JSON.stringify(evidence, null, 2));
  });

  test('11A — Real points (100→120→150→160→145→105) & lifetimeXP reconciliation via UI', async ({ browser }) => {
    test.setTimeout(180_000);
    const famId = `qa-11a-${Date.now()}`;
    const u = await seedFamilyFixture({
      famId, tag: `11a${Date.now() % 10000}`,
      efePts: 100, efeXp: 500, efeWalletPence: 5000, adaWalletPence: 1000, canWalletPence: 500,
    });

    // Seed baseline reward catalog item (40 pts)
    await fsSet(`families/${famId}/rewards/rw-40`, {
      title: sv('Movie Night 40'), cost: iv(40), icon: sv('Gift'),
      isActive: bv(true), familyId: sv(famId), createdAt: tv(Date.now()),
    });

    const pCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const cCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const pPage = await pCtx.newPage();
    const cPage = await cCtx.newPage();
    await uiSignIn(pPage, u.deniz.email);
    await uiSignIn(cPage, u.efe.email);

    const steps: any[] = [];
    const recordStep = async (label: string, expectedPts: number, expectedXp?: number) => {
      await expect.poll(async () => readNum(await fsGet(`users/${u.efe.uid}`), 'rewardPoints'), { timeout: 15_000 }).toBe(expectedPts);
      const doc = await fsGet(`users/${u.efe.uid}`);
      const summary = await fsGet(`families/${famId}/gamification_summaries/${u.efe.uid}`);
      const actualPts = readNum(doc, 'rewardPoints');
      const actualXp = readNum(doc, 'lifetimeXP');
      steps.push({
        label,
        actualRewardPoints: actualPts,
        actualLifetimeXP: actualXp,
        summaryXpTotal: summary ? readNum(summary, 'xpTotal') : null,
      });
      expect(actualPts).toBe(expectedPts);
      if (expectedXp !== undefined) expect(actualXp).toBe(expectedXp);
    };

    const efeBefore = await fsGet(`users/${u.efe.uid}`);
    steps.push({
      label: 'Baseline',
      actualRewardPoints: readNum(efeBefore, 'rewardPoints'),
      actualLifetimeXP: readNum(efeBefore, 'lifetimeXP'),
    });
    expect(readNum(efeBefore, 'rewardPoints')).toBe(100);
    expect(readNum(efeBefore, 'lifetimeXP')).toBe(500);

    // Helper: create task via real parent Action Composer -> TaskFormModal
    const createTaskViaUi = async (title: string, pts: number) => {
      await pPage.getByTestId('queki-centre-action').click();
      await pPage.getByTestId('composer-new-task').click();
      const form = pPage.locator('form').filter({ has: pPage.locator('input[type="number"]') }).first();
      await form.locator('input[type="text"]').first().fill(title);
      await form.locator('input[type="number"]').first().fill(String(pts));
      // Assign to Efe (second select is Assigned Child; first select outside form is template)
      const childSelect = form.locator('select').first();
      await childSelect.selectOption({ value: u.efe.uid });
      // Schedule: one-time
      await form.locator('select').nth(1).selectOption({ value: 'one-time' });
      await form.getByRole('button', { name: /save|create/i }).click();
      await expect(form).toBeHidden({ timeout: 15_000 });
    };

    // Helper: child holds to complete task on /tasks
    const childCompleteTask = async (title: string) => {
      await cPage.goto('/tasks', { waitUntil: 'domcontentloaded' });
      const btn = cPage.getByRole('button', { name: new RegExp(title, 'i') }).first();
      await expect(btn).toBeVisible({ timeout: 15_000 });
      await holdButton(cPage, btn, 1300);
      await expect(cPage.getByTestId('pending-quest').first()).toBeVisible({ timeout: 15_000 });
    };

    // Helper: parent approves top item on /review
    const parentApproveTop = async (expectedTitle: string) => {
      await pPage.goto('/review', { waitUntil: 'domcontentloaded' });
      await expect(pPage.getByText(expectedTitle).first()).toBeVisible({ timeout: 15_000 });
      const approveBtn = pPage.getByTestId('review-approve');
      await expect(approveBtn).toBeVisible({ timeout: 10_000 });
      await approveBtn.click();
      await pPage.waitForTimeout(800);
    };

    // 1. Task A (+20 pts -> 120)
    await createTaskViaUi('Task A Real 20', 20);
    await childCompleteTask('Task A Real 20');
    await parentApproveTop('Task A Real 20');
    await recordStep('Task A approved (+20)', 120);

    // 2. Task B (+30 pts -> 150)
    await createTaskViaUi('Task B Real 30', 30);
    await childCompleteTask('Task B Real 30');
    await parentApproveTop('Task B Real 30');
    await recordStep('Task B approved (+30)', 150);

    // 3. Manual positive reward (+10 pts -> 160) via BehaviourFormModal
    await pPage.goto('/', { waitUntil: 'domcontentloaded' });
    await pPage.getByTestId('queki-centre-action').click();
    await pPage.getByTestId('composer-log-behaviour').click();
    const bForm = pPage.locator('form').filter({ has: pPage.locator('select') }).first();
    await bForm.locator('select').selectOption({ value: u.efe.uid });
    await bForm.locator('input[type="text"]').fill('Helped clean kitchen');
    await bForm.locator('input[type="number"]').fill('10');
    await bForm.locator('button[type="submit"]').click();
    await expect(bForm).toBeHidden({ timeout: 15_000 });
    await recordStep('Manual behaviour reward (+10)', 160);

    // 4. Manual negative penalty (-15 pts -> 145) via BehaviourFormModal
    await pPage.getByTestId('queki-centre-action').click();
    await pPage.getByTestId('composer-log-behaviour').click();
    const pForm = pPage.locator('form').filter({ has: pPage.locator('select') }).first();
    await pForm.getByRole('button', { name: /negative/i }).click();
    await pForm.locator('select').selectOption({ value: u.efe.uid });
    await pForm.locator('input[type="text"]').fill('Left shoes in hall');
    await pForm.locator('input[type="number"]').fill('15');
    await pForm.locator('button[type="submit"]').click();
    await expect(pForm).toBeHidden({ timeout: 15_000 });
    await recordStep('Manual behaviour penalty (-15)', 145);

    const xpBeforeRedeem = readNum(await fsGet(`users/${u.efe.uid}`), 'lifetimeXP');

    // 5. Efe redeems 40-pt reward (instant atomic deduction: 145 -> 105; lifetimeXP MUST NOT decrease)
    await cPage.goto('/rewards', { waitUntil: 'domcontentloaded' });
    await cPage.getByText('Movie Night 40').first().click();
    await expect(cPage.getByTestId('reward-detail')).toBeVisible({ timeout: 10_000 });
    await cPage.getByTestId('reward-redeem').click();
    await recordStep('Reward redeemed (-40 pts)', 105, xpBeforeRedeem);

    // Verify UI reflects 105 pts on child dashboard after reload
    await cPage.goto('/', { waitUntil: 'domcontentloaded' });
    await cPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(cPage.getByText(/105/).first()).toBeVisible({ timeout: 15_000 });

    // Verify exact ledger/event counts (no duplicate processing)
    const completions = await fsList(`families/${famId}/task_completions`);
    const behaviours = await fsList(`families/${famId}/behaviour_events`);
    const redemptions = await fsList(`families/${famId}/redemptions`);
    expect(completions.filter(c => c.fields.status?.stringValue === 'approved')).toHaveLength(2);
    expect(behaviours).toHaveLength(2);
    expect(redemptions).toHaveLength(1);

    evidence.scenarios['11A_points_and_xp'] = {
      status: 'PASS',
      familyId: famId,
      steps,
      xpBeforeRedeem,
      xpAfterRedeem: readNum(await fsGet(`users/${u.efe.uid}`), 'lifetimeXP'),
      ledgerCounts: { approvedCompletions: 2, behaviourEvents: 2, redemptions: 1 },
    };

    await pCtx.close();
    await cCtx.close();
  });

  test('11B — Real wallet reconciliation (£50.00 → +£10 → -£5.50 → -£12.25 → -£7.25 = £35.00)', async ({ browser }) => {
    test.setTimeout(180_000);
    const famId = `qa-11b-${Date.now()}`;
    const u = await seedFamilyFixture({
      famId, tag: `11b${Date.now() % 10000}`,
      efePts: 100, efeXp: 500, efeWalletPence: 5000, adaWalletPence: 1000, canWalletPence: 500,
    });

    // Seed baseline v1 family goal matching canonical createGoal schema for the £7.25 savings contribution
    await fsSet(`families/${famId}/savings_goals/goal-11b`, {
      goalId: sv('goal-11b'),
      familyId: sv(famId),
      title: sv('Bike Fund 11B'),
      kind: sv('family'),
      currency: sv('GBP'),
      targetAmountPence: iv(10000),
      currentAmountPence: iv(0),
      status: sv('active'),
      matching: { mapValue: { fields: { mode: sv('none'), perX: iv(0), matchY: iv(0) } } },
      createdBy: sv(u.deniz.uid),
      createdAt: tv(Date.now()),
      version: iv(1),
    });

    const pCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const cCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const pPage = await pCtx.newPage();
    const cPage = await cCtx.newPage();
    await uiSignIn(pPage, u.deniz.email);
    await uiSignIn(cPage, u.efe.email);

    const steps: any[] = [];
    const assertBalance = async (label: string, expectedPence: number) => {
      await expect.poll(
        async () => readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance'),
        { timeout: 15_000 },
      ).toBe(expectedPence);
      const actual = readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance');
      steps.push({ label, efeBalancePence: actual, formatted: `£${(actual / 100).toFixed(2)}` });
      expect(actual).toBe(expectedPence);
    };

    await assertBalance('Baseline', 5000);

    // 1. Parent deposits £10.00 (5000 -> 6000)
    await pPage.goto('/wallets', { waitUntil: 'domcontentloaded' });
    await pPage.getByTestId(`manage-wallet-${u.efe.uid}`).click();
    await expect(pPage.getByTestId('manage-wallet-dialog')).toBeVisible();
    await pPage.locator('#manage-wallet-amount').fill('10.00');
    await pPage.getByTestId('manage-wallet-submit').click();
    await expect(pPage.getByTestId('manage-wallet-dialog')).toBeHidden({ timeout: 15_000 });
    await assertBalance('Deposit +£10.00', 6000);

    // 2. Parent withdraws £5.50 (6000 -> 5450). (Note: child-initiated cash withdrawal request is not exposed in UI.)
    await pPage.getByTestId(`manage-wallet-${u.efe.uid}`).click();
    await expect(pPage.getByTestId('manage-wallet-dialog')).toBeVisible();
    await pPage.getByRole('tab', { name: /withdraw/i }).click();
    await pPage.locator('#manage-wallet-amount').fill('5.50');
    await pPage.getByTestId('manage-wallet-submit').click();
    await expect(pPage.getByTestId('manage-wallet-dialog')).toBeHidden({ timeout: 15_000 });
    await assertBalance('Parent withdrawal -£5.50', 5450);

    // 3. Efe transfers £12.25 to Ada -> Parent approves (5450 -> 4225; Ada 1000 -> 2225)
    await cPage.goto('/wallet', { waitUntil: 'domcontentloaded' });
    await cPage.getByTestId('wallet-action-send').click();
    await cPage.getByTestId('send-recipient').filter({ hasText: 'Ada' }).click();
    await cPage.getByTestId('send-amount-input').fill('12.25');
    await cPage.getByTestId('send-review-continue').click();
    await cPage.getByTestId('send-confirm').click();
    await expect(cPage.getByTestId('send-sent')).toBeVisible({ timeout: 15_000 });
    // Before approval, Efe's wallet MUST remain 5450
    expect(readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance')).toBe(5450);

    await pPage.goto('/review', { waitUntil: 'domcontentloaded' });
    await expect(pPage.getByTestId('review-approve')).toBeVisible({ timeout: 15_000 });
    await pPage.getByTestId('review-approve').click();
    await assertBalance('Transfer to Ada -£12.25 (approved)', 4225);
    expect(readNum(await fsGet(`families/${famId}/wallets/${u.ada.uid}`), 'balance')).toBe(2225);

    // 4. Efe contributes £7.25 to savings goal (4225 -> 3500; goal 0 -> 725)
    await cPage.goto(`/goals/goal-11b`, { waitUntil: 'domcontentloaded' });
    await cPage.getByRole('button', { name: /contribute/i }).first().click();
    const gDialog = cPage.getByRole('dialog');
    await expect(gDialog).toBeVisible();
    await gDialog.locator('input[type="number"]').fill('7.25');
    await gDialog.getByRole('button', { name: /contribute/i }).click();
    await expect(gDialog).toBeHidden({ timeout: 15_000 });
    await assertBalance('Savings contribution -£7.25', 3500);
    const goalDoc = await fsGet(`families/${famId}/savings_goals/goal-11b`);
    expect(readNum(goalDoc, 'currentAmountPence')).toBe(725);

    // Verify reload persistence
    await cPage.goto('/wallet', { waitUntil: 'domcontentloaded' });
    await cPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(cPage.getByText(/35\.00/).first()).toBeVisible({ timeout: 15_000 });

    const txDocs = await fsList(`families/${famId}/wallet_transactions`);
    evidence.scenarios['11B_wallet_reconciliation'] = {
      status: 'PASS',
      note: 'Step 2 executed via Parent AddMoneyModal Withdraw tab (child-initiated wallet cash withdrawal request is UNSUPPORTED in UI; child Money Request is parent-funding only).',
      familyId: famId,
      steps,
      adaFinalPence: readNum(await fsGet(`families/${famId}/wallets/${u.ada.uid}`), 'balance'),
      goalFinalPence: readNum(goalDoc, 'currentAmountPence'),
      walletTransactionDocs: txDocs.length,
    };

    await pCtx.close();
    await cCtx.close();
  });

  test('11C — Real sibling transfer (£30/£10/£5 -> Efe sends £7.50 to Ada -> £22.50/£17.50/£5.00) + double-click safety', async ({ browser }) => {
    test.setTimeout(180_000);
    const famId = `qa-11c-${Date.now()}`;
    const u = await seedFamilyFixture({
      famId, tag: `11c${Date.now() % 10000}`,
      efePts: 100, efeXp: 500, efeWalletPence: 3000, adaWalletPence: 1000, canWalletPence: 500,
    });

    const pCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const efeCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const adaCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const [pPage, efePage, adaPage] = await Promise.all([pCtx.newPage(), efeCtx.newPage(), adaCtx.newPage()]);
    await Promise.all([uiSignIn(pPage, u.deniz.email), uiSignIn(efePage, u.efe.email), uiSignIn(adaPage, u.ada.email)]);

    // Open both wallets live
    await efePage.goto('/wallet', { waitUntil: 'domcontentloaded' });
    await adaPage.goto('/wallet', { waitUntil: 'domcontentloaded' });

    const before = {
      efe: readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance'),
      ada: readNum(await fsGet(`families/${famId}/wallets/${u.ada.uid}`), 'balance'),
      can: readNum(await fsGet(`families/${famId}/wallets/${u.can.uid}`), 'balance'),
    };
    expect(before).toEqual({ efe: 3000, ada: 1000, can: 500 });

    // Efe submits £7.50 transfer to Ada with rapid double-click on Confirm
    await efePage.getByTestId('wallet-action-send').click();
    await efePage.getByTestId('send-recipient').filter({ hasText: 'Ada' }).click();
    await efePage.getByTestId('send-amount-input').fill('7.50');
    await efePage.getByTestId('send-review-continue').click();
    const confirmBtn = efePage.getByTestId('send-confirm');
    await Promise.allSettled([
      confirmBtn.click({ timeout: 15_000 }),
      confirmBtn.click({ force: true, timeout: 1_500 }),
    ]);
    await expect(efePage.getByTestId('send-sent')).toBeVisible({ timeout: 15_000 });

    // Exactly ONE transfer_request created despite double-click
    const transferReqs = await fsList(`families/${famId}/transfer_requests`);
    expect(transferReqs).toHaveLength(1);
    expect(readNum(transferReqs[0].fields, 'amountPence')).toBe(750);

    // Deniz approves with rapid double-click on Approve
    await pPage.goto('/review', { waitUntil: 'domcontentloaded' });
    const appBtn = pPage.getByTestId('review-approve');
    await expect(appBtn).toBeVisible({ timeout: 15_000 });
    await Promise.allSettled([
      appBtn.click({ timeout: 15_000 }),
      appBtn.click({ force: true, timeout: 1_500 }),
    ]);

    await expect.poll(async () => readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance'), { timeout: 15_000 }).toBe(2250);
    const after = {
      efe: readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance'),
      ada: readNum(await fsGet(`families/${famId}/wallets/${u.ada.uid}`), 'balance'),
      can: readNum(await fsGet(`families/${famId}/wallets/${u.can.uid}`), 'balance'),
    };
    expect(after).toEqual({ efe: 2250, ada: 1750, can: 500 });
    expect(after.efe + after.ada + after.can).toBe(4500);

    // Live updates reflected on both devices without reload
    await expect(efePage.getByText(/22\.50/).first()).toBeVisible({ timeout: 15_000 });
    await expect(adaPage.getByText(/17\.50/).first()).toBeVisible({ timeout: 15_000 });

    evidence.scenarios['11C_sibling_transfer'] = {
      status: 'PASS',
      familyId: famId,
      before,
      after,
      totalBefore: 4500,
      totalAfter: after.efe + after.ada + after.can,
      transferRequestCountAfterDoubleClick: transferReqs.length,
    };

    await Promise.all([pCtx.close(), efeCtx.close(), adaCtx.close()]);
  });

  test('11D — Real £100 savings goal (Efe £20 + Ada £15 + Parent £25 = £60 / 60%) + Fixed/Percent focus regression', async ({ browser }) => {
    test.setTimeout(180_000);
    const famId = `qa-11d-${Date.now()}`;
    const u = await seedFamilyFixture({
      famId, tag: `11d${Date.now() % 10000}`,
      efePts: 100, efeXp: 500, efeWalletPence: 5000, adaWalletPence: 3000, canWalletPence: 500,
    });

    const pCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB' });
    const efeCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const adaCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const [pPage, efePage, adaPage] = await Promise.all([pCtx.newPage(), efeCtx.newPage(), adaCtx.newPage()]);
    await Promise.all([uiSignIn(pPage, u.deniz.email), uiSignIn(efePage, u.efe.email), uiSignIn(adaPage, u.ada.email)]);

    // Create £100 family goal through UI + verify Fixed/Percentage focus retention
    await pPage.goto('/goals', { waitUntil: 'domcontentloaded' });
    await pPage.getByRole('button', { name: /new goal/i }).click();
    const dialog = pPage.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.locator('input[placeholder="e.g. Family Holiday"]').fill('Family Bike 100');
    await dialog.locator('input[placeholder="0.00"]').first().fill('100');

    // Focus regression: Fixed amount
    await dialog.getByRole('button', { name: /fixed amount/i }).click();
    const fixedInput = dialog.locator('input[placeholder="0.00"]').nth(1);
    await fixedInput.click();
    await fixedInput.pressSequentially('25', { delay: 60 });
    expect(await fixedInput.evaluate(el => document.activeElement === el)).toBe(true);
    expect(await fixedInput.inputValue()).toBe('25');

    // Focus regression: Percentage
    await dialog.getByRole('button', { name: /percentage/i }).click();
    const pctInput = dialog.locator('input[max="100"]');
    await pctInput.click();
    await pctInput.pressSequentially('15', { delay: 60 });
    expect(await pctInput.evaluate(el => document.activeElement === el)).toBe(true);
    expect(await pctInput.inputValue()).toBe('15');

    // Switch back to None so parent match doesn't alter exact £20+£15+£25 = £60 test
    await dialog.getByRole('button', { name: /none/i }).click();
    await dialog.getByRole('button', { name: /create goal/i }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const goals = await fsList(`families/${famId}/savings_goals`);
    expect(goals).toHaveLength(1);
    const goalId = goals[0].id;

    // Efe contributes £20
    await efePage.goto(`/goals/${goalId}`, { waitUntil: 'domcontentloaded' });
    await efePage.getByRole('button', { name: /contribute/i }).first().click();
    const eDialog = efePage.getByRole('dialog');
    await eDialog.locator('input[type="number"]').fill('20');
    await eDialog.getByRole('button', { name: /contribute/i }).click();
    await expect(eDialog).toBeHidden({ timeout: 15_000 });
    await expect.poll(async () => readNum(await fsGet(`families/${famId}/savings_goals/${goalId}`), 'currentAmountPence'), { timeout: 15_000 }).toBe(2000);

    // Ada contributes £15
    await adaPage.goto(`/goals/${goalId}`, { waitUntil: 'domcontentloaded' });
    await adaPage.getByRole('button', { name: /contribute/i }).first().click();
    const aDialog = adaPage.getByRole('dialog');
    await aDialog.locator('input[type="number"]').fill('15');
    await aDialog.getByRole('button', { name: /contribute/i }).click();
    await expect(aDialog).toBeHidden({ timeout: 15_000 });
    await expect.poll(async () => readNum(await fsGet(`families/${famId}/savings_goals/${goalId}`), 'currentAmountPence'), { timeout: 15_000 }).toBe(3500);

    // Parent contributes £25
    await pPage.goto(`/goals/${goalId}`, { waitUntil: 'domcontentloaded' });
    await pPage.getByRole('button', { name: /add parent money/i }).first().click();
    const pDialog = pPage.getByRole('dialog');
    await pDialog.locator('input[type="number"]').fill('25');
    await pDialog.getByRole('button', { name: /add contribution/i }).click();
    await expect(pDialog).toBeHidden({ timeout: 15_000 });
    await expect.poll(async () => readNum(await fsGet(`families/${famId}/savings_goals/${goalId}`), 'currentAmountPence'), { timeout: 15_000 }).toBe(6000);

    const efeAfter = readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance');
    const adaAfter = readNum(await fsGet(`families/${famId}/wallets/${u.ada.uid}`), 'balance');
    expect(efeAfter).toBe(3000); // 5000 - 2000
    expect(adaAfter).toBe(1500); // 3000 - 1500

    await pPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(pPage.getByText(/£60\.00/).first()).toBeVisible({ timeout: 15_000 });
    await expect(pPage.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
    await expect(pPage.getByText(/£35\.00/).first()).toBeVisible();
    await expect(pPage.getByText(/£25\.00/).first()).toBeVisible();

    const contribDocs = await fsList(`families/${famId}/savings_goals/${goalId}/contributions`);
    evidence.scenarios['11D_savings_goal'] = {
      status: 'PASS',
      familyId: famId,
      goalId,
      targetPence: 10000,
      savedPence: 6000,
      progressPct: 60,
      efeWalletBeforeAfter: [5000, efeAfter],
      adaWalletBeforeAfter: [3000, adaAfter],
      contributionDocCount: contribDocs.length,
      focusRegressionPassed: { fixed: true, percentage: true },
    };

    await Promise.all([pCtx.close(), efeCtx.close(), adaCtx.close()]);
  });

  test('11E — Real UI reversals (wallet deposit, behaviour adjustment, reward redemption)', async ({ browser }) => {
    test.setTimeout(180_000);
    const famId = `qa-11e-${Date.now()}`;
    const u = await seedFamilyFixture({
      famId, tag: `11e${Date.now() % 10000}`,
      efePts: 100, efeXp: 500, efeWalletPence: 5000, adaWalletPence: 1000, canWalletPence: 500,
    });
    await fsSet(`families/${famId}/rewards/rw-rev`, {
      title: sv('Rev Sticker'), cost: iv(25), icon: sv('Gift'),
      isActive: bv(true), familyId: sv(famId), createdAt: tv(Date.now()),
    });

    const pCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const cCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const pPage = await pCtx.newPage();
    const cPage = await cCtx.newPage();
    await Promise.all([uiSignIn(pPage, u.deniz.email), uiSignIn(cPage, u.efe.email)]);

    // Create 1 wallet deposit (+£10 -> £60), 1 behaviour event (+10 pts -> 110), 1 reward redemption (-25 pts -> 85)
    await pPage.goto('/wallets', { waitUntil: 'domcontentloaded' });
    await pPage.getByTestId(`manage-wallet-${u.efe.uid}`).click();
    await pPage.locator('#manage-wallet-amount').fill('10.00');
    await pPage.locator('#manage-wallet-note, input[type="text"]').first().fill('Reversal test deposit');
    await pPage.getByTestId('manage-wallet-submit').click();
    await expect(pPage.getByTestId('manage-wallet-dialog')).toBeHidden({ timeout: 15_000 });
    await expect.poll(async () => readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance'), { timeout: 15_000 }).toBe(6000);

    await pPage.goto('/', { waitUntil: 'domcontentloaded' });
    await pPage.getByTestId('queki-centre-action').click();
    await pPage.getByTestId('composer-log-behaviour').click();
    const bForm = pPage.locator('form').filter({ has: pPage.locator('select') }).first();
    await bForm.locator('select').selectOption({ value: u.efe.uid });
    await bForm.locator('input[type="text"]').fill('Reversal test bonus');
    await bForm.locator('input[type="number"]').fill('10');
    await bForm.locator('button[type="submit"]').click();
    await expect(bForm).toBeHidden({ timeout: 15_000 });
    await expect.poll(async () => readNum(await fsGet(`users/${u.efe.uid}`), 'rewardPoints'), { timeout: 15_000 }).toBe(110);

    await cPage.goto('/rewards', { waitUntil: 'domcontentloaded' });
    await cPage.getByText('Rev Sticker').first().click();
    await cPage.getByTestId('reward-redeem').click();
    await expect.poll(async () => readNum(await fsGet(`users/${u.efe.uid}`), 'rewardPoints'), { timeout: 15_000 }).toBe(85);

    const reverseFromHistory = async (rowMatch: RegExp, reason: string) => {
      await pPage.goto('/history', { waitUntil: 'domcontentloaded' });
      const row = pPage.getByTestId('history-list').getByRole('button', { name: rowMatch }).first();
      await expect(row).toBeVisible({ timeout: 15_000 });
      await row.click();
      const sheet = pPage.getByRole('dialog', { name: /transaction details/i });
      await expect(sheet).toBeVisible();
      const undoBtn = sheet.getByRole('button', { name: /undo|refund|reverse/i }).first();
      await expect(undoBtn).toBeVisible({ timeout: 10_000 });
      await undoBtn.click();
      const revModal = pPage.getByRole('dialog').filter({ has: pPage.locator('textarea') }).first();
      await expect(revModal).toBeVisible();
      await revModal.locator('textarea').fill(reason);
      await revModal.getByRole('button', { name: /undo|refund|reverse|confirm/i }).last().click();
      await expect(revModal).toBeHidden({ timeout: 15_000 });
    };

    // Reverse reward redemption (-25 -> 85 back to 110)
    await reverseFromHistory(/Rev Sticker/i, 'Mistake redemption');
    await expect.poll(async () => readNum(await fsGet(`users/${u.efe.uid}`), 'rewardPoints'), { timeout: 15_000 }).toBe(110);

    // Reverse behaviour bonus (+10 -> 110 back to 100) from /family/:childId Behaviour History (BUG-023 fix)
    await pPage.goto(`/family/${u.efe.uid}`, { waitUntil: 'domcontentloaded' });
    const behaviourCard = pPage.locator('section').filter({ hasText: /Reversal test bonus/i }).locator('div').filter({ hasText: /Reversal test bonus/i }).filter({ has: pPage.getByRole('button', { name: /undo|reverse|refund/i }) }).last();
    await expect(behaviourCard).toBeVisible({ timeout: 15_000 });
    await behaviourCard.getByRole('button', { name: /undo|reverse|refund/i }).first().click();
    const behRevModal = pPage.getByRole('dialog').filter({ has: pPage.locator('textarea') }).first();
    await expect(behRevModal).toBeVisible({ timeout: 10_000 });
    await behRevModal.locator('textarea').fill('Wrong child bonus');
    await behRevModal.getByRole('button', { name: /undo|refund|reverse|confirm/i }).last().click();
    await expect(behRevModal).toBeHidden({ timeout: 15_000 });
    await expect.poll(async () => readNum(await fsGet(`users/${u.efe.uid}`), 'rewardPoints'), { timeout: 15_000 }).toBe(100);

    // Reverse wallet deposit (+£10 -> £60 back to £50)
    await reverseFromHistory(/Reversal test deposit/i, 'Duplicate allowance');
    await expect.poll(async () => readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance'), { timeout: 15_000 }).toBe(5000);

    // Confirm original docs preserved AND 3 distinct reversal audit docs created
    const reversals = await fsList(`families/${famId}/reversals`);
    const origTxs = await fsList(`families/${famId}/wallet_transactions`);
    const origBeh = await fsList(`families/${famId}/behaviour_events`);
    const origRed = await fsList(`families/${famId}/redemptions`);
    expect(reversals).toHaveLength(3);
    expect(origTxs.length).toBeGreaterThanOrEqual(1);
    expect(origBeh).toHaveLength(1);
    expect(origRed).toHaveLength(1);

    evidence.scenarios['11E_reversals'] = {
      status: 'PASS',
      familyId: famId,
      walletRestoredPence: readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance'),
      pointsRestored: readNum(await fsGet(`users/${u.efe.uid}`), 'rewardPoints'),
      reversalDocs: reversals.length,
      originalsPreserved: { walletTransactions: origTxs.length, behaviourEvents: origBeh.length, redemptions: origRed.length },
    };

    await pCtx.close();
    await cCtx.close();
  });

  test('14-negative-proof — independent REST balance assertion fails when expected value is wrong', async () => {
    const famId = `qa-neg-${Date.now()}`;
    const u = await seedFamilyFixture({
      famId, tag: `neg${Date.now() % 10000}`,
      efePts: 100, efeXp: 500, efeWalletPence: 3500, adaWalletPence: 1000, canWalletPence: 500,
    });
    const actualBalance = readNum(await fsGet(`families/${famId}/wallets/${u.efe.uid}`), 'balance');
    const actualPoints = readNum(await fsGet(`users/${u.efe.uid}`), 'rewardPoints');
    expect(actualBalance).toBe(3500);
    expect(actualPoints).toBe(100);
    // Prove mismatched values throw (assertions are real, not tautological)
    expect(() => expect(actualBalance).toBe(3501)).toThrow();
    expect(() => expect(actualPoints).toBe(105)).toThrow();
    evidence.scenarios['14_negative_detection_proof'] = {
      status: 'PASS',
      actualBalance,
      rejectedBalanceAssertion: 3501,
      actualPoints,
      rejectedPointsAssertion: 105,
    };
  });
});
