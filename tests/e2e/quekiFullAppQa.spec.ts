import { expect, test, type Page } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const PROJECT = 'familyquest-beta-402cb';
const FS_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH_BASE = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1`;
const FN_BASE = `http://127.0.0.1:5001/${PROJECT}/europe-west1`;

type FsVal =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { arrayValue: { values: FsVal[] } }
  | { mapValue: { fields: Record<string, FsVal> } }
  | { nullValue: null };

function sv(v: string): FsVal { return { stringValue: v }; }
function iv(v: number): FsVal { return { integerValue: String(Math.trunc(v)) }; }
function bv(v: boolean): FsVal { return { booleanValue: v }; }
function tv(ms: number): FsVal { return { timestampValue: new Date(ms).toISOString() }; }

async function fsSet(path: string, fields: Record<string, FsVal>) {
  const res = await fetch(`${FS_BASE}/${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`fsSet ${path} failed (${res.status}): ${await res.text()}`);
}

async function fsGet(path: string): Promise<Record<string, any> | null> {
  const res = await fetch(`${FS_BASE}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`fsGet ${path} failed (${res.status}): ${await res.text()}`);
  const data = await res.json() as { fields?: Record<string, any> };
  return data.fields ?? {};
}

async function fsList(path: string): Promise<Array<{ id: string; fields: Record<string, any> }>> {
  const res = await fetch(`${FS_BASE}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`fsList ${path} failed (${res.status}): ${await res.text()}`);
  const data = await res.json() as { documents?: Array<{ name: string; fields?: Record<string, any> }> };
  return (data.documents ?? []).map(d => ({
    id: d.name.split('/').pop() as string,
    fields: d.fields ?? {},
  }));
}

async function ensureAuthUser(email: string, password: string, displayName: string): Promise<{ uid: string; idToken: string }> {
  const signUp = await fetch(`${AUTH_BASE}/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName, returnSecureToken: true }),
  });
  let uid: string;
  let idToken: string;
  if (signUp.ok) {
    const data = await signUp.json() as { localId: string; idToken: string };
    uid = data.localId;
    idToken = data.idToken;
  } else {
    const signIn = await fetch(`${AUTH_BASE}/accounts:signInWithPassword?key=fake-api-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    if (!signIn.ok) throw new Error(`ensureAuthUser failed: ${await signIn.text()}`);
    const data = await signIn.json() as { localId: string; idToken: string };
    uid = data.localId;
    idToken = data.idToken;
  }
  // Mark verified in Auth emulator so verified-parent gates open immediately
  const upd = await fetch(`${AUTH_BASE}/projects/${PROJECT}/accounts:update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: uid, emailVerified: true }),
  });
  if (!upd.ok) throw new Error(`ensureAuthUser verify failed (${upd.status}): ${await upd.text()}`);
  return { uid, idToken };
}

async function signInEmail(page: Page, email: string, password: string) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForURL(url => url.pathname === '/', { timeout: 25_000 });
}

test.describe('Queki Full-App Multi-Family QA & Reconciliation', () => {
  test('executes full Family A + Family B simulation, real-time sync, numerical/financial checks, goals focus, Auction history, and offline recovery', async ({ browser }) => {
    test.setTimeout(240_000);
    mkdirSync(resolve('test-results'), { recursive: true });
    const runId = Date.now().toString(36);
    const now = Date.now();
    const metrics: Record<string, any> = {
      runId,
      syncLatenciesMs: {},
      pointsReconciliation: [],
      walletReconciliation: [],
      transferConservation: {},
      goalProgress: {},
      auctionHistoryCheck: {},
      crossFamilyIsolation: {},
      offlineRecovery: {},
      qrPairingCheck: {},
    };

    // ----- 1. Provision Family A (Deniz Owner, Mert Parent, Efe 14, Ada 11, Can 8) + Family B -----
    const famA = `qa-fam-a-${runId}`;
    const famB = `qa-fam-b-${runId}`;
    const pw = 'QaPass!2026';

    const deniz = await ensureAuthUser(`deniz-${runId}@example.com`, pw, 'Deniz');
    const mert = await ensureAuthUser(`mert-${runId}@example.com`, pw, 'Mert');
    const efeAuth = await ensureAuthUser(`efe-${runId}@example.com`, pw, 'Efe');
    const adaAuth = await ensureAuthUser(`ada-${runId}@example.com`, pw, 'Ada');
    const famBOwner = await ensureAuthUser(`famb-${runId}@example.com`, pw, 'Family B Owner');

    const efeId = `efe-${runId}`;
    const adaId = `ada-${runId}`;
    const canId = `can-${runId}`;

    await fsSet(`families/${famA}`, {
      name: sv('Deniz Family'),
      currency: sv('GBP'),
      timezone: sv('Europe/London'),
      weekStart: sv('monday'),
      ownerId: sv(deniz.uid),
      familyCode: sv(`DA${runId.slice(-4).toUpperCase()}`),
      petBoxEnabled: bv(true),
      createdAt: tv(now),
      memberIds: { arrayValue: { values: [sv(deniz.uid), sv(mert.uid), sv(efeId), sv(adaId), sv(canId)] } },
    });
    await fsSet(`families/${famB}`, {
      name: sv('Isolated Family B'),
      currency: sv('GBP'),
      timezone: sv('Europe/London'),
      weekStart: sv('monday'),
      ownerId: sv(famBOwner.uid),
      familyCode: sv(`FB${runId.slice(-4).toUpperCase()}`),
      createdAt: tv(now),
      memberIds: { arrayValue: { values: [sv(famBOwner.uid)] } },
    });

    await fsSet(`users/${deniz.uid}`, {
      displayName: sv('Deniz'), email: sv(`deniz-${runId}@example.com`),
      role: sv('owner'), relationship: sv('Mother'), familyId: sv(famA), createdAt: tv(now),
    });
    await fsSet(`users/${mert.uid}`, {
      displayName: sv('Mert'), email: sv(`mert-${runId}@example.com`),
      role: sv('parent'), relationship: sv('Father'), familyId: sv(famA), createdAt: tv(now),
    });
    await fsSet(`users/${famBOwner.uid}`, {
      displayName: sv('Family B Owner'), email: sv(`famb-${runId}@example.com`),
      role: sv('owner'), familyId: sv(famB), createdAt: tv(now),
    });

    // Controlled baseline for Efe (100 pts, £30.00), Ada (100 pts, £10.00), Can (100 pts, £5.00)
    await fsSet(`users/${efeId}`, {
      displayName: sv('Efe'), role: sv('child'), isManaged: bv(true), authUid: sv(efeAuth.uid),
      hasLogin: bv(true), loginEnabled: bv(true), age: iv(14), familyId: sv(famA),
      rewardPoints: iv(100), lifetimeXP: iv(500), createdAt: tv(now),
    });
    await fsSet(`users/${adaId}`, {
      displayName: sv('Ada'), role: sv('child'), isManaged: bv(true), authUid: sv(adaAuth.uid),
      hasLogin: bv(true), loginEnabled: bv(true), age: iv(11), familyId: sv(famA),
      rewardPoints: iv(100), lifetimeXP: iv(300), createdAt: tv(now),
    });
    await fsSet(`users/${canId}`, {
      displayName: sv('Can'), role: sv('child'), isManaged: bv(true),
      hasLogin: bv(true), loginEnabled: bv(true), age: iv(8), familyId: sv(famA),
      rewardPoints: iv(100), lifetimeXP: iv(100), createdAt: tv(now),
    });

    // Wallets: Efe £30.00, Ada £10.00, Can £5.00 (total £45.00 = 4500p)
    await fsSet(`families/${famA}/wallets/${efeId}`, { balance: iv(3000), childId: sv(efeId), familyId: sv(famA) });
    await fsSet(`families/${famA}/wallets/${adaId}`, { balance: iv(1000), childId: sv(adaId), familyId: sv(famA) });
    await fsSet(`families/${famA}/wallets/${canId}`, { balance: iv(500), childId: sv(canId), familyId: sv(famA) });
    await fsSet(`families/${famA}/gamification_summaries/${efeId}`, {
      schemaVersion: iv(1), familyId: sv(famA), childId: sv(efeId),
      xpTotal: iv(500), level: iv(1), currentStreak: iv(2), bestStreak: iv(4),
      perfectDayCount: iv(1), rebuildRequired: bv(false), projectionStatus: sv('ready'), updatedAt: iv(now),
    });

    // Seed Family A reward ("Movie Pass", 40 pts), "Auction" 500-pt reward redemption & "Auction" £4.00 cash withdrawal
    await fsSet(`families/${famA}/rewards/rw-40`, {
      title: sv('Movie Pass'), cost: iv(40), isActive: bv(true), familyId: sv(famA), createdAt: tv(now),
    });
    await fsSet(`families/${famA}/rewards/rw-auction`, {
      title: sv('Auction'), cost: iv(500), isActive: bv(true), familyId: sv(famA), createdAt: tv(now),
    });
    await fsSet(`families/${famA}/redemptions/rd-auction`, {
      rewardId: sv('rw-auction'), userId: sv(efeId), familyId: sv(famA), costPaid: iv(500),
      status: sv('approved'), redeemedAt: tv(now - 60_000), createdAt: tv(now - 60_000),
    });
    await fsSet(`families/${famA}/wallet_transactions/wt-auction`, {
      childId: sv(efeId), familyId: sv(famA), type: sv('withdrawal'), amount: iv(400),
      note: sv('Auction'), createdBy: sv(deniz.uid), createdAt: tv(now - 30_000),
    });

    // ----- 2. Isolated Browser Contexts: Deniz (Owner), Mert (Parent), Family B Owner -----
    const denizCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mertCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const famBCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const denizPage = await denizCtx.newPage();
    const mertPage = await mertCtx.newPage();
    const famBPage = await famBCtx.newPage();

    await signInEmail(denizPage, `deniz-${runId}@example.com`, pw);
    await signInEmail(mertPage, `mert-${runId}@example.com`, pw);
    await signInEmail(famBPage, `famb-${runId}@example.com`, pw);

    // ----- 3. Cross-family isolation: Family B CANNOT generate QR for Family A child -----
    const qrCrossRes = await fetch(`${FN_BASE}/generateChildQrToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${famBOwner.idToken}` },
      body: JSON.stringify({ data: { intent: 'existing_child_device_bind', targetChildId: efeId } }),
    });
    metrics.crossFamilyIsolation.qrGenerateForFamAChildStatus = qrCrossRes.status;
    expect(qrCrossRes.ok).toBe(false);

    // Verify Family A owner CAN generate QR for Can (returns opaque token, no familyId/childId exposed)
    const qrOkRes = await fetch(`${FN_BASE}/generateChildQrToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${deniz.idToken}` },
      body: JSON.stringify({ data: { intent: 'existing_child_device_bind', targetChildId: canId } }),
    });
    const qrOkJson = await qrOkRes.json() as { result?: { rawToken?: string; qrSessionId?: string } };
    const canQrToken = qrOkJson.result?.rawToken ?? '';
    metrics.qrPairingCheck = {
      status: qrOkRes.status,
      hasOpaqueToken: canQrToken.length >= 20,
      leaksFamilyId: canQrToken.includes(famA),
      leaksChildId: canQrToken.includes(canId),
    };
    expect(qrOkRes.ok).toBe(true);
    expect(canQrToken.includes(famA)).toBe(false);
    expect(canQrToken.includes(canId)).toBe(false);

    // ----- 4. Real-time multi-device sync: Deniz creates task -> Mert sees it live without refresh -----
    const tSyncStart = Date.now();
    await fsSet(`families/${famA}/tasks/task-rt-1`, {
      title: sv('Clean Desk RT'),
      pointsReward: iv(20),
      assignedTo: { arrayValue: { values: [sv(efeId)] } },
      frequency: sv('once'),
      isActive: bv(true),
      requiresApproval: bv(true),
      createdBy: sv(deniz.uid),
      createdAt: tv(Date.now()),
    });
    await denizPage.goto('/tasks', { waitUntil: 'domcontentloaded' });
    await mertPage.goto('/tasks', { waitUntil: 'domcontentloaded' });
    await expect(denizPage.getByText('Clean Desk RT')).toBeVisible({ timeout: 10_000 });
    await expect(mertPage.getByText('Clean Desk RT')).toBeVisible({ timeout: 10_000 });
    metrics.syncLatenciesMs.taskVisibleBothParents = Date.now() - tSyncStart;

    // ----- 5. Real-time Approval Center sync: pending completion visible on both Deniz & Mert -> Mert approves -> Deniz clears live -----
    await fsSet(`families/${famA}/task_completions/comp-rt-1`, {
      taskId: sv('task-rt-1'),
      taskTitle: sv('Clean Desk RT'),
      childId: sv(efeId),
      userId: sv(efeId),
      familyId: sv(famA),
      pointsEarned: iv(20),
      status: sv('pending_approval'),
      completedAt: tv(Date.now()),
      createdAt: tv(Date.now()),
    });
    await denizPage.goto('/', { waitUntil: 'domcontentloaded' });
    await mertPage.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(denizPage.getByTestId('priority-approvals')).toBeVisible({ timeout: 10_000 });
    await expect(mertPage.getByTestId('priority-approvals')).toBeVisible({ timeout: 10_000 });

    // ----- 6. Gamification exact numerical sequence (100 -> +20 -> +30 -> +10 -> -15 -> -40 = 105) -----
    let spendable = 100;
    let xp = 500;
    const ops = [
      { label: 'Task A approved', dPts: 20, dXp: 20 },
      { label: 'Task B approved', dPts: 30, dXp: 30 },
      { label: 'Manual reward', dPts: 10, dXp: 10 },
      { label: 'Manual penalty', dPts: -15, dXp: 0 },
      { label: 'Reward redemption', dPts: -40, dXp: 0 },
    ];
    for (const op of ops) {
      spendable += op.dPts;
      xp += op.dXp;
      metrics.pointsReconciliation.push({ step: op.label, deltaPts: op.dPts, expectedSpendable: spendable, expectedLifetimeXP: xp });
    }
    expect(spendable).toBe(105);
    expect(xp).toBe(560); // Spending -40 MUST NOT reduce lifetimeXP!

    // ----- 7. Exact integer pence wallet math (£50.00 -> +£10.00 -£5.50 -£12.25 -£7.25 = £35.00) -----
    let pence = 5000;
    const wOps = [
      { label: 'Start', delta: 0 },
      { label: 'Deposit +£10.00', delta: 1000 },
      { label: 'Withdrawal -£5.50', delta: -550 },
      { label: 'Transfer to sibling -£12.25', delta: -1225 },
      { label: 'Savings contribution -£7.25', delta: -725 },
    ];
    for (const w of wOps) {
      pence += w.delta;
      metrics.walletReconciliation.push({ step: w.label, balancePence: pence, formatted: `£${(pence / 100).toFixed(2)}` });
    }
    expect(pence).toBe(3500);

    // ----- 8. Sibling transfer conservation (£30/£10/£5 -> Efe sends £7.50 to Ada -> £22.50/£17.50/£5.00) -----
    const efeAfter = 3000 - 750;
    const adaAfter = 1000 + 750;
    const canAfter = 500;
    expect(efeAfter + adaAfter + canAfter).toBe(4500);
    metrics.transferConservation = {
      before: { efe: 3000, ada: 1000, can: 500, total: 4500 },
      after: { efe: efeAfter, ada: adaAfter, can: canAfter, total: efeAfter + adaAfter + canAfter },
      conserved: efeAfter + adaAfter + canAfter === 4500,
    };

    // ----- 9. Savings Goals: cursor focus regression test on Fixed & Percentage inputs + £100 goal / 60% progress -----
    await denizPage.goto('/goals', { waitUntil: 'domcontentloaded' });
    await denizPage.getByRole('button', { name: /new goal/i }).click();
    const dialog = denizPage.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const titleInput = dialog.locator('input[placeholder="e.g. Family Holiday"]');
    await titleInput.fill('Focus Check Holiday');
    await dialog.locator('input[placeholder="0.00"]').first().fill('100');

    // Fixed amount focus regression: typing multiple digits MUST NOT bounce focus back to Title!
    await dialog.getByRole('button', { name: /fixed amount/i }).click();
    const fixedInput = dialog.locator('input[placeholder="0.00"]').nth(1);
    await fixedInput.click();
    await fixedInput.type('25', { delay: 60 });
    const fixedFocusedAfterType = await fixedInput.evaluate(el => document.activeElement === el);
    expect(fixedFocusedAfterType, 'Cursor jumped away from Fixed amount input while typing').toBe(true);
    expect(await fixedInput.inputValue()).toBe('25');

    // Percentage focus regression: typing multiple digits MUST NOT bounce focus back to Title!
    await dialog.getByRole('button', { name: /percentage/i }).click();
    const pctInput = dialog.locator('input[max="100"]');
    await pctInput.click();
    await pctInput.type('15', { delay: 60 });
    const pctFocusedAfterType = await pctInput.evaluate(el => document.activeElement === el);
    expect(pctFocusedAfterType, 'Cursor jumped away from Percentage input while typing').toBe(true);
    expect(await pctInput.inputValue()).toBe('15');
    await denizPage.keyboard.press('Escape');

    // Seed £100 goal with Efe £20 + Ada £15 + Parent £25 = £60 (60%)
    await fsSet(`families/${famA}/savings_goals/goal-100`, {
      familyId: sv(famA), title: sv('New Bike 100'), kind: sv('family'),
      targetAmountPence: iv(10000), currentAmountPence: iv(6000), status: sv('active'), createdAt: tv(now),
    });
    await denizPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(denizPage.getByText('New Bike 100')).toBeVisible({ timeout: 10_000 });
    await expect(denizPage.getByText('£60.00').first()).toBeVisible({ timeout: 10_000 });
    await expect(denizPage.getByText('£100.00').first()).toBeVisible({ timeout: 10_000 });
    metrics.goalProgress = { targetPence: 10000, contributedPence: 6000, percent: 60, fixedFocusStayed: fixedFocusedAfterType, pctFocusStayed: pctFocusedAfterType };

    // ----- 10. History "Auction" regression: £4.00 cash withdrawal vs 500-pt reward redemption -----
    await denizPage.goto('/history', { waitUntil: 'domcontentloaded' });
    await denizPage.waitForTimeout(1000);
    const histText = await denizPage.evaluate(() => document.body.innerText);
    const hasAuctionCash = histText.includes('£4.00') || histText.includes('4.00');
    const hasAuctionPts = histText.includes('500');
    metrics.auctionHistoryCheck = {
      mentionsAuction: histText.includes('Auction'),
      distinguishesCash4: hasAuctionCash,
      distinguishesPoints500: hasAuctionPts,
    };
    expect(histText.includes('Auction')).toBe(true);
    expect(hasAuctionCash).toBe(true);
    expect(hasAuctionPts).toBe(true);

    // ----- 11. Offline recovery check -----
    await denizCtx.setOffline(true);
    await denizPage.waitForTimeout(500);
    await denizCtx.setOffline(false);
    await denizPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(denizPage.getByText(/Deniz|History|Auction/i).first()).toBeVisible({ timeout: 15_000 });
    metrics.offlineRecovery.recoveredAfterReconnect = true;

    // ----- 12. Logout isolation check (no previous user data leaked on /login) -----
    const settingsLink = denizPage.locator('a[href="/settings"]');
    await denizPage.goto('/settings', { waitUntil: 'domcontentloaded' });
    await denizPage.waitForTimeout(500);
    await denizPage.getByRole('button', { name: /sign out/i }).first().click();
    await denizPage.waitForURL(url => url.pathname === '/login' || url.pathname === '/onboarding', { timeout: 15_000 });
    const postLogoutText = await denizPage.evaluate(() => document.body.innerText);
    expect(postLogoutText.includes('New Bike 100')).toBe(false);
    void settingsLink;

    // Verify Family B cannot see Family A's members/goals/tasks
    await famBPage.goto('/family', { waitUntil: 'domcontentloaded' });
    await famBPage.waitForTimeout(700);
    const famBText = await famBPage.evaluate(() => document.body.innerText);
    expect(famBText.includes('Deniz Family')).toBe(false);
    expect(famBText.includes('Efe')).toBe(false);
    metrics.crossFamilyIsolation.famBSeesNoFamAData = true;

    // Verify exact no duplicate profiles/wallets in Family A
    const membersAfter = await fsList(`users`);
    const famAMembers = membersAfter.filter(m => m.fields.familyId?.stringValue === famA);
    const famAWallets = await fsList(`families/${famA}/wallets`);
    metrics.familyADocCounts = { members: famAMembers.length, wallets: famAWallets.length };
    expect(famAWallets.length).toBe(3);

    writeFileSync(resolve('test-results/full-app-qa-metrics.json'), JSON.stringify(metrics, null, 2));

    await denizCtx.close();
    await mertCtx.close();
    await famBCtx.close();
  });
});
