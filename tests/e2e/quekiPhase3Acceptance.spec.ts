import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import jsQR from 'jsqr';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

/**
 * Queki Phase 3 — Independent Full Application Acceptance Test
 *
 * STRICT CATEGORY A VERIFICATION:
 * - Isolated Firebase Auth, Firestore, and Functions emulators only.
 * - Initial baseline fixtures permitted ONLY for pre-existing state (e.g. Family B 5k+ history,
 *   Family C isolation control, and manual-match goal policy since Goals.tsx UI only exposes
 *   auto/none match settings).
 * - Zero expected post-transaction outcomes are seeded or substituted with local arithmetic.
 * - Every mutation executes through the real Queki UI and normal application/backend paths.
 * - Every critical assertion reads authoritative Firestore state independently via REST API.
 * - Secrets, passwords, QR tokens, and OOB codes are NEVER written to evidence JSON.
 */

const PROJECT = 'familyquest-beta-402cb';
const AUTH_BASE = 'http://127.0.0.1:9099';
const FS_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER_HEADERS = { 'Content-Type': 'application/json', Authorization: 'Bearer owner' };
const PASSWORD = 'QaPhase3Pass!2026';
const SCREENSHOT_DIR = resolve('docs/qa/screenshots');
const EVIDENCE_PATH = '/tmp/phase3-acceptance-evidence.json';

type FsVal =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values: FsVal[] } }
  | { mapValue: { fields: Record<string, FsVal> } };

function toFs(v: any): FsVal {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'object') {
    const fields: Record<string, FsVal> = {};
    for (const [k, val] of Object.entries(v)) {
      if (val !== undefined) fields[k] = toFs(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function fromFs(v: any): any {
  if (!v || typeof v !== 'object') return v;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFs);
  if ('mapValue' in v) {
    const out: Record<string, any> = {};
    for (const [k, val] of Object.entries(v.mapValue.fields || {})) out[k] = fromFs(val);
    return out;
  }
  return v;
}

function parseDoc(doc: any): { id: string; data: Record<string, any> } {
  const id = String(doc.name).split('/').pop() || '';
  const data: Record<string, any> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) data[k] = fromFs(v);
  return { id, data };
}

async function fsSet(path: string, data: Record<string, any>): Promise<void> {
  const fields = (toFs(data) as { mapValue: { fields: Record<string, FsVal> } }).mapValue.fields;
  const res = await fetch(`${FS_BASE}/${path}`, {
    method: 'PATCH',
    headers: OWNER_HEADERS,
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`fsSet ${path} (${res.status}): ${await res.text()}`);
}

async function fsGet(path: string): Promise<Record<string, any> | null> {
  const res = await fetch(`${FS_BASE}/${path}`, { headers: OWNER_HEADERS });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`fsGet ${path} (${res.status}): ${await res.text()}`);
  return parseDoc(await res.json()).data;
}

async function fsGetAsUser(path: string, idToken: string): Promise<{ status: number; body: any }> {
  const res = await fetch(`${FS_BASE}/${path}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function fsPatchAsUser(path: string, data: Record<string, any>, idToken: string): Promise<{ status: number; body: any }> {
  const fields = (toFs(data) as { mapValue: { fields: Record<string, FsVal> } }).mapValue.fields;
  const mask = Object.keys(data).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const res = await fetch(`${FS_BASE}/${path}?${mask}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ fields }),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function fsCreateAsUser(colPath: string, data: Record<string, any>, idToken: string): Promise<{ status: number; body: any }> {
  const fields = (toFs(data) as { mapValue: { fields: Record<string, FsVal> } }).mapValue.fields;
  const res = await fetch(`${FS_BASE}/${colPath}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ fields }),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function fsList(colPath: string): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const out: Array<{ id: string; data: Record<string, any> }> = [];
  let pageToken: string | undefined;
  do {
    const url = `${FS_BASE}/${colPath}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetch(url, { headers: OWNER_HEADERS });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`fsList ${colPath} (${res.status}): ${await res.text()}`);
    const body = (await res.json()) as { documents?: any[]; nextPageToken?: string };
    for (const d of body.documents ?? []) out.push(parseDoc(d));
    pageToken = body.nextPageToken;
  } while (pageToken);
  return out;
}

async function batchCommit(writes: any[]) {
  for (let i = 0; i < writes.length; i += 400) {
    const res = await fetch(`${FS_BASE}:commit`, {
      method: 'POST',
      headers: OWNER_HEADERS,
      body: JSON.stringify({ writes: writes.slice(i, i + 400) }),
    });
    if (!res.ok) throw new Error(`batchCommit (${res.status}): ${await res.text()}`);
  }
}

async function ensureAuthUser(email: string, displayName: string, password = PASSWORD, verified = true): Promise<{ uid: string; idToken: string }> {
  let res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName, returnSecureToken: true }),
  });
  if (!res.ok) {
    res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
  }
  if (!res.ok) throw new Error(`ensureAuthUser ${email}: ${await res.text()}`);
  const body = (await res.json()) as { localId: string; idToken: string };
  if (verified) {
    await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
      method: 'POST',
      headers: OWNER_HEADERS,
      body: JSON.stringify({ localId: body.localId, emailVerified: true }),
    });
  }
  return { uid: body.localId, idToken: body.idToken };
}

async function signInRest(email: string, password = PASSWORD): Promise<{ uid: string; idToken: string }> {
  const res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  if (!res.ok) throw new Error(`signInRest ${email}: ${await res.text()}`);
  const body = (await res.json()) as { localId: string; idToken: string };
  return { uid: body.localId, idToken: body.idToken };
}

async function fetchOobCodes() {
  const res = await fetch(`${AUTH_BASE}/emulator/v1/projects/${PROJECT}/oobCodes`);
  const json = await res.json();
  return (json.oobCodes || []) as Array<{ email: string; requestType: string; oobCode: string; oobLink: string }>;
}

async function uiSignIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="email"]').waitFor({ state: 'visible', timeout: 20_000 });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForURL(u => u.pathname === '/', { timeout: 25_000 });
  await page.waitForTimeout(350);
}

async function holdButton(page: Page, locator: ReturnType<Page['locator']>, holdMs = 1200) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error('Hold button has no bounding box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: join(SCREENSHOT_DIR, `${name}.png`), fullPage: false });
}

async function decodeQrSvg(page: Page): Promise<string> {
  const svg = page.locator('[data-testid="qr-code-container"] svg').first();
  await expect(svg).toBeVisible({ timeout: 12_000 });
  let pngBuffer: Buffer | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await page.waitForTimeout(250);
      pngBuffer = await svg.screenshot({ type: 'png' });
      break;
    } catch (err) {
      if (attempt === 1) throw err;
    }
  }
  const b64 = pngBuffer!.toString('base64');
  const raw = await page.evaluate(async (imgB64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${imgB64}`;
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('QR load failed')); });
    const pad = 20;
    const c = document.createElement('canvas');
    c.width = img.width + pad * 2;
    c.height = img.height + pad * 2;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, pad, pad);
    const id = ctx.getImageData(0, 0, c.width, c.height);
    return { data: Array.from(id.data), width: id.width, height: id.height };
  }, b64);
  const res = jsQR(new Uint8ClampedArray(raw.data), raw.width, raw.height);
  expect(res, 'QR SVG must decode cleanly via jsQR').not.toBeNull();
  return res!.data;
}

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

async function seedFamilyC(runId: number) {
  const famId = `p3-fam-c-${runId}`;
  const ownerEmail = `owner-c-${runId}@qa.example.com`;
  const childEmail = `child-c-${runId}@qa.example.com`;
  const owner = await ensureAuthUser(ownerEmail, 'Owner C');
  const child = await ensureAuthUser(childEmail, 'Child C');
  const now = new Date();
  await fsSet(`families/${famId}`, {
    name: 'Isolation Family C', ownerId: owner.uid, familyCode: `ISOC${runId % 100}`,
    currency: 'GBP', currencyCode: 'GBP', timezone: 'Europe/London', weekStart: 'monday',
    memberIds: [owner.uid, child.uid], createdAt: now,
  });
  await fsSet(`users/${owner.uid}`, {
    displayName: 'Owner C', email: ownerEmail, role: 'owner', familyId: famId, emailVerified: true, createdAt: now,
  });
  await fsSet(`users/${child.uid}`, {
    displayName: 'Child C', email: childEmail, role: 'child', familyId: famId, rewardPoints: 77, lifetimeXP: 300,
    lifecycle: 'active', isManaged: false, createdAt: now,
  });
  await fsSet(`families/${famId}/wallets/${child.uid}`, {
    childId: child.uid, familyId: famId, balance: 9900, updatedAt: now,
  });
  return { famId, owner, child, ownerEmail, childEmail };
}

async function seedFamily5(famId: string, tag: string) {
  const now = new Date();
  const [deniz, mert, efe, ada, can] = await Promise.all([
    ensureAuthUser(`deniz-${tag}@qa.example.com`, 'Deniz'),
    ensureAuthUser(`mert-${tag}@qa.example.com`, 'Mert'),
    ensureAuthUser(`efe-${tag}@qa.example.com`, 'Efe'),
    ensureAuthUser(`ada-${tag}@qa.example.com`, 'Ada'),
    ensureAuthUser(`can-${tag}@qa.example.com`, 'Can'),
  ]);
  await fsSet(`families/${famId}`, {
    name: 'Deniz Family', ownerId: deniz.uid, familyCode: `P3${tag.slice(-4).toUpperCase()}`,
    currency: 'GBP', currencyCode: 'GBP', timezone: 'Europe/London', weekStart: 'monday',
    memberIds: [deniz.uid, mert.uid, efe.uid, ada.uid, can.uid], createdAt: now,
  });
  await Promise.all([
    fsSet(`users/${deniz.uid}`, { displayName: 'Deniz', email: `deniz-${tag}@qa.example.com`, role: 'owner', familyId: famId, parentRelationship: 'mother', emailVerified: true, createdAt: now }),
    fsSet(`users/${mert.uid}`, { displayName: 'Mert', email: `mert-${tag}@qa.example.com`, role: 'parent', familyId: famId, parentRelationship: 'father', emailVerified: true, createdAt: now }),
    fsSet(`users/${efe.uid}`, { displayName: 'Efe', email: `efe-${tag}@qa.example.com`, role: 'child', familyId: famId, age: 14, rewardPoints: 100, lifetimeXP: 500, lifecycle: 'active', isManaged: false, createdAt: now }),
    fsSet(`users/${ada.uid}`, { displayName: 'Ada', email: `ada-${tag}@qa.example.com`, role: 'child', familyId: famId, age: 11, rewardPoints: 100, lifetimeXP: 400, lifecycle: 'active', isManaged: false, createdAt: now }),
    fsSet(`users/${can.uid}`, { displayName: 'Can', email: `can-${tag}@qa.example.com`, role: 'child', familyId: famId, age: 8, rewardPoints: 50, lifetimeXP: 200, lifecycle: 'active', isManaged: false, createdAt: now }),
    fsSet(`families/${famId}/wallets/${efe.uid}`, { childId: efe.uid, familyId: famId, balance: 5000, updatedAt: now }),
    fsSet(`families/${famId}/wallets/${ada.uid}`, { childId: ada.uid, familyId: famId, balance: 2000, updatedAt: now }),
    fsSet(`families/${famId}/wallets/${can.uid}`, { childId: can.uid, familyId: famId, balance: 1000, updatedAt: now }),
  ]);
  return {
    famId,
    deniz: { ...deniz, email: `deniz-${tag}@qa.example.com` },
    mert: { ...mert, email: `mert-${tag}@qa.example.com` },
    efe: { ...efe, email: `efe-${tag}@qa.example.com` },
    ada: { ...ada, email: `ada-${tag}@qa.example.com` },
    can: { ...can, email: `can-${tag}@qa.example.com` },
  };
}

async function seedEstablishedFamilyB(runId: number) {
  const famId = `p3-fam-b-${runId}`;
  const ownerEmail = `owner-b-${runId}@qa.example.com`;
  const owner = await ensureAuthUser(ownerEmail, 'Owner B');
  const nowMs = Date.now();
  const sixMonthsMs = 180 * 24 * 60 * 60 * 1000;
  const childIds = [`${famId}-c1`, `${famId}-c2`, `${famId}-c3`, `${famId}-c4`, `${famId}-c5`];
  const writes: any[] = [
    { update: { name: `projects/${PROJECT}/databases/(default)/documents/families/${famId}`, fields: (toFs({
      name: 'Established Family B', ownerId: owner.uid, familyCode: 'ESTB26', currency: 'GBP', currencyCode: 'GBP',
      timezone: 'Europe/London', weekStart: 'monday', memberIds: [owner.uid, ...childIds], createdAt: new Date(nowMs - sixMonthsMs),
    }) as any).mapValue.fields } },
    { update: { name: `projects/${PROJECT}/databases/(default)/documents/users/${owner.uid}`, fields: (toFs({
      displayName: 'Owner B', email: ownerEmail, role: 'owner', familyId: famId, emailVerified: true, createdAt: new Date(nowMs - sixMonthsMs),
    }) as any).mapValue.fields } },
    { update: { name: `projects/${PROJECT}/databases/(default)/documents/families/${famId}/rewards/rw-b0`, fields: (toFs({
      title: 'Established Reward', cost: 50, isActive: true, familyId: famId, createdAt: new Date(nowMs - sixMonthsMs),
    }) as any).mapValue.fields } },
  ];
  for (let i = 0; i < childIds.length; i++) {
    const cid = childIds[i];
    writes.push({ update: { name: `projects/${PROJECT}/databases/(default)/documents/users/${cid}`, fields: (toFs({
      displayName: `Kid B${i + 1}`, role: 'child', isManaged: true, familyId: famId, rewardPoints: 300 + i * 25,
      lifetimeXP: 1200 + i * 100, lifecycle: 'active', createdAt: new Date(nowMs - sixMonthsMs),
    }) as any).mapValue.fields } });
    writes.push({ update: { name: `projects/${PROJECT}/databases/(default)/documents/families/${famId}/wallets/${cid}`, fields: (toFs({
      childId: cid, familyId: famId, balance: 4000 + i * 500,
    }) as any).mapValue.fields } });
  }
  const addDocs = (col: string, count: number, make: (i: number, ts: Date) => Record<string, any>) => {
    for (let i = 0; i < count; i++) {
      const ts = new Date(nowMs - sixMonthsMs + Math.floor((i / Math.max(1, count)) * sixMonthsMs));
      writes.push({ update: {
        name: `projects/${PROJECT}/databases/(default)/documents/families/${famId}/${col}/d-${i}`,
        fields: (toFs(make(i, ts)) as any).mapValue.fields,
      } });
    }
  };
  addDocs('wallet_transactions', 1000, (i, ts) => ({
    childId: childIds[i % 5], familyId: famId, type: i % 2 === 0 ? 'deposit' : 'withdrawal',
    amount: 200, note: `Hist tx ${i}`, createdBy: owner.uid, createdAt: ts,
  }));
  addDocs('redemptions', 500, (i, ts) => ({
    rewardId: 'rw-b0', userId: childIds[i % 5], familyId: famId, costPaid: 50, status: 'approved', redeemedAt: ts, createdAt: ts,
  }));
  addDocs('notifications', 1000, (i, ts) => ({
    familyId: famId, type: 'task_approved', title: `Notif ${i}`, body: `Body ${i}`, recipientIds: [owner.uid], createdAt: ts,
  }));
  addDocs('tasks', 500, (i, ts) => ({
    title: `Hist Task ${i}`, pointsReward: 15, assignedTo: [childIds[i % 5]], frequency: 'once', isActive: i >= 460, createdBy: owner.uid, createdAt: ts,
  }));
  addDocs('task_completions', 2000, (i, ts) => ({
    taskId: `d-${i % 500}`, taskTitle: `Hist Task ${i}`, childId: childIds[i % 5], userId: childIds[i % 5],
    familyId: famId, pointsEarned: 15, status: 'approved', completedAt: ts, approvedAt: ts, createdAt: ts,
  }));
  await batchCommit(writes);
  return { famId, ownerEmail, totalDocs: writes.length };
}

const evidence: Record<string, any> = {
  generatedAt: new Date().toISOString(),
  project: PROJECT,
  tests: {},
};

test.describe.serial('Phase 3 — Independent Full Application Acceptance Test (Category A)', () => {
  test.use({ actionTimeout: 20_000 });
  test.beforeAll(() => {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    mkdirSync(resolve('test-results'), { recursive: true });
  });

  test.afterAll(() => {
    writeFileSync(EVIDENCE_PATH, JSON.stringify(evidence, null, 2));
  });

  test('P3-1: Clean new-user onboarding (5-step UI, 3 manual kids), password reset, QR decode + approval + negative/isolation checks', async ({ browser }) => {
    test.setTimeout(240_000);
    const runId = Date.now();
    const famC = await seedFamilyC(runId);

    const denizEmail = `deniz-p3-${runId}@qa.example.com`;
    const pass1 = 'DenizP3Init!2026';
    const pass2 = 'DenizP3New!2026';
    const pCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB' });
    const eCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const pPage = await pCtx.newPage();
    const ePage = await eCtx.newPage();

    // 1. Complete full real 5-step pre-auth onboarding UI: S1 -> S2 -> S3 -> S6 -> S7 -> /signup
    await pPage.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(pPage.getByRole('heading', { name: /small wins\. big habits\./i })).toBeVisible({ timeout: 20_000 });
    await pPage.getByRole('button', { name: /set up your family/i }).click();

    await expect(pPage.getByRole('heading', { name: /what should we call you/i })).toBeVisible({ timeout: 15_000 });
    await pPage.getByLabel(/your first name/i).fill('Deniz');
    await pPage.getByRole('button', { name: /^continue$/i }).click();

    await expect(pPage.getByRole('heading', { name: /and you're the/i })).toBeVisible({ timeout: 15_000 });
    await pPage.getByRole('radio', { name: /mum/i }).click();
    await pPage.getByRole('button', { name: /^continue$/i }).click();

    await expect(pPage.getByRole('heading', { name: /every family needs a name/i })).toBeVisible({ timeout: 15_000 });
    await pPage.getByLabel(/family name/i).fill('Deniz Family');
    await pPage.getByRole('button', { name: /^continue$/i }).click();

    await expect(pPage.getByRole('heading', { name: /your family is ready/i })).toBeVisible({ timeout: 15_000 });
    await pPage.getByRole('button', { name: /continue with email/i }).click();

    await expect(pPage).toHaveURL(/\/signup/, { timeout: 15_000 });
    await pPage.locator('input[type="email"]').fill(denizEmail);
    await pPage.locator('input[type="password"]').fill(pass1);
    await pPage.getByRole('button', { name: /sign up/i }).click();

    // 2. Verify email via emulator OOB code (never written to evidence!)
    await expect(pPage).toHaveURL(/\/verify-email$/, { timeout: 20_000 });
    let verifyCode: { email: string; requestType: string; oobCode: string } | undefined;
    await expect.poll(async () => {
      const codes = await fetchOobCodes();
      verifyCode = codes.filter(c => c.email === denizEmail && c.requestType === 'VERIFY_EMAIL').pop();
      return Boolean(verifyCode);
    }, { timeout: 15_000 }).toBe(true);
    const verifyRes = await fetch(
      `${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:update?key=fake-api-key`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oobCode: verifyCode!.oobCode }) },
    );
    expect(verifyRes.ok, 'Emulator email verification must succeed').toBe(true);
    await pPage.getByRole('button', { name: /i've verified my email/i }).click();

    // 3. P1 Family Composition — add Efe, Ada, Can manually (zero email/username/password)
    await expect(pPage).toHaveURL(/\/onboarding\?mode=create$/, { timeout: 20_000 });
    await expect(pPage.getByRole('heading', { name: /your family is taking shape/i })).toBeVisible({ timeout: 20_000 });
    await expect(pPage.getByRole('button', { name: /^continue$/i })).toBeEnabled({ timeout: 20_000 });

    const membersList = pPage.getByRole('list', { name: /members/i });
    for (const [idx, childName] of ['Efe', 'Ada', 'Can'].entries()) {
      const addLabel = idx === 0 ? /add a child/i : /add another child/i;
      await pPage.getByRole('button', { name: addLabel }).first().click();
      await pPage.getByLabel(/child's first name/i).fill(childName);
      await pPage.getByRole('button', { name: addLabel }).last().click();
      await expect(membersList.getByText(childName, { exact: true })).toBeVisible({ timeout: 15_000 });
    }
    await pPage.getByRole('button', { name: /^continue$/i }).click();
    await expect(pPage).toHaveURL(/\/$|\/#?$/, { timeout: 20_000 });

    // Refresh & back-navigation guard: must stay on / and never re-enter /onboarding
    await pPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(pPage).toHaveURL(/\/$|\/#?$/, { timeout: 15_000 });
    await pPage.goto('/onboarding', { waitUntil: 'domcontentloaded' });
    await expect(pPage).toHaveURL(/\/$|\/#?$/, { timeout: 15_000 });

    // Verify authoritative Firestore state: 1 family, Deniz owner, exactly 3 managed children, 0 duplicates
    const denizAuth1 = await signInRest(denizEmail, pass1);
    const denizDoc = (await fsGet(`users/${denizAuth1.uid}`))!;
    const famAId = denizDoc.familyId as string;
    expect(famAId).toBeTruthy();
    const familiesOwned = (await fsList('families')).filter(f => f.data.ownerId === denizAuth1.uid);
    expect(familiesOwned).toHaveLength(1);
    const membersBefore = (await fsList('users')).filter(u => u.data.familyId === famAId && u.data.role === 'child');
    expect(membersBefore.map(m => m.data.displayName).sort()).toEqual(['Ada', 'Can', 'Efe']);
    for (const m of membersBefore) {
      expect(m.data.isManaged).toBe(true);
      expect(m.data.authUid).toBeFalsy();
    }
    const efeDoc = membersBefore.find(m => m.data.displayName === 'Efe')!;
    const efeId = efeDoc.id;
    const efeWalletBefore = (await fsGet(`families/${famAId}/wallets/${efeId}`)) ?? { balance: 0 };

    // 4. Logout -> Password reset via emulator OOB code -> login with new password
    await pPage.locator('button[aria-label="Profile menu"]').click();
    await pPage.locator('[role="menuitem"]', { hasText: /sign out/i }).click();
    await expect(pPage).toHaveURL(/\/login/, { timeout: 15_000 });
    await pPage.getByRole('button', { name: /forgot password/i }).click();
    await pPage.locator('input[type="email"]').last().fill(denizEmail);
    await pPage.getByRole('button', { name: /send reset link/i }).click();
    await expect(pPage.getByRole('status')).toBeVisible({ timeout: 10_000 });
    let resetCode: { email: string; requestType: string; oobCode: string } | undefined;
    await expect.poll(async () => {
      const codes = await fetchOobCodes();
      resetCode = codes.filter(c => c.email === denizEmail && c.requestType === 'PASSWORD_RESET').pop();
      return Boolean(resetCode);
    }, { timeout: 15_000 }).toBe(true);
    const resetRes = await fetch(
      `${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=fake-api-key`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oobCode: resetCode!.oobCode, newPassword: pass2 }) },
    );
    expect(resetRes.ok, 'Password reset confirmation must succeed').toBe(true);

    await pPage.getByRole('button', { name: /back to sign in/i }).click();
    await pPage.locator('input[type="email"]').fill(denizEmail);
    await pPage.locator('input[type="password"]').fill(pass2);
    await pPage.locator('button[type="submit"]').click();
    await expect(pPage).toHaveURL(/\/$|\/#?$/, { timeout: 20_000 });
    const denizRest = await signInRest(denizEmail, pass2);

    // 5. Invalid invite link & cross-family isolation (Deniz CANNOT read Family C)
    await ePage.goto('/invite/invalid-nonexistent-token-p3', { waitUntil: 'domcontentloaded' });
    await expect(ePage.getByRole('alert')).toContainText(/not valid|invalid|expired|not found/i, { timeout: 15_000 });
    const cRead = await fsGetAsUser(`families/${famC.famId}/wallets/${famC.child.uid}`, denizRest.idToken);
    expect(cRead.status).toBe(403);

    // 6. Parent generates QR for Efe via /family -> View Efe -> Manage child/Member -> connect-child-device-button
    await pPage.goto('/family', { waitUntil: 'domcontentloaded' });
    await pPage.getByRole('button', { name: /View Efe/i }).first().click();
    await pPage.getByRole('button', { name: /Manage Member|Manage child/i }).first().click();
    await pPage.getByTestId('connect-child-device-button').click();
    await expect(pPage.getByTestId('copy-join-link-button')).toBeVisible({ timeout: 12_000 });
    const qrPayload = await decodeQrSvg(pPage);
    // Token must NOT leak familyId or childId
    expect(qrPayload).not.toContain(famAId);
    expect(qrPayload).not.toContain(efeId);
    await shot(pPage, 'phase3-qr-modal');

    // 7. Child opens decoded QR link in isolated context -> submit join request with NO name -> waiting screen (NO auth session yet!)
    const joinPath = qrPayload.startsWith('http') ? new URL(qrPayload).pathname + new URL(qrPayload).search : qrPayload;
    await ePage.goto(joinPath, { waitUntil: 'domcontentloaded' });
    const sendJoinBtn = ePage.getByRole('button', { name: /send join request/i });
    await expect(sendJoinBtn).toBeVisible({ timeout: 20_000 });
    await sendJoinBtn.click();
    await expect(ePage.getByText(/waiting for parent approval/i).first()).toBeVisible({ timeout: 20_000 });
    await shot(ePage, 'phase3-child-waiting');
    const beforeStorageKeys = await ePage.evaluate(() => Object.keys(localStorage).filter(k => k.includes('firebase:authUser')));
    expect(beforeStorageKeys.length).toBe(0);

    // 8. Parent sees live approval prompt inside Connect Device modal WITHOUT reload and approves
    const approveBtn = pPage.getByTestId('live-pairing-approve-button');
    await expect(approveBtn).toBeVisible({ timeout: 20_000 });
    await approveBtn.click();

    // 9. Child auto logs in -> existing profile & wallet preserved, 0 duplicates, persists across reload
    await ePage.waitForURL(u => u.pathname === '/', { timeout: 25_000 });
    const efeWalletAfter = (await fsGet(`families/${famAId}/wallets/${efeId}`)) ?? { balance: 0 };
    expect(efeWalletAfter.balance).toBe(efeWalletBefore.balance);
    const childUsersAfter = (await fsList('users')).filter(u => u.data.familyId === famAId && u.data.role === 'child');
    expect(childUsersAfter.length).toBe(3);
    expect(childUsersAfter.find(u => u.data.displayName === 'Efe')?.id).toBe(efeId);

    await ePage.reload({ waitUntil: 'domcontentloaded' });
    await ePage.waitForURL(u => u.pathname === '/', { timeout: 20_000 });

    // Cross-family isolation re-check: Family C owner cannot read Family A wallet
    const aReadByC = await fsGetAsUser(`families/${famAId}/wallets/${efeId}`, famC.owner.idToken);
    expect(aReadByC.status).toBe(403);

    evidence.tests['P3-1_onboarding_qr_isolation'] = {
      status: 'PASS',
      familyAId: famAId,
      familyCId: famC.famId,
      familiesOwnedCount: familiesOwned.length,
      manualChildrenCreated: ['Ada', 'Can', 'Efe'],
      passwordResetAndReloginPassed: true,
      qrOpaqueTokenNoIds: true,
      preApprovalNoAuthSession: true,
      originalChildIdPreserved: true,
      originalChildWalletPreserved: true,
      duplicateChildrenCreated: childUsersAfter.length - membersBefore.length,
      crossFamilyBlocked: { denizReadsC: cRead.status, cReadsA: aReadByC.status },
      invalidInviteGraceful: true,
    };

    await Promise.all([pCtx.close(), eCtx.close()]);
  });

  test('P3-2: 5 simultaneous browser contexts, 30-day family life, manual goal match (BUG-026), FamilyBulletin (BUG-027), reversals & full reconciliation', async ({ browser }) => {
    test.setTimeout(300_000);
    const runId = Date.now();
    const fam = await seedFamily5(`p3-fama-${runId}`, `p3${runId % 100000}`);
    const famC = await seedFamilyC(runId + 1);

    // Baseline fixtures ONLY for catalog items & manual-match goal policy (UI Goals.tsx exposes none/auto only)
    await Promise.all([
      fsSet(`families/${fam.famId}/rewards/rw-p3-40`, {
        title: 'Movie Night P3', cost: 40, icon: 'Gift', isActive: true, familyId: fam.famId, createdAt: new Date(),
      }),
      fsSet(`families/${fam.famId}/themes/calm`, {
        shopItemId: 'calm', themeId: 'theme.shop.calm', name: 'Calm Meadow', pricePoints: 40, isActive: true,
      }),
      fsSet(`families/${fam.famId}/savings_goals/goal-manual-p3`, {
        goalId: 'goal-manual-p3', title: 'Manual Match Bike', kind: 'family',
        targetAmountPence: 5000, currentAmountPence: 0, currency: 'GBP', status: 'active',
        matching: { mode: 'manual', perX: 100, matchY: 50 }, createdBy: fam.deniz.uid, createdAt: new Date(), version: 1,
      }),
    ]);

    // 5 simultaneous authenticated browser contexts (mobile + desktop mix so mobile centre composer is visible on Deniz)
    const [denizCtx, mertCtx, efeCtx, adaCtx, canCtx] = await Promise.all([
      browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' }),
      browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB' }),
      browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' }),
      browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' }),
      browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' }),
    ]);
    const [denizPage, mertPage, efePage, adaPage, canPage] = await Promise.all([
      denizCtx.newPage(), mertCtx.newPage(), efeCtx.newPage(), adaCtx.newPage(), canCtx.newPage(),
    ]);
    await Promise.all([
      uiSignIn(denizPage, fam.deniz.email),
      uiSignIn(mertPage, fam.mert.email),
      uiSignIn(efePage, fam.efe.email),
      uiSignIn(adaPage, fam.ada.email),
      uiSignIn(canPage, fam.can.email),
    ]);

    // Independent expected ledger (ONLY compared against actual Firestore reads)
    const ledger = {
      efePts: 100, adaPts: 100, canPts: 50,
      efeWallet: 5000, adaWallet: 2000, canWallet: 1000,
      manualGoal: 0,
      syncLatenciesMs: {} as Record<string, number>,
    };

    // ---------------- DAYS 1-7: Live dual-parent task approval, manual points, penalty, reward redeem ----------------
    await mertPage.goto('/review', { waitUntil: 'domcontentloaded' });
    await denizPage.getByTestId('queki-centre-action').click();
    await denizPage.getByTestId('composer-new-task').click();
    const taskForm = denizPage.locator('form').filter({ has: denizPage.locator('input[type="number"]') }).first();
    await taskForm.locator('input[type="text"]').first().fill('P3 Clean Room 20');
    await taskForm.locator('input[type="number"]').first().fill('20');
    await taskForm.locator('select').first().selectOption({ value: fam.efe.uid });
    await taskForm.locator('select').nth(1).selectOption({ value: 'one-time' });
    const tTaskCreate = Date.now();
    await taskForm.getByRole('button', { name: /save|create/i }).click();
    await expect(taskForm).toBeHidden({ timeout: 15_000 });

    await efePage.goto('/tasks', { waitUntil: 'domcontentloaded' });
    const taskBtn = efePage.getByRole('button', { name: /P3 Clean Room 20/i }).first();
    await expect(taskBtn).toBeVisible({ timeout: 15_000 });
    ledger.syncLatenciesMs.taskToChildMs = Date.now() - tTaskCreate;
    const tComplete = Date.now();
    await holdButton(efePage, taskBtn, 1300);

    // Mert sees approval LIVE without reload!
    await expect(mertPage.getByText(/P3 Clean Room 20/i).first()).toBeVisible({ timeout: 15_000 });
    ledger.syncLatenciesMs.completionToSecondParentMs = Date.now() - tComplete;
    await mertPage.getByTestId('review-approve').click();
    ledger.efePts += 20;
    await expect.poll(async () => (await fsGet(`users/${fam.efe.uid}`))?.rewardPoints, { timeout: 15_000 }).toBe(ledger.efePts);

    // Manual bonus (+10) & penalty (-15) on Efe
    const logBehaviour = async (reason: string, pts: number, positive: boolean) => {
      await denizPage.goto('/', { waitUntil: 'domcontentloaded' });
      await denizPage.getByTestId('queki-centre-action').click();
      await denizPage.getByTestId('composer-log-behaviour').click();
      const bf = denizPage.locator('form').filter({ has: denizPage.locator('select') }).first();
      if (!positive) {
        await bf.getByRole('button', { name: /negative/i }).click();
      }
      await bf.locator('select').selectOption({ value: fam.efe.uid });
      await bf.locator('input[type="text"]').fill(reason);
      await bf.locator('input[type="number"]').fill(String(Math.abs(pts)));
      await bf.locator('button[type="submit"]').click();
      await expect(bf).toBeHidden({ timeout: 15_000 });
    };
    await logBehaviour('P3 Kindness Bonus', 10, true);
    ledger.efePts += 10;
    await expect.poll(async () => (await fsGet(`users/${fam.efe.uid}`))?.rewardPoints, { timeout: 15_000 }).toBe(ledger.efePts);

    await logBehaviour('P3 Left Shoes Penalty', 15, false);
    ledger.efePts -= 15;
    await expect.poll(async () => (await fsGet(`users/${fam.efe.uid}`))?.rewardPoints, { timeout: 15_000 }).toBe(ledger.efePts);

    const xpBeforeRedeem = (await fsGet(`users/${fam.efe.uid}`))?.lifetimeXP;

    // Efe redeems 40-pt reward (lifetimeXP must NOT decrease!)
    await efePage.goto('/rewards', { waitUntil: 'domcontentloaded' });
    await efePage.getByText('Movie Night P3').first().click();
    await efePage.getByTestId('reward-redeem').click();
    ledger.efePts -= 40;
    await expect.poll(async () => (await fsGet(`users/${fam.efe.uid}`))?.rewardPoints, { timeout: 15_000 }).toBe(ledger.efePts);
    expect((await fsGet(`users/${fam.efe.uid}`))?.lifetimeXP).toBe(xpBeforeRedeem);

    // ---------------- DAYS 8-14: Wallet deposit, sibling transfer + double-click, Manual Goal Match (BUG-026), FamilyBulletin (BUG-027) ----------------
    // Deposit +£10.00 to Efe
    await denizPage.goto('/wallets', { waitUntil: 'domcontentloaded' });
    await denizPage.getByTestId(`manage-wallet-${fam.efe.uid}`).click();
    await denizPage.locator('#manage-wallet-amount').fill('10.00');
    await denizPage.locator('#manage-wallet-note, input[type="text"]').first().fill('P3 Allowance');
    await denizPage.getByTestId('manage-wallet-submit').click();
    await expect(denizPage.getByTestId('manage-wallet-dialog')).toBeHidden({ timeout: 15_000 });
    ledger.efeWallet += 1000;
    await expect.poll(async () => (await fsGet(`families/${fam.famId}/wallets/${fam.efe.uid}`))?.balance, { timeout: 15_000 }).toBe(ledger.efeWallet);

    // Parent withdrawal -£5.50 on Efe via Manage Wallet -> Withdraw tab
    await denizPage.getByTestId(`manage-wallet-${fam.efe.uid}`).click();
    await expect(denizPage.getByTestId('manage-wallet-dialog')).toBeVisible();
    await denizPage.getByRole('tab', { name: /withdraw/i }).click();
    await denizPage.locator('#manage-wallet-amount').fill('5.50');
    await denizPage.getByTestId('manage-wallet-submit').click();
    await expect(denizPage.getByTestId('manage-wallet-dialog')).toBeHidden({ timeout: 15_000 });
    ledger.efeWallet -= 550;
    await expect.poll(async () => (await fsGet(`families/${fam.famId}/wallets/${fam.efe.uid}`))?.balance, { timeout: 15_000 }).toBe(ledger.efeWallet);

    // Sibling transfer Efe -> Ada £7.50 with rapid double-click
    await efePage.goto('/wallet', { waitUntil: 'domcontentloaded' });
    await adaPage.goto('/wallet', { waitUntil: 'domcontentloaded' });
    await efePage.getByTestId('wallet-action-send').click();
    await efePage.getByTestId('send-recipient').filter({ hasText: 'Ada' }).click();
    await efePage.getByTestId('send-amount-input').fill('7.50');
    await efePage.getByTestId('send-review-continue').click();
    const confirmSend = efePage.getByTestId('send-confirm');
    await Promise.allSettled([confirmSend.click({ timeout: 15_000 }), confirmSend.click({ force: true, timeout: 1500 })]);
    await expect(efePage.getByTestId('send-sent')).toBeVisible({ timeout: 15_000 });
    const tTransferApprove = Date.now();
    await mertPage.goto('/review', { waitUntil: 'domcontentloaded' });
    const appTransferBtn = mertPage.getByTestId('review-approve');
    await expect(appTransferBtn).toBeVisible({ timeout: 15_000 });
    await Promise.allSettled([appTransferBtn.click({ timeout: 15_000 }), appTransferBtn.click({ force: true, timeout: 1500 })]);
    ledger.efeWallet -= 750;
    ledger.adaWallet += 750;
    await expect.poll(async () => (await fsGet(`families/${fam.famId}/wallets/${fam.efe.uid}`))?.balance, { timeout: 15_000 }).toBe(ledger.efeWallet);
    await expect(adaPage.getByText(/27\.50/).first()).toBeVisible({ timeout: 15_000 });
    ledger.syncLatenciesMs.transferToSiblingMs = Date.now() - tTransferApprove;

    // Theme Shop purchase: Efe buys Calm Meadow (40 pts) -> owns after reload
    await efePage.goto('/themes', { waitUntil: 'domcontentloaded' });
    await efePage.getByTestId('theme-card-calm').click();
    const themeFocus = efePage.getByTestId('theme-shop-focus');
    await expect(themeFocus.getByRole('button', { name: 'Buy for 40 points' })).toBeVisible({ timeout: 10_000 });
    await themeFocus.getByRole('button', { name: 'Buy for 40 points' }).click();
    await themeFocus.getByRole('button', { name: 'Unlock for 40 points' }).click();
    await expect(themeFocus.getByText('Applied')).toBeVisible({ timeout: 15_000 });
    ledger.efePts -= 40;
    await expect.poll(async () => (await fsGet(`users/${fam.efe.uid}`))?.rewardPoints, { timeout: 15_000 }).toBe(ledger.efePts);
    await efePage.reload({ waitUntil: 'domcontentloaded' });
    await efePage.getByTestId('theme-card-calm').click();
    await expect(efePage.getByTestId('theme-shop-focus').getByText('Applied')).toBeVisible({ timeout: 15_000 });
    const efePurchases = await fsList(`families/${fam.famId}/themes/calm/purchases`);
    expect(efePurchases.some(p => p.id === fam.efe.uid && p.data.shopItemId === 'calm' && p.data.childId === fam.efe.uid && p.data.costPoints === 40)).toBe(true);
    const efeMirror = await fsGet(`families/${fam.famId}/users/${fam.efe.uid}/theme_purchases/calm`);
    expect(efeMirror?.costPoints).toBe(40);

    // SECTION 3B — Manual Goal Matching (BUG-026): Efe contributes £10 -> atomic match_proposal (500p) -> Deniz approves (+£5)
    await efePage.goto('/goals/goal-manual-p3', { waitUntil: 'domcontentloaded' });
    await efePage.getByRole('button', { name: /contribute/i }).first().click();
    const cGoalDlg = efePage.getByRole('dialog');
    await cGoalDlg.locator('input[type="number"]').fill('10');
    await cGoalDlg.getByRole('button', { name: /contribute/i }).click();
    await expect(cGoalDlg).toBeHidden({ timeout: 15_000 });
    ledger.efeWallet -= 1000;
    ledger.manualGoal += 1000;
    await expect.poll(async () => (await fsGet(`families/${fam.famId}/savings_goals/goal-manual-p3`))?.currentAmountPence, { timeout: 15_000 }).toBe(ledger.manualGoal);

    const proposalsAfterEfe = await fsList(`families/${fam.famId}/savings_goals/goal-manual-p3/match_proposals`);
    expect(proposalsAfterEfe).toHaveLength(1);
    const p1 = proposalsAfterEfe[0];
    expect(p1.data.status).toBe('proposed');
    expect(p1.data.proposedMatchAmountPence).toBe(500);

    // Child MUST NOT be able to self-approve match proposal!
    const childSelfApprove = await fsPatchAsUser(
      `families/${fam.famId}/savings_goals/goal-manual-p3/match_proposals/${p1.id}`,
      { status: 'approved' },
      fam.efe.idToken,
    );
    expect(childSelfApprove.status).toBe(403);

    // Deniz approves match proposal in real UI -> +£5.00 applied exactly once!
    await denizPage.goto('/goals/goal-manual-p3', { waitUntil: 'domcontentloaded' });
    await expect(denizPage.getByText(/Pending Match Proposals/i).first()).toBeVisible({ timeout: 15_000 });
    await shot(denizPage, 'phase3-manual-match-proposal');
    await denizPage.getByRole('button', { name: /^approve$/i }).first().click();
    ledger.manualGoal += 500;
    await expect.poll(async () => (await fsGet(`families/${fam.famId}/savings_goals/goal-manual-p3`))?.currentAmountPence, { timeout: 15_000 }).toBe(ledger.manualGoal);
    expect((await fsGet(`families/${fam.famId}/savings_goals/goal-manual-p3/match_proposals/${p1.id}`))?.status).toBe('approved');

    // Ada contributes £10 -> second proposal -> Deniz rejects -> goal stays £25.00 (no match added!)
    await adaPage.goto('/goals/goal-manual-p3', { waitUntil: 'domcontentloaded' });
    await adaPage.getByRole('button', { name: /contribute/i }).first().click();
    const aGoalDlg = adaPage.getByRole('dialog');
    await aGoalDlg.locator('input[type="number"]').fill('10');
    await aGoalDlg.getByRole('button', { name: /contribute/i }).click();
    await expect(aGoalDlg).toBeHidden({ timeout: 15_000 });
    ledger.adaWallet -= 1000;
    ledger.manualGoal += 1000;
    await expect.poll(async () => (await fsGet(`families/${fam.famId}/savings_goals/goal-manual-p3`))?.currentAmountPence, { timeout: 15_000 }).toBe(ledger.manualGoal);

    await expect(denizPage.getByRole('button', { name: /^reject$/i }).first()).toBeVisible({ timeout: 15_000 });
    await denizPage.getByRole('button', { name: /^reject$/i }).first().click();
    await expect.poll(async () => (await fsList(`families/${fam.famId}/savings_goals/goal-manual-p3/match_proposals`)).filter(p => p.data.status === 'rejected').length, { timeout: 15_000 }).toBe(1);
    expect((await fsGet(`families/${fam.famId}/savings_goals/goal-manual-p3`))?.currentAmountPence).toBe(ledger.manualGoal);

    // Can contributes £0.50 (50p < perX 100p) -> succeeds cleanly with NO £0 proposal created!
    await canPage.goto('/goals/goal-manual-p3', { waitUntil: 'domcontentloaded' });
    await canPage.getByRole('button', { name: /contribute/i }).first().click();
    const canGoalDlg = canPage.getByRole('dialog');
    await canGoalDlg.locator('input[type="number"]').fill('0.50');
    await canGoalDlg.getByRole('button', { name: /contribute/i }).click();
    await expect(canGoalDlg).toBeHidden({ timeout: 15_000 });
    ledger.canWallet -= 50;
    ledger.manualGoal += 50;
    await expect.poll(async () => (await fsGet(`families/${fam.famId}/savings_goals/goal-manual-p3`))?.currentAmountPence, { timeout: 15_000 }).toBe(ledger.manualGoal);
    expect((await fsList(`families/${fam.famId}/savings_goals/goal-manual-p3/match_proposals`)).length).toBe(2);

    // SECTION 3C — Restored FamilyBulletin on /family (BUG-027)
    await Promise.all([
      denizPage.goto('/family', { waitUntil: 'domcontentloaded' }),
      mertPage.goto('/family', { waitUntil: 'domcontentloaded' }),
      efePage.goto('/family', { waitUntil: 'domcontentloaded' }),
    ]);
    await expect(denizPage.getByRole('button', { name: /create announcement/i })).toBeVisible({ timeout: 15_000 });
    await expect(efePage.getByRole('button', { name: /create announcement/i })).toHaveCount(0);
    await denizPage.getByRole('button', { name: /create announcement/i }).click();
    await denizPage.getByLabel('Title').fill('Family Pizza Friday');
    await denizPage.getByLabel('Message').fill('Tidy rooms before 18:00 for homemade pizza.');
    await denizPage.getByLabel('Priority').selectOption('important');
    await denizPage.getByRole('button', { name: 'Publish' }).click();
    await expect(mertPage.getByText('Family Pizza Friday').first()).toBeVisible({ timeout: 15_000 });
    await expect(efePage.getByText('Family Pizza Friday').first()).toBeVisible({ timeout: 15_000 });
    await shot(denizPage, 'phase3-family-bulletin-light');

    // Child marks announcement as read; child CANNOT create announcements in Firestore
    await efePage.getByRole('button', { name: /mark as read/i }).first().click();
    const childAnnouncementWrite = await fsCreateAsUser(`families/${fam.famId}/announcements`, {
      familyId: fam.famId, title: 'Hack', message: 'Nope', type: 'general', audienceType: 'family',
      audienceUserIds: [], priority: 'normal', pinned: false, status: 'active', createdBy: fam.efe.uid,
    }, fam.efe.idToken);
    expect(childAnnouncementWrite.status).toBe(403);

    // Parent edits & deletes announcement
    await denizPage.locator('[data-testid="bulletin-announcement"]').first().getByRole('button', { name: /^edit$/i }).click();
    await denizPage.getByLabel('Title').fill('Family Pizza Saturday');
    await denizPage.getByRole('button', { name: /save|publish/i }).first().click();
    await expect(mertPage.getByText('Family Pizza Saturday').first()).toBeVisible({ timeout: 15_000 });
    denizPage.once('dialog', d => d.accept());
    await denizPage.locator('[data-testid="bulletin-announcement"]').first().getByRole('button', { name: /^delete$/i }).click();
    await expect.poll(async () => (await fsList(`families/${fam.famId}/announcements`)).length, { timeout: 15_000 }).toBe(0);

    // ---------------- DAYS 22-30: UI reversals (wallet deposit + behaviour bonus + redemption) ----------------
    const reverseFromHistory = async (rowMatch: RegExp, reason: string) => {
      await denizPage.goto('/history', { waitUntil: 'domcontentloaded' });
      const row = denizPage.getByTestId('history-list').getByRole('button', { name: rowMatch }).first();
      await expect(row).toBeVisible({ timeout: 15_000 });
      await row.click();
      const sheet = denizPage.getByRole('dialog', { name: /transaction details/i });
      await sheet.getByRole('button', { name: /undo|refund|reverse/i }).first().click();
      const rm = denizPage.getByRole('dialog').filter({ has: denizPage.locator('textarea') }).first();
      await rm.locator('textarea').fill(reason);
      await rm.getByRole('button', { name: /undo|refund|reverse|confirm/i }).last().click();
      await expect(rm).toBeHidden({ timeout: 15_000 });
    };
    await reverseFromHistory(/P3 Allowance/i, 'Phase 3 allowance reversal');
    ledger.efeWallet -= 1000;
    await reverseFromHistory(/Movie Night P3/i, 'Phase 3 reward refund');
    ledger.efePts += 40;

    // Reverse behaviour bonus (+10 -> -10) from /family/:efeId Behaviour History (BUG-023)
    await denizPage.goto(`/family/${fam.efe.uid}`, { waitUntil: 'domcontentloaded' });
    const behCard = denizPage.locator('section').filter({ hasText: /P3 Kindness Bonus/i }).locator('div').filter({ hasText: /P3 Kindness Bonus/i }).filter({ has: denizPage.getByRole('button', { name: /undo|reverse|refund/i }) }).last();
    await expect(behCard).toBeVisible({ timeout: 15_000 });
    await behCard.getByRole('button', { name: /undo|reverse|refund/i }).first().click();
    const behRm = denizPage.getByRole('dialog').filter({ has: denizPage.locator('textarea') }).first();
    await behRm.locator('textarea').fill('Phase 3 behaviour reversal');
    await behRm.getByRole('button', { name: /undo|refund|reverse|confirm/i }).last().click();
    await expect(behRm).toBeHidden({ timeout: 15_000 });
    ledger.efePts -= 10;

    // Settings language toggle EN -> TR -> EN persists across reload
    await denizPage.goto('/settings', { waitUntil: 'domcontentloaded' });
    const trBtn = denizPage.getByRole('button', { name: /türkçe/i }).first();
    if (await trBtn.isVisible().catch(() => false)) {
      await trBtn.click();
      await expect.poll(async () => (await fsGet(`users/${fam.deniz.uid}`))?.language, { timeout: 10_000 }).toBe('tr');
      await denizPage.reload({ waitUntil: 'domcontentloaded' });
      await expect.poll(async () => denizPage.evaluate(() => document.documentElement.lang || localStorage.getItem('i18nextLng')), { timeout: 10_000 }).toMatch(/tr/i);
      const enBtn = denizPage.getByRole('button', { name: /english/i }).first();
      await enBtn.click();
      await expect.poll(async () => (await fsGet(`users/${fam.deniz.uid}`))?.language, { timeout: 10_000 }).toBe('en');
    }

    // Cross-family control check
    const crossRead = await fsGetAsUser(`families/${fam.famId}/wallets/${fam.efe.uid}`, famC.owner.idToken);
    expect(crossRead.status).toBe(403);

    // ---------------- FINAL INDEPENDENT RECONCILIATION ----------------
    await expect.poll(async () => (await fsGet(`users/${fam.efe.uid}`))?.rewardPoints, { timeout: 15_000 }).toBe(ledger.efePts);
    await expect.poll(async () => (await fsGet(`families/${fam.famId}/wallets/${fam.efe.uid}`))?.balance, { timeout: 15_000 }).toBe(ledger.efeWallet);
    const actual = {
      efePts: (await fsGet(`users/${fam.efe.uid}`))?.rewardPoints,
      adaPts: (await fsGet(`users/${fam.ada.uid}`))?.rewardPoints,
      canPts: (await fsGet(`users/${fam.can.uid}`))?.rewardPoints,
      efeWallet: (await fsGet(`families/${fam.famId}/wallets/${fam.efe.uid}`))?.balance,
      adaWallet: (await fsGet(`families/${fam.famId}/wallets/${fam.ada.uid}`))?.balance,
      canWallet: (await fsGet(`families/${fam.famId}/wallets/${fam.can.uid}`))?.balance,
      manualGoal: (await fsGet(`families/${fam.famId}/savings_goals/goal-manual-p3`))?.currentAmountPence,
      transferReqs: (await fsList(`families/${fam.famId}/transfer_requests`)).length,
      reversals: (await fsList(`families/${fam.famId}/reversals`)).length,
      matchProposals: (await fsList(`families/${fam.famId}/savings_goals/goal-manual-p3/match_proposals`)).length,
      themePurchases: efePurchases.length,
    };
    expect(actual.efePts).toBe(ledger.efePts);
    expect(actual.adaPts).toBe(ledger.adaPts);
    expect(actual.canPts).toBe(ledger.canPts);
    expect(actual.efeWallet).toBe(ledger.efeWallet);
    expect(actual.adaWallet).toBe(ledger.adaWallet);
    expect(actual.canWallet).toBe(ledger.canWallet);
    expect(actual.manualGoal).toBe(ledger.manualGoal);
    expect(actual.transferReqs).toBe(1);
    expect(actual.reversals).toBe(3);
    expect(actual.matchProposals).toBe(2);
    expect(actual.themePurchases).toBe(1);

    // Confirm zero duplicates & Family C untouched
    expect((await fsGet(`families/${famC.famId}/wallets/${famC.child.uid}`))?.balance).toBe(9900);

    evidence.tests['P3-2_multiDevice_30day_reconciliation'] = {
      status: 'PASS',
      familyAId: fam.famId,
      familyCId: famC.famId,
      expectedLedger: ledger,
      actualFirestore: actual,
      manualMatchChildSelfApproveStatus: childSelfApprove.status,
      bulletinChildCreateStatus: childAnnouncementWrite.status,
      crossFamilyStatus: crossRead.status,
      discrepancies: 0,
    };

    await Promise.all([denizCtx.close(), mertCtx.close(), efeCtx.close(), adaCtx.close(), canCtx.close()]);
  });

  test('P3-3: Offline recovery, multi-viewport EN/TR Light/Dark UX sweep & 5-run Family B (5k+ docs) perf', async ({ browser }) => {
    test.setTimeout(240_000);
    const runId = Date.now();
    const famB = await seedEstablishedFamilyB(runId);

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB' });
    const page = await ctx.newPage();
    await uiSignIn(page, famB.ownerEmail);

    // 5-run warm SPA timings on Family B (5,000+ docs) for /history and /family
    const historyWarmMs: number[] = [];
    for (let i = 0; i < 5; i++) {
      await page.locator('header a[href="/"]').first().click();
      await page.waitForURL(u => u.pathname === '/');
      const t0 = Date.now();
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByTestId('more-history').click();
      await page.locator('[data-testid="history-list"]').waitFor({ state: 'visible', timeout: 15_000 });
      historyWarmMs.push(Date.now() - t0);
    }

    // Offline recovery check (no blank screen, no logout)
    await ctx.setOffline(true);
    await page.waitForTimeout(300);
    await ctx.setOffline(false);
    await page.goto('/family', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /family/i }).first()).toBeVisible({ timeout: 15_000 });

    // Multi-viewport overflow check + screenshots (Light/Dark, EN/TR)
    const viewports = [
      { w: 320, h: 568 }, { w: 375, h: 667 }, { w: 390, h: 844 }, { w: 393, h: 852 },
      { w: 430, h: 932 }, { w: 768, h: 1024 }, { w: 1440, h: 900 }, { w: 1920, h: 1080 },
    ];
    const overflows: string[] = [];
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      for (const route of ['/', '/family', '/history']) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        if (m.sw > m.iw + 1) overflows.push(`${vp.w}x${vp.h} ${route}: ${m.sw}>${m.iw}`);
      }
    }
    expect(overflows, `Viewport overflows detected: ${overflows.join('; ')}`).toEqual([]);

    // Capture Dark mode /family bulletin screenshot + 320px Turkish home screenshot
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => localStorage.setItem('queki:appearance', 'dark'));
    await page.goto('/family', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await shot(page, 'phase3-family-bulletin-dark');

    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => {
      localStorage.setItem('queki:appearance', 'light');
      localStorage.setItem('i18nextLng', 'tr');
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await shot(page, 'phase3-home-tr-320px');

    evidence.tests['P3-3_recovery_ux_perf_large'] = {
      status: 'PASS',
      familyBDocs: famB.totalDocs,
      historyWarmRunsMs: historyWarmMs,
      historyWarmMedianMs: median(historyWarmMs),
      historyWarmWorstMs: Math.max(...historyWarmMs),
      overflowsCount: overflows.length,
    };

    await ctx.close();
  });
});
