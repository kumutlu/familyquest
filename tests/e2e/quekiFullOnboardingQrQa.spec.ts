import { test, expect, chromium, webkit, type Page, type BrowserContext } from '@playwright/test';
import jsQR from 'jsqr';
import { mkdirSync } from 'fs';
import { join } from 'path';

const PROJECT_ID = 'familyquest-beta-402cb';
const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const FIRESTORE_EMULATOR = 'http://127.0.0.1:8080';
const FUNCTIONS_EMULATOR = 'http://127.0.0.1:5001';
const BASE_URL = process.env.QUEKI_E2E_BASE_URL || 'http://localhost:5174';
const SCREENSHOT_DIR = '/Users/kemal/.gemini/antigravity/brain/117bce74-b0c2-4de4-a237-f230ccc93142/qa-screenshots';
const FS_DOCS_BASE = `${FIRESTORE_EMULATOR}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const OWNER_HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

mkdirSync(SCREENSHOT_DIR, { recursive: true });

function fromFsValue(v: any): any {
  if (!v || typeof v !== 'object') return v;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsValue);
  if ('mapValue' in v) {
    const out: Record<string, any> = {};
    for (const [k, val] of Object.entries(v.mapValue.fields || {})) out[k] = fromFsValue(val);
    return out;
  }
  return v;
}

function toFsValue(v: any): any {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFsValue) } };
  if (typeof v === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, val] of Object.entries(v)) {
      if (val !== undefined) fields[k] = toFsValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function fromFsDoc(doc: any): { id: string; data: Record<string, any> } {
  const id = String(doc.name).split('/').pop() || '';
  const data: Record<string, any> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) data[k] = fromFsValue(v);
  return { id, data };
}

async function fsGet(path: string): Promise<{ exists: boolean; id: string; data: Record<string, any> | undefined }> {
  const res = await fetch(`${FS_DOCS_BASE}/${path}`, { headers: OWNER_HEADERS });
  if (res.status === 404) return { exists: false, id: path.split('/').pop() || '', data: undefined };
  if (!res.ok) throw new Error(`Firestore GET ${path} failed: ${res.status}`);
  const parsed = fromFsDoc(await res.json());
  return { exists: true, ...parsed };
}

async function fsSet(path: string, data: Record<string, any>): Promise<void> {
  const fields = toFsValue(data).mapValue.fields;
  const res = await fetch(`${FS_DOCS_BASE}/${path}`, {
    method: 'PATCH',
    headers: OWNER_HEADERS,
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`Firestore SET ${path} failed: ${res.status} ${await res.text()}`);
}

async function fsUpdate(path: string, data: Record<string, any>): Promise<void> {
  const fields = toFsValue(data).mapValue.fields;
  const mask = Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const res = await fetch(`${FS_DOCS_BASE}/${path}?${mask}`, {
    method: 'PATCH',
    headers: OWNER_HEADERS,
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`Firestore UPDATE ${path} failed: ${res.status} ${await res.text()}`);
}

async function fsQueryEq(collectionPath: string, filters: Array<[string, any]>): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const parts = collectionPath.split('/');
  const collectionId = parts.pop()!;
  const parent = parts.length ? `${FS_DOCS_BASE}/${parts.join('/')}` : FS_DOCS_BASE;
  const structuredQuery: any = {
    from: [{ collectionId }],
  };
  if (filters.length === 1) {
    structuredQuery.where = {
      fieldFilter: { field: { fieldPath: filters[0][0] }, op: 'EQUAL', value: toFsValue(filters[0][1]) },
    };
  } else if (filters.length > 1) {
    structuredQuery.where = {
      compositeFilter: {
        op: 'AND',
        filters: filters.map(([fieldPath, val]) => ({
          fieldFilter: { field: { fieldPath }, op: 'EQUAL', value: toFsValue(val) },
        })),
      },
    };
  }
  const res = await fetch(`${parent}:runQuery`, {
    method: 'POST',
    headers: OWNER_HEADERS,
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) throw new Error(`Firestore QUERY ${collectionPath} failed: ${res.status} ${await res.text()}`);
  const rows = (await res.json()) as any[];
  return rows.filter((r) => r.document).map((r) => fromFsDoc(r.document));
}

async function fsList(collectionPath: string): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const res = await fetch(`${FS_DOCS_BASE}/${collectionPath}`, { headers: OWNER_HEADERS });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Firestore LIST ${collectionPath} failed: ${res.status}`);
  const body = await res.json();
  return (body.documents || []).map(fromFsDoc);
}

async function authCreateUser(email: string, password: string, emailVerified = true): Promise<{ uid: string }> {
  const res = await fetch(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Auth createUser failed: ${body?.error?.message || res.status}`);
  if (emailVerified) {
    await fetch(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`, {
      method: 'POST',
      headers: OWNER_HEADERS,
      body: JSON.stringify({ localId: body.localId, emailVerified: true }),
    });
  }
  return { uid: body.localId };
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: join(SCREENSHOT_DIR, `${name}.png`), fullPage: false });
}

async function fetchEmulatorOobCodes() {
  const res = await fetch(`${AUTH_EMULATOR}/emulator/v1/projects/${PROJECT_ID}/oobCodes`);
  const json = await res.json();
  return (json.oobCodes || []) as Array<{ email: string; requestType: string; oobCode: string; oobLink: string }>;
}

async function callCallable(name: string, data: Record<string, unknown>, idToken?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${FUNCTIONS_EMULATOR}/${PROJECT_ID}/europe-west1/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data }),
  });
  const body = await res.json();
  return { ok: res.ok, status: res.status, body };
}

async function signInRest(email: string, password: string) {
  const res = await fetch(
    `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const body = await res.json();
  if (!res.ok) throw new Error(`REST sign-in failed: ${body?.error?.message || res.status}`);
  return body as { idToken: string; localId: string; refreshToken: string };
}

async function verifyNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function readQrFromSvgElement(page: Page): Promise<{ decoded: string; pngBase64: string }> {
  const svg = page.locator('[data-testid="qr-code-container"] svg').first();
  await expect(svg).toBeVisible({ timeout: 10000 });
  const pngBuffer = await svg.screenshot({ type: 'png' });

  // Decode PNG using an offscreen canvas inside the page with real jsQR
  const pngBase64 = pngBuffer.toString('base64');
  const decoded = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('QR image load failed'));
    });
    const pad = 20;
    const canvas = document.createElement('canvas');
    canvas.width = img.width + pad * 2;
    canvas.height = img.height + pad * 2;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, pad, pad);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { data: Array.from(data.data), width: data.width, height: data.height };
  }, pngBase64);

  const result = jsQR(new Uint8ClampedArray(decoded.data), decoded.width, decoded.height);
  expect(result, 'Rendered QR SVG must decode cleanly via jsQR').not.toBeNull();
  return { decoded: result!.data, pngBase64 };
}

async function installVirtualCameraWithQr(page: Page, pngBase64: string) {
  await page.addInitScript((b64) => {
    (window as any).__qaCameraState = { constraints: null, tracksStopped: false, trackStates: [] as string[] };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async (constraints: MediaStreamConstraints) => {
          (window as any).__qaCameraState.constraints = constraints;
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('virtual camera QR load failed'));
          });
          const canvas = document.createElement('canvas');
          canvas.width = 480;
          canvas.height = 480;
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, 480, 480);
          ctx.drawImage(img, 40, 40, 400, 400);
          const stream = (canvas as any).captureStream(10) as MediaStream;
          // Continuously redraw so captureStream emits live frames in headless Chromium
          const timer = setInterval(() => {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, 480, 480);
            ctx.drawImage(img, 40, 40, 400, 400);
          }, 150);
          for (const track of stream.getTracks()) {
            const origStop = track.stop.bind(track);
            track.stop = () => {
              clearInterval(timer);
              (window as any).__qaCameraState.tracksStopped = true;
              origStop();
              (window as any).__qaCameraState.trackStates.push(track.readyState);
            };
          }
          return stream;
        },
      },
    });
  }, pngBase64);
}

test.describe('Queki Full Onboarding & Child Device QR Pairing QA Suite', () => {
  test.setTimeout(240_000);
  test.use({ actionTimeout: 15_000 });

  test('End-to-end Deniz family onboarding, real multi-device QR pairing, security, deletion/archive, functional flows, i18n/themes/viewports', async ({ browserName }) => {
    // Only run the full 4-browser matrix once (under Chromium project); WebKit gets its own dedicated verification test below.
    test.skip(browserName !== 'chromium', 'Full 4-device matrix runs under Chromium project using explicit Chromium + WebKit instances');

    const runId = Date.now();
    const denizEmail = `deniz-qa-${runId}@example.com`;
    const initialPassword = 'DenizInitial!123';
    const newPassword = 'DenizReset!456';
    const secretLeakCandidates = new Set<string>();
    const capturedConsoleLogs: string[] = [];

    const attachLogSpy = (page: Page, device: string) => {
      page.on('console', (msg) => {
        capturedConsoleLogs.push(`[${device}:${msg.type()}] ${msg.text()}`);
      });
      page.on('pageerror', (err) => {
        capturedConsoleLogs.push(`[${device}:pageerror] ${err.message}`);
      });
    };

    // Launch isolated Desktop Chrome, Mobile Safari (WebKit), Mobile Chrome, and Third-Party contexts
    const chromeBrowser = await chromium.launch();
    const webkitBrowser = await webkit.launch();

    const parentCtx: BrowserContext = await chromeBrowser.newContext({ viewport: { width: 1280, height: 800 } });
    const efeCtx: BrowserContext = await webkitBrowser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    });
    const adaCtx: BrowserContext = await chromeBrowser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36',
    });
    const attackerCtx: BrowserContext = await chromeBrowser.newContext({ viewport: { width: 390, height: 844 } });

    const parentPage = await parentCtx.newPage();
    parentPage.setDefaultTimeout(20_000);
    attachLogSpy(parentPage, 'DeviceA-Parent');

    try {
      // ================================================================
      // SECTION 2: PARENT REGISTRATION, VERIFICATION, PASSWORD RESET,
      //            ONBOARDING WITH MANUAL EFE & ADA CREATION
      // ================================================================
      await parentPage.goto(BASE_URL);
      await expect(parentPage.getByRole('heading', { name: /small wins\. big habits\./i })).toBeVisible({ timeout: 20000 });

      // Check all onboarding illustrations load cleanly
      const imgsLoaded = await parentPage.evaluate(() =>
        Array.from(document.querySelectorAll('img')).every((img) => img.complete && img.naturalWidth > 0),
      );
      expect(imgsLoaded, 'Landing onboarding illustrations must load').toBe(true);
      await shot(parentPage, '01-onboarding-landing');

      await parentPage.getByRole('button', { name: /set up your family/i }).click();

      // S2: Parent name Deniz
      await expect(parentPage.getByRole('heading', { name: /what should we call you/i })).toBeVisible();
      await parentPage.getByLabel(/your first name/i).fill('Deniz');
      await parentPage.getByRole('button', { name: /^continue$/i }).click();

      // S3: Role Mother (Mum) + verify Grandparent fits cleanly in EN
      await expect(parentPage.getByRole('heading', { name: /and you're the/i })).toBeVisible();
      await verifyNoHorizontalOverflow(parentPage, 'S3-EN-1280');
      await parentPage.getByRole('radio', { name: /mum/i }).click();
      await parentPage.getByRole('button', { name: /^continue$/i }).click();

      // S6: Family Name Deniz Family
      await expect(parentPage.getByRole('heading', { name: /every family needs a name/i })).toBeVisible({ timeout: 10000 });
      await parentPage.getByLabel(/family name/i).fill('Deniz Family');
      await parentPage.getByRole('button', { name: /^continue$/i }).click();

      // S7: Signup with email
      await expect(parentPage.getByRole('heading', { name: /your family is ready/i })).toBeVisible();
      await parentPage.getByRole('button', { name: /continue with email/i }).click();

      await expect(parentPage).toHaveURL(/\/signup/, { timeout: 15000 });
      await expect(parentPage.getByLabel(/display name/i)).toHaveValue('Deniz');
      await parentPage.locator('input[type="email"]').fill(denizEmail);
      await parentPage.locator('input[type="password"]').fill(initialPassword);
      await parentPage.getByRole('button', { name: /sign up/i }).click();

      // Email verification via emulator OOB code (poll briefly because AuthRoutingGate redirects while sendEmailVerification completes)
      await expect(parentPage).toHaveURL(/\/verify-email$/, { timeout: 20000 });
      let verifyCode: { email: string; requestType: string; oobCode: string; oobLink: string } | undefined;
      await expect.poll(async () => {
        const codes = await fetchEmulatorOobCodes();
        verifyCode = codes.filter((c) => c.email === denizEmail && c.requestType === 'VERIFY_EMAIL').pop();
        return Boolean(verifyCode);
      }, { timeout: 10000, message: 'Verification email OOB code must be generated in Auth emulator' }).toBe(true);

      // Apply verification via emulator REST API (real email verification transition)
      const verifyRes = await fetch(
        `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:update?key=fake-api-key`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oobCode: verifyCode!.oobCode }),
        },
      );
      expect(verifyRes.ok, 'Emulator email verification must succeed').toBe(true);

      await parentPage.getByRole('button', { name: /i've verified my email/i }).click();

      // P1: Family composition — create Efe and Ada manually (no email/username/password!)
      await expect(parentPage).toHaveURL(/\/onboarding\?mode=create$/, { timeout: 20000 });
      await expect(parentPage.getByRole('heading', { name: /your family is taking shape/i })).toBeVisible({ timeout: 20000 });
      await expect(parentPage.getByText('Deniz')).toBeVisible();

      // Add Efe
      await parentPage.getByRole('button', { name: /add a child/i }).click();
      const childInput = parentPage.getByLabel(/child's first name/i);
      await childInput.fill('Efe');
      await parentPage.getByRole('button', { name: /add a child/i }).last().click();
      await expect(parentPage.getByText('Efe')).toBeVisible({ timeout: 15000 });

      // Add Ada
      await parentPage.getByRole('button', { name: /add another child/i }).click();
      const childInput2 = parentPage.getByLabel(/child's first name/i);
      await childInput2.fill('Ada');
      await parentPage.getByRole('button', { name: /add another child/i }).last().click();
      await expect(parentPage.getByText('Ada')).toBeVisible({ timeout: 15000 });
      await shot(parentPage, '02-onboarding-p1-efe-ada');

      // Continue to finish onboarding
      await parentPage.getByRole('button', { name: /^continue$/i }).click();
      await expect(parentPage).toHaveURL(/\/$|\/#?$/, { timeout: 15000 });
      await expect(parentPage.getByText('Deniz').first()).toBeVisible({ timeout: 15000 });

      // Refresh & back-navigation guard: must stay on dashboard and NEVER re-enter onboarding
      await parentPage.reload();
      await expect(parentPage).toHaveURL(/\/$|\/#?$/, { timeout: 15000 });
      await parentPage.goto(`${BASE_URL}/onboarding`);
      await expect(parentPage).toHaveURL(/\/$|\/#?$/, { timeout: 15000 });

      // Verify exact Firestore state: 1 family, Deniz owner, Efe & Ada managed children, NO duplicate profiles/wallets
      const denizSession = await signInRest(denizEmail, initialPassword);
      const denizUserSnap = await fsGet(`users/${denizSession.localId}`);
      const familyId = denizUserSnap.data!.familyId as string;
      expect(familyId).toBeTruthy();

      const famChildren = await fsQueryEq('users', [['familyId', familyId], ['role', 'child']]);
      expect(famChildren.length).toBe(2);
      const efeDoc = famChildren.find((d) => d.data.displayName === 'Efe')!;
      const adaDoc = famChildren.find((d) => d.data.displayName === 'Ada')!;
      expect(efeDoc).toBeTruthy();
      expect(adaDoc).toBeTruthy();
      const efeId = efeDoc.id;
      const adaId = adaDoc.id;
      expect(efeDoc.data.authUid).toBeFalsy();
      expect(adaDoc.data.authUid).toBeFalsy();
      expect(efeDoc.data.isManaged).toBe(true);
      expect(adaDoc.data.isManaged).toBe(true);

      const efeWalletBefore = (await fsGet(`families/${familyId}/wallets/${efeId}`)).data ?? { balance: 0 };
      const efePointsBefore = Number(efeDoc.data.rewardPoints ?? 0);
      const adaPointsBefore = Number(adaDoc.data.rewardPoints ?? 0);
      const walletsCountBefore = (await fsList(`families/${familyId}/wallets`)).length;

      // Password reset flow & login with new password
      await parentPage.locator('button[aria-label="Profile menu"]').click();
      await parentPage.locator('[role="menuitem"]', { hasText: /sign out/i }).click();
      await expect(parentPage).toHaveURL(/\/login/, { timeout: 15000 });
      await parentPage.getByRole('button', { name: /forgot password/i }).click();
      await parentPage.locator('input[type="email"]').last().fill(denizEmail);
      await parentPage.getByRole('button', { name: /send reset link/i }).click();
      await expect(parentPage.getByRole('status')).toBeVisible({ timeout: 10000 });

      let resetOob: { email: string; requestType: string; oobCode: string; oobLink: string } | undefined;
      await expect.poll(async () => {
        const codes = await fetchEmulatorOobCodes();
        resetOob = codes.filter((c) => c.email === denizEmail && c.requestType === 'PASSWORD_RESET').pop();
        return Boolean(resetOob);
      }, { timeout: 10000, message: 'Password reset OOB code must exist in Auth emulator' }).toBe(true);
      const confirmReset = await fetch(
        `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=fake-api-key`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oobCode: resetOob!.oobCode, newPassword }),
        },
      );
      expect(confirmReset.ok, 'Password reset confirmation must succeed').toBe(true);

      await parentPage.getByRole('button', { name: /back to sign in/i }).click();
      await parentPage.locator('input[type="email"]').fill(denizEmail);
      await parentPage.locator('input[type="password"]').fill(newPassword);
      await parentPage.locator('button[type="submit"]').click();
      await expect(parentPage).toHaveURL(/\/$|\/#?$/, { timeout: 15000 });

      // ================================================================
      // SECTION 3: EXISTING CHILD QR GENERATION (BOTH PATHS) & ISOLATION
      // ================================================================
      // Path 1: Settings -> Family -> Members -> Efe -> Connect personal device
      await parentPage.goto(`${BASE_URL}/settings?familySection=members#family-section`);
      await expect(parentPage.getByText('Efe').first()).toBeVisible({ timeout: 15000 });
      const settingsConnectButtons = parentPage.getByRole('button', { name: /connect personal device/i });
      expect(await settingsConnectButtons.count()).toBeGreaterThanOrEqual(2);

      // Path 2: Family -> Efe -> Connect personal device
      await parentPage.goto(`${BASE_URL}/family`);
      await parentPage.getByRole('button', { name: /View Efe/i }).first().click();
      await parentPage.getByRole('button', { name: /Manage Member|Manage child/i }).first().click();
      await parentPage.getByTestId('connect-child-device-button').click();
      await expect(parentPage.getByTestId('copy-join-link-button')).toBeVisible({ timeout: 10000 });

      const efeQr1 = await readQrFromSvgElement(parentPage);
      const efeUrl1 = new URL(efeQr1.decoded);
      const efeToken1 = efeUrl1.searchParams.get('token')!;
      expect(efeToken1).toMatch(/^[a-f0-9]{64}$/);
      expect(efeQr1.decoded).not.toContain(familyId);
      expect(efeQr1.decoded).not.toContain(efeId);
      expect(efeQr1.decoded).not.toContain('password');
      secretLeakCandidates.add(efeToken1);
      await expect(parentPage.getByText(/Expires in:\s*1[45]:/)).toBeVisible();
      await shot(parentPage, '03-parent-qr-modal-efe');

      // Generate Ada's QR and confirm Efe's QR is NOT invalidated
      await parentPage.goto(`${BASE_URL}/family`);
      await parentPage.getByRole('button', { name: /View Ada/i }).first().click();
      await parentPage.getByRole('button', { name: /Manage Member|Manage child/i }).first().click();
      await parentPage.getByTestId('connect-child-device-button').click();
      await expect(parentPage.getByTestId('copy-join-link-button')).toBeVisible({ timeout: 10000 });
      const adaQr = await readQrFromSvgElement(parentPage);
      const adaToken = new URL(adaQr.decoded).searchParams.get('token')!;
      secretLeakCandidates.add(adaToken);

      const efeStillValid = await callCallable('scanChildQrToken', { token: efeToken1 });
      expect(efeStillValid.ok, "Generating Ada's QR must NOT invalidate Efe's QR").toBe(true);

      // Refresh Efe's QR and confirm previous QR is revoked
      await parentPage.goto(`${BASE_URL}/family`);
      await parentPage.getByRole('button', { name: /View Efe/i }).first().click();
      await parentPage.getByRole('button', { name: /Manage Member|Manage child/i }).first().click();
      await parentPage.getByTestId('connect-child-device-button').click();
      await expect(parentPage.getByTestId('copy-join-link-button')).toBeVisible({ timeout: 10000 });
      const efeQr2 = await readQrFromSvgElement(parentPage);
      const efeToken2 = new URL(efeQr2.decoded).searchParams.get('token')!;
      secretLeakCandidates.add(efeToken2);
      expect(efeToken2).not.toBe(efeToken1);

      const oldRevoked = await callCallable('scanChildQrToken', { token: efeToken1 });
      expect(oldRevoked.ok).toBe(false);
      expect(JSON.stringify(oldRevoked.body)).toContain('QR_REVOKED');

      // Keep parent on Dashboard (NO QR modal open) to prove global in-app approval prompt fires immediately without reload!
      await parentPage.goto(`${BASE_URL}/`);
      await expect(parentPage.getByText('Deniz').first()).toBeVisible({ timeout: 15000 });

      // ================================================================
      // SECTION 4: REAL IN-APP QR IMAGE DECODING (CAMERA STREAM + DENIAL)
      // ================================================================
      const camPage = await attackerCtx.newPage();
      attachLogSpy(camPage, 'CameraDecodeTest');
      await installVirtualCameraWithQr(camPage, efeQr2.pngBase64);
      await camPage.goto(`${BASE_URL}/join-family`);
      await camPage.getByRole('link', { name: /scan a qr code/i }).click();
      await expect(camPage).toHaveURL(/\/join-qr/);

      // Verify PWA manifest is present and installable
      const manifestResp = await camPage.request.get(`${BASE_URL}/manifest.webmanifest`);
      expect(manifestResp.status()).toBe(200);

      // Start camera and let real jsQR decode the actual rendered QR PNG from <canvas>.captureStream()
      await camPage.getByTestId('toggle-camera-scan-button').click();
      await expect(camPage.getByText('Waiting for Parent Approval')).toBeVisible({ timeout: 15000 });

      const camState = await camPage.evaluate(() => (window as any).__qaCameraState);
      expect(camState.constraints?.video?.facingMode?.ideal).toBe('environment');
      expect(camState.tracksStopped, 'Camera stream tracks must be stopped immediately after scan').toBe(true);

      // Extract request handle created by the camera scan to test pre-approval security and clean it up
      const camHandleRaw = await camPage.evaluate(() => localStorage.getItem('queki.childQrJoinRequest'));
      const camHandle = JSON.parse(camHandleRaw!);
      secretLeakCandidates.add(camHandle.requestSecret);
      await shot(camPage, '04-child-waiting-approval');

      // ================================================================
      // SECTION 5: MANDATORY PARENT APPROVAL & PRE-APPROVAL SECURITY
      // ================================================================
      // Child device MUST NOT be authenticated or receive custom token before approval
      const preAuthExchange = await callCallable('exchangeApprovedChildQrRequest', camHandle);
      expect(preAuthExchange.ok).toBe(false);
      expect(JSON.stringify(preAuthExchange.body)).toContain('REQUEST_NOT_APPROVED');

      // Parent IMMEDIATELY sees non-blocking global approval prompt WITHOUT reload
      const prompt = parentPage.getByTestId('global-child-pairing-prompt');
      await expect(prompt).toBeVisible({ timeout: 15000 });
      const expectedCode = camHandle.requestId.slice(-6).toUpperCase();
      await expect(prompt).toContainText(expectedCode);
      await expect(camPage.getByTestId('pairing-check-code')).toContainText(expectedCode);
      await shot(parentPage, '05-parent-global-approval-prompt');

      // Verify Notification Center & Approval Center also show it
      const notifBtn = parentPage.getByRole('button', { name: /notification/i }).first();
      await notifBtn.click();
      await expect(parentPage.getByRole('button', { name: /wants to connect a device/i }).first()).toBeVisible({ timeout: 10000 });
      await parentPage.keyboard.press('Escape');

      // Reject this first camera-decoded test request to verify Section 7 rejection!
      await parentPage.getByTestId('global-pairing-reject-button').click();
      await expect(camPage.getByText('Request Declined')).toBeVisible({ timeout: 15000 });
      const rejectedExchange = await callCallable('exchangeApprovedChildQrRequest', camHandle);
      expect(rejectedExchange.ok).toBe(false);
      await camPage.close();

      // ================================================================
      // SECTION 6: REAL TWO-DEVICE PAIRING FOR EFE (WEBKIT SAFARI)
      // ================================================================
      // Generate fresh QR for Efe
      await parentPage.goto(`${BASE_URL}/family`);
      await parentPage.getByRole('button', { name: /View Efe/i }).first().click();
      await parentPage.getByRole('button', { name: /Manage Member|Manage child/i }).first().click();
      await parentPage.getByTestId('connect-child-device-button').click();
      await expect(parentPage.getByTestId('copy-join-link-button')).toBeVisible({ timeout: 10000 });
      const efeQrFinal = await readQrFromSvgElement(parentPage);
      const efeTokenFinal = new URL(efeQrFinal.decoded).searchParams.get('token')!;
      secretLeakCandidates.add(efeTokenFinal);

      // Device B (WebKit Mobile Safari iPhone): open copied link directly (NO name re-entry!)
      // Also seed a stale pending local handle and verify fresh QR URL supersedes it without polling it.
      const efePage = await efeCtx.newPage();
      attachLogSpy(efePage, 'DeviceB-Efe-WebKit');
      let staleHandlePolled = false;
      await efePage.route('**/getChildQrJoinStatus', async (route) => {
        try {
          const post = route.request().postDataJSON?.();
          if (post?.data?.requestId === 'stale-qa-request-id') staleHandlePolled = true;
        } catch {
          /* ignore */
        }
        await route.continue();
      });
      await efePage.goto(`${BASE_URL}/login`);
      await efePage.evaluate(() => {
        localStorage.setItem('queki.childQrJoinRequest', JSON.stringify({
          requestId: 'stale-qa-request-id',
          requestSecret: 'stale-qa-secret',
        }));
      });
      await efePage.goto(efeQrFinal.decoded);
      expect(staleHandlePolled, 'Fresh QR URL must NOT poll stale pending local handle').toBe(false);
      await expect(efePage.getByTestId('submit-qr-token-button')).toBeEnabled({ timeout: 10000 });
      await efePage.getByTestId('submit-qr-token-button').click();
      await expect(efePage.getByText('Waiting for Parent Approval')).toBeVisible({ timeout: 15000 });

      // Simulate one interrupted network poll — waiting state must recover cleanly without clearing handle
      let injectedFailure = false;
      await efePage.route('**/getChildQrJoinStatus', async (route) => {
        if (!injectedFailure) {
          injectedFailure = true;
          await route.abort('failed');
          return;
        }
        await route.continue();
      });
      await efePage.waitForTimeout(3000);
      await expect(efePage.getByText('Waiting for Parent Approval')).toBeVisible({ timeout: 10000 });

      // Refresh while waiting restores request
      await efePage.reload();
      await expect(efePage.getByText('Waiting for Parent Approval')).toBeVisible({ timeout: 15000 });

      // Parent's live modal immediately transforms to "Allow this iPhone to access Efe's profile?"
      const livePrompt = parentPage.getByTestId('live-child-pairing-prompt');
      await expect(livePrompt).toBeVisible({ timeout: 15000 });
      await expect(livePrompt).toContainText(/Allow this iPhone to access Efe/i);
      await shot(parentPage, '06-parent-live-modal-efe-iphone');

      // Double-click Approve -> idempotent!
      const liveApprove = parentPage.getByTestId('live-pairing-approve-button');
      await liveApprove.dblclick();
      await expect(parentPage.getByText('Device approved.')).toBeVisible({ timeout: 15000 });

      // Efe auto signs in on WebKit Mobile Safari and lands on child dashboard
      await expect(efePage.getByText('Request Approved!')).toBeVisible({ timeout: 15000 });
      await expect(efePage.getByText('Efe').first()).toBeVisible({ timeout: 20000 });
      await shot(efePage, '07-efe-child-dashboard-webkit');

      // Verify persistence across reload & browser page close/reopen
      await efePage.reload();
      await expect(efePage.getByText('Efe').first()).toBeVisible({ timeout: 15000 });
      await efePage.close();
      const efeReopened = await efeCtx.newPage();
      attachLogSpy(efeReopened, 'DeviceB-Efe-Reopened');
      await efeReopened.goto(BASE_URL);
      await expect(efeReopened.getByText('Efe').first()).toBeVisible({ timeout: 15000 });

      // Verify Deniz remains signed in and Efe's original profileId & walletId are untouched (zero duplicates)
      const efeAfter = (await fsGet(`users/${efeId}`)).data!;
      expect(efeAfter.authUid).toBeTruthy();
      expect(efeAfter.rewardPoints).toBe(efePointsBefore);
      expect(efeAfter.displayName).toBe('Efe');
      const efeWalletAfter = (await fsGet(`families/${familyId}/wallets/${efeId}`)).data ?? { balance: 0 };
      expect(efeWalletAfter.balance).toBe(efeWalletBefore.balance);
      const childrenAfterEfe = await fsQueryEq('users', [['familyId', familyId], ['role', 'child']]);
      expect(childrenAfterEfe.length).toBe(2);
      const walletsAfterEfe = await fsList(`families/${familyId}/wallets`);
      expect(walletsAfterEfe.length).toBe(walletsCountBefore);

      // Repeat for Ada on Device C (Mobile Chrome Android) — also test displayName spoofing ("Efe")
      await parentPage.goto(`${BASE_URL}/family`);
      await parentPage.getByRole('button', { name: /View Ada/i }).first().click();
      await parentPage.getByRole('button', { name: /Manage Member|Manage child/i }).first().click();
      await parentPage.getByTestId('connect-child-device-button').click();
      await expect(parentPage.getByTestId('copy-join-link-button')).toBeVisible({ timeout: 10000 });
      const adaQrFinal = await readQrFromSvgElement(parentPage);
      const adaTokenFinal = new URL(adaQrFinal.decoded).searchParams.get('token')!;
      secretLeakCandidates.add(adaTokenFinal);

      // Simultaneous scan race: two requests race on Ada's token — exactly one wins
      const raceResults = await Promise.all([
        callCallable('submitChildQrJoinRequest', { token: adaTokenFinal, requesterDisplayName: 'Efe', requesterDeviceLabel: 'Android' }),
        callCallable('submitChildQrJoinRequest', { token: adaTokenFinal, requesterDisplayName: 'Spoofer', requesterDeviceLabel: 'Other' }),
      ]);
      const winners = raceResults.filter((r) => r.ok);
      const losers = raceResults.filter((r) => !r.ok);
      expect(winners.length, 'Exactly one concurrent scan must win').toBe(1);
      expect(losers.length, 'Second concurrent scan must fail atomically').toBe(1);
      const adaHandle = winners[0].body.result as { requestId: string; requestSecret: string };
      secretLeakCandidates.add(adaHandle.requestSecret);

      // Third-party device with wrong secret CANNOT exchange
      await parentPage.getByTestId('live-pairing-approve-button').click();
      await expect(parentPage.getByText('Device approved.')).toBeVisible({ timeout: 15000 });

      const wrongSecret = await callCallable('exchangeApprovedChildQrRequest', {
        requestId: adaHandle.requestId,
        requestSecret: '0'.repeat(64),
      });
      expect(wrongSecret.ok).toBe(false);

      // Even though "Efe" was submitted on Ada's QR, it MUST bind Ada and NOT alter Ada's displayName or Efe's profile
      const adaExchange = await callCallable('exchangeApprovedChildQrRequest', adaHandle);
      expect(adaExchange.ok).toBe(true);
      expect(adaExchange.body.result.childId).toBe(adaId);
      const adaAfter = (await fsGet(`users/${adaId}`)).data!;
      expect(adaAfter.displayName).toBe('Ada');
      expect(adaAfter.authUid).toBeTruthy();
      expect(adaAfter.rewardPoints).toBe(adaPointsBefore);

      // Sign Ada in on Device C (Mobile Chrome) and verify child restrictions
      const adaPage = await adaCtx.newPage();
      attachLogSpy(adaPage, 'DeviceC-Ada-MobileChrome');
      await adaPage.goto(`${BASE_URL}/join-qr`);
      await adaPage.evaluate((h) => {
        localStorage.setItem('queki.childQrJoinRequest', JSON.stringify(h));
      }, adaHandle);
      await adaPage.reload();
      await expect(adaPage.getByText('Ada').first()).toBeVisible({ timeout: 20000 });
      await expect(adaPage.getByText(/Approval Center/i)).toHaveCount(0);

      // ================================================================
      // SECTION 7: CROSS-FAMILY & CHILD SELF-APPROVAL DENIALS
      // ================================================================
      const denizToken = (await signInRest(denizEmail, newPassword)).idToken;
      const otherEmail = `other-parent-${runId}@example.com`;
      const otherUser = await authCreateUser(otherEmail, 'OtherPassword!123', true);
      await fsSet(`families/other-fam-${runId}`, { name: 'Other Family', currencyCode: 'GBP' });
      await fsSet(`users/${otherUser.uid}`, { id: otherUser.uid, familyId: `other-fam-${runId}`, role: 'owner', displayName: 'Other' });
      const otherToken = (await signInRest(otherEmail, 'OtherPassword!123')).idToken;

      const negQr = await callCallable('generateChildQrToken', { intent: 'existing_child_device_bind', targetChildId: efeId }, denizToken);
      expect(negQr.ok).toBe(true);
      const negSub = await callCallable('submitChildQrJoinRequest', { token: negQr.body.result.rawToken, requesterDisplayName: 'Test' });
      expect(negSub.ok).toBe(true);

      const crossApprove = await callCallable(
        'approveChildQrJoinRequest',
        { familyId, requestId: negSub.body.result.requestId, selectedManagedChildId: efeId },
        otherToken,
      );
      expect(crossApprove.ok).toBe(false);

      // Child cannot approve a pairing request
      const childCustomToken = adaExchange.body.result.customToken as string;
      const signInCustom = await fetch(
        `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: childCustomToken, returnSecureToken: true }) },
      );
      const childIdToken = (await signInCustom.json()).idToken;
      const childSelfApprove = await callCallable(
        'approveChildQrJoinRequest',
        { familyId, requestId: negSub.body.result.requestId, selectedManagedChildId: efeId },
        childIdToken,
      );
      expect(childSelfApprove.ok).toBe(false);

      // Expired QR & Expired Approval checks (via direct Firestore expiry timestamp)
      const expQr = await callCallable('generateChildQrToken', { intent: 'existing_child_device_bind', targetChildId: efeId }, denizToken);
      await fsUpdate(`families/${familyId}/child_qr_sessions/${expQr.body.result.qrSessionId}`, { expiresAtMs: Date.now() - 1000 });
      const expScan = await callCallable('scanChildQrToken', { token: expQr.body.result.rawToken });
      expect(expScan.ok).toBe(false);
      expect(JSON.stringify(expScan.body)).toContain('QR_EXPIRED');

      await fsUpdate(`families/${familyId}/child_qr_join_requests/${negSub.body.result.requestId}`, { expiresAtMs: Date.now() - 1000 });
      const expApprove = await callCallable(
        'approveChildQrJoinRequest',
        { familyId, requestId: negSub.body.result.requestId, selectedManagedChildId: efeId },
        denizToken,
      );
      expect(expApprove.ok).toBe(false);
      expect(JSON.stringify(expApprove.body)).toContain('REQUEST_EXPIRED');

      // Disabled child login cannot generate or connect via QR
      const efeLoginPath = `families/${familyId}/childLogins/${efeId}`;
      const efeLoginOriginal = (await fsGet(efeLoginPath)).data;
      await fsUpdate(efeLoginPath, { status: 'disabled', loginEnabled: false });
      const disabledQr = await callCallable('generateChildQrToken', { intent: 'existing_child_device_bind', targetChildId: efeId }, denizToken);
      expect(disabledQr.ok).toBe(false);
      expect(JSON.stringify(disabledQr.body)).toContain('CHILD_LOGIN_DISABLED');
      if (efeLoginOriginal) {
        await fsSet(efeLoginPath, efeLoginOriginal);
      }

      // ================================================================
      // SECTION 8: CHILD DELETION, ARCHIVE/RESTORE & TARGET_NOT_IN_FAMILY
      // ================================================================
      const tempChildId = `temp-child-${runId}`;
      await fsSet(`users/${tempChildId}`, {
        id: tempChildId,
        uid: tempChildId,
        familyId,
        role: 'child',
        isManaged: true,
        displayName: 'Test Child',
        rewardPoints: 0,
        lifetimeXP: 0,
      });
      await fsSet(`families/${familyId}/wallets/${tempChildId}`, { balance: 0 });

      const tempQr = await callCallable('generateChildQrToken', { intent: 'existing_child_device_bind', targetChildId: tempChildId }, denizToken);
      expect(tempQr.ok).toBe(true);
      const delRes = await callCallable('deleteChild', { childId: tempChildId, displayNameConfirmation: 'Test Child', clientReqId: `del-${runId}` }, denizToken);
      expect(delRes.ok).toBe(true);

      // Deleted child's QR is immediately rejected
      const tempQrAfterDel = await callCallable('scanChildQrToken', { token: tempQr.body.result.rawToken });
      expect(tempQrAfterDel.ok).toBe(false);

      // Archiving Ada removes her from active lists and blocks QR, preserving history; Restore brings her back
      const archRes = await callCallable('archiveMember', { targetUid: adaId, clientReqId: `arch-${runId}` }, denizToken);
      expect(archRes.ok).toBe(true);
      const adaArchivedQr = await callCallable('generateChildQrToken', { intent: 'existing_child_device_bind', targetChildId: adaId }, denizToken);
      expect(adaArchivedQr.ok).toBe(false);

      await parentPage.goto(`${BASE_URL}/tasks`);
      await expect(parentPage.getByText('Ada')).toHaveCount(0);

      const restoreRes = await callCallable('restoreMember', { targetUid: adaId, clientReqId: `rest-${runId}` }, denizToken);
      expect(restoreRes.ok).toBe(true);
      expect((await fsGet(`users/${adaId}`)).data?.rewardPoints).toBe(adaPointsBefore);

      // Re-calling archiveMember on deleted tempChildId returns TARGET_NOT_IN_FAMILY on backend
      const staleArch = await callCallable('archiveMember', { targetUid: tempChildId, clientReqId: `stale-${runId}` }, denizToken);
      expect(staleArch.ok).toBe(false);
      expect(JSON.stringify(staleArch.body)).toContain('TARGET_NOT_IN_FAMILY');

      // ================================================================
      // SECTION 9: FULL FAMILY FUNCTIONAL TEST (TASK -> APPROVE -> REWARD)
      // ================================================================
      const taskId = `task-qa-${runId}`;
      await fsSet(`families/${familyId}/tasks/${taskId}`, {
        id: taskId,
        title: 'Clean Room QA',
        pointsReward: 25,
        type: 'daily',
        assigneeId: efeId,
        requiresApproval: true,
        isActive: true,
      });

      const rewardId = `reward-qa-${runId}`;
      await fsSet(`families/${familyId}/rewards/${rewardId}`, {
        id: rewardId,
        title: 'Ice Cream QA',
        cost: 15,
        icon: 'Gift',
        isActive: true,
      });

      await efeReopened.goto(`${BASE_URL}/tasks`);
      await expect(efeReopened.getByRole('heading', { name: 'Clean Room QA' })).toBeVisible({ timeout: 15000 });
      await shot(efeReopened, '08-efe-tasks-mobile-webkit');

      // Efe submits task completion via real HoldToCompleteButton (keyboard Enter triggers completion cleanly)
      const holdBtn = efeReopened.getByTestId('hold-to-complete').first();
      await expect(holdBtn).toBeVisible({ timeout: 10000 });
      await holdBtn.focus();
      await holdBtn.press('Enter');

      // Wait for pending task completion doc in Firestore
      await expect.poll(async () => {
        const comps = await fsQueryEq(`families/${familyId}/task_completions`, [['taskId', taskId]]);
        return comps.length;
      }, { timeout: 15000, message: 'Pending task completion must be created in Firestore' }).toBe(1);

      // Deniz approves the task completion in /review
      await parentPage.goto(`${BASE_URL}/review`);
      await expect(parentPage.getByText('Clean Room QA').first()).toBeVisible({ timeout: 15000 });
      const approveTaskBtn = parentPage.getByRole('button', { name: /^approve$/i }).first();
      await expect(approveTaskBtn).toBeVisible({ timeout: 10000 });
      await approveTaskBtn.click();

      // Strictly verify Efe receives +25 points EXACTLY ONCE and Ada's points remain unchanged
      await expect.poll(async () => {
        const efeNow = (await fsGet(`users/${efeId}`)).data!;
        return Number(efeNow.rewardPoints ?? 0);
      }, { timeout: 15000, message: 'Efe must receive +25 points after parent approval' }).toBe(efePointsBefore + 25);
      const adaPostTask = (await fsGet(`users/${adaId}`)).data!;
      expect(Number(adaPostTask.rewardPoints ?? 0)).toBe(adaPointsBefore);

      // Efe redeems "Ice Cream QA" (cost: 15) on /rewards and verifies updated balance (efePointsBefore + 10)
      await efeReopened.goto(`${BASE_URL}/rewards`);
      await expect(efeReopened.getByText('Ice Cream QA')).toBeVisible({ timeout: 15000 });
      await efeReopened.getByText('Ice Cream QA').first().click();
      const redeemBtn = efeReopened.getByRole('button', { name: /get it|redeem|claim|get reward/i }).first();
      await expect(redeemBtn).toBeVisible({ timeout: 10000 });
      await redeemBtn.click();

      await expect.poll(async () => {
        const efeNow = (await fsGet(`users/${efeId}`)).data!;
        return Number(efeNow.rewardPoints ?? 0);
      }, { timeout: 15000, message: 'Efe balance must drop by 15 after redeeming Ice Cream QA' }).toBe(efePointsBefore + 10);

      const redemptions = await fsQueryEq(`families/${familyId}/redemptions`, [['rewardId', rewardId]]);
      expect(redemptions.length).toBe(1);
      expect(redemptions[0].data.userId).toBe(efeId);

      // Verify Wallet view loads cleanly for Efe
      await efeReopened.goto(`${BASE_URL}/wallet`);
      await expect(efeReopened.locator('main')).toBeVisible({ timeout: 15000 });

      // Child restrictions: Efe must NOT see parent Approval Center on /review
      await efeReopened.goto(`${BASE_URL}/review`);
      await expect(efeReopened.getByRole('button', { name: /^approve$/i })).toHaveCount(0);

      // Verify Efe logout works cleanly
      const efeProfileBtn = efeReopened.locator('button[aria-label="Profile menu"]');
      if (await efeProfileBtn.isVisible().catch(() => false)) {
        await efeProfileBtn.click();
        await efeReopened.locator('[role="menuitem"]', { hasText: /sign out/i }).click();
        await expect(efeReopened).toHaveURL(/\/(login|onboarding)/, { timeout: 15000 });
      }

      // Verify modal z-index: global pairing prompt sits strictly above open modals (z >= 70)
      await parentPage.goto(`${BASE_URL}/family`);
      const modalQr = await callCallable('generateChildQrToken', { intent: 'existing_child_device_bind', targetChildId: efeId }, denizToken);
      expect(modalQr.ok).toBe(true);
      await callCallable('submitChildQrJoinRequest', { token: modalQr.body.result.rawToken, requesterDisplayName: 'ZCheck', requesterDeviceLabel: 'Tablet' });
      const floatingPrompt = parentPage.getByTestId('global-child-pairing-prompt');
      await expect(floatingPrompt).toBeVisible({ timeout: 15000 });
      const promptZ = await floatingPrompt.evaluate((el) => Number(getComputedStyle(el).zIndex || '0'));
      expect(promptZ, 'Global child pairing prompt must stay above modals (z-index >= 70)').toBeGreaterThanOrEqual(70);
      await parentPage.getByTestId('global-pairing-reject-button').click();

      // Verify NO secret tokens leaked into console logs or errors
      const joinedLogs = capturedConsoleLogs.join('\n');
      for (const secret of secretLeakCandidates) {
        if (secret && secret.length >= 16) {
          expect(joinedLogs, 'Secret QR token or requestSecret must NEVER appear in console logs').not.toContain(secret);
        }
      }

      // ================================================================
      // SECTION 10: UX, EN/TR, LIGHT/DARK, RESPONSIVE VIEWPORT MATRIX
      // ================================================================
      const viewports = [
        { name: '320px', width: 320, height: 568 },
        { name: '375px', width: 375, height: 667 },
        { name: '390px', width: 390, height: 844 },
        { name: '430px', width: 430, height: 932 },
        { name: 'tablet-768', width: 768, height: 1024 },
        { name: 'desktop-1280', width: 1280, height: 800 },
      ];

      const uxCtx = await chromeBrowser.newContext({
        viewport: { width: 320, height: 568 },
        locale: 'tr-TR',
      });
      const uxPage = await uxCtx.newPage();

      // Test Turkish + Dark mode + 320px on Join QR screen
      await uxPage.addInitScript(() => {
        localStorage.setItem('queki:appearance', 'dark');
      });
      await uxPage.goto(`${BASE_URL}/join-qr`);
      await expect(uxPage.getByTestId('toggle-camera-scan-button')).toBeVisible({ timeout: 15000 });
      await expect(uxPage.getByTestId('toggle-camera-scan-button')).toContainText(/QR kodu tara/i, { timeout: 10000 });
      for (const vp of viewports) {
        await uxPage.setViewportSize({ width: vp.width, height: vp.height });
        await verifyNoHorizontalOverflow(uxPage, `join-qr-tr-dark-${vp.name}`);
      }
      await uxPage.setViewportSize({ width: 320, height: 568 });
      await shot(uxPage, '09-join-qr-tr-dark-320px');

      // Test Turkish + Light mode + 320px on Onboarding S3 (Büyükanne / Büyükbaba)
      await uxPage.evaluate(() => {
        localStorage.setItem('queki:appearance', 'light');
        document.documentElement.classList.remove('dark');
      });
      await uxPage.goto(`${BASE_URL}/onboarding`);
      await uxPage.getByRole('button', { name: /ailenizi kurun/i }).click();
      await uxPage.getByLabel(/adınız|first name/i).fill('Deniz');
      await uxPage.getByRole('button', { name: /devam et|continue/i }).click();
      await expect(uxPage.getByText(/Büyükanne/i)).toBeVisible({ timeout: 10000 });
      await verifyNoHorizontalOverflow(uxPage, 'onboarding-s3-tr-light-320px');
      await shot(uxPage, '10-onboarding-s3-tr-320px-grandparent');

      // Test Camera Permission Denial fallback
      const denyCtx = await chromeBrowser.newContext({ viewport: { width: 375, height: 667 } });
      const denyPage = await denyCtx.newPage();
      await denyPage.addInitScript(() => {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: {
            getUserMedia: async () => {
              throw new DOMException('Permission denied', 'NotAllowedError');
            },
          },
        });
      });
      await denyPage.goto(`${BASE_URL}/join-qr`);
      await denyPage.getByTestId('toggle-camera-scan-button').click();
      await expect(denyPage.getByRole('alert')).toBeVisible({ timeout: 10000 });
      await shot(denyPage, '11-camera-denied-fallback');

      await uxCtx.close();
      await denyCtx.close();
    } finally {
      await parentCtx.close();
      await efeCtx.close();
      await adaCtx.close();
      await attackerCtx.close();
      await chromeBrowser.close();
      await webkitBrowser.close();
    }
  });
});
