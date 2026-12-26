import { expect, test, type Page } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const PROJECT = 'familyquest-beta-402cb';
const FS_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH_BASE = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1`;
const PASSWORD = 'QaHistBenchPass!2026';

type FsVal =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { arrayValue: { values: FsVal[] } };

const sv = (v: string): FsVal => ({ stringValue: v });
const iv = (v: number): FsVal => ({ integerValue: String(Math.trunc(v)) });
const bv = (v: boolean): FsVal => ({ booleanValue: v });
const tv = (ms: number): FsVal => ({ timestampValue: new Date(ms).toISOString() });

function docUpdate(path: string, fields: Record<string, FsVal>) {
  return { update: { name: `projects/${PROJECT}/databases/(default)/documents/${path}`, fields } };
}

async function batchCommit(writes: any[]) {
  for (let i = 0; i < writes.length; i += 400) {
    const res = await fetch(`${FS_BASE}:commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
      body: JSON.stringify({ writes: writes.slice(i, i + 400) }),
    });
    if (!res.ok) throw new Error(`batchCommit failed (${res.status}): ${await res.text()}`);
  }
}

async function ensureVerifiedUser(email: string, displayName: string): Promise<string> {
  const su = await fetch(`${AUTH_BASE}/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, displayName, returnSecureToken: true }),
  });
  let uid: string;
  if (su.ok) uid = ((await su.json()) as { localId: string }).localId;
  else {
    const si = await fetch(`${AUTH_BASE}/accounts:signInWithPassword?key=fake-api-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
    });
    if (!si.ok) throw new Error(await si.text());
    uid = ((await si.json()) as { localId: string }).localId;
  }
  await fetch(`${AUTH_BASE}/projects/${PROJECT}/accounts:update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: uid, emailVerified: true }),
  });
  return uid;
}

async function seedDataset(familyId: string, email: string, countWallet: number, countRedeem: number, countNotif: number, countTasks: number, countComp: number) {
  const uid = await ensureVerifiedUser(email, `Bench ${familyId}`);
  const now = Date.now();
  const sixMonthsMs = 180 * 24 * 60 * 60 * 1000;
  const childIds = [`${familyId}-c1`, `${familyId}-c2`, `${familyId}-c3`, `${familyId}-c4`];
  const writes: any[] = [
    docUpdate(`families/${familyId}`, {
      name: sv(`Bench ${familyId}`), currency: sv('GBP'), timezone: sv('Europe/London'),
      weekStart: sv('monday'), ownerId: sv(uid), familyCode: sv('BNC123'), createdAt: tv(now - sixMonthsMs),
      memberIds: { arrayValue: { values: [sv(uid), ...childIds.map(sv)] } },
    }),
    docUpdate(`users/${uid}`, {
      displayName: sv('Bench Owner'), email: sv(email), role: sv('owner'), familyId: sv(familyId), createdAt: tv(now - sixMonthsMs),
    }),
    docUpdate(`families/${familyId}/rewards/rw-0`, {
      title: sv('Bench Reward'), cost: iv(50), isActive: bv(true), familyId: sv(familyId), createdAt: tv(now - sixMonthsMs),
    }),
  ];
  for (const cid of childIds) {
    writes.push(docUpdate(`users/${cid}`, {
      displayName: sv(cid), role: sv('child'), isManaged: bv(true), familyId: sv(familyId),
      rewardPoints: iv(500), lifetimeXP: iv(1000), lifecycle: sv('active'), createdAt: tv(now - sixMonthsMs),
    }));
    writes.push(docUpdate(`families/${familyId}/wallets/${cid}`, { balance: iv(5000), childId: sv(cid), familyId: sv(familyId) }));
  }
  for (let i = 0; i < countWallet; i++) {
    const ts = now - sixMonthsMs + Math.floor((i / Math.max(1, countWallet)) * sixMonthsMs);
    writes.push(docUpdate(`families/${familyId}/wallet_transactions/wt-${i}`, {
      childId: sv(childIds[i % 4]), familyId: sv(familyId), type: sv(i % 2 === 0 ? 'deposit' : 'withdrawal'),
      amount: iv(250), note: sv(`Bench tx ${i}`), createdBy: sv(uid), createdAt: tv(ts),
    }));
  }
  for (let i = 0; i < countRedeem; i++) {
    const ts = now - sixMonthsMs + Math.floor((i / Math.max(1, countRedeem)) * sixMonthsMs);
    writes.push(docUpdate(`families/${familyId}/redemptions/rd-${i}`, {
      rewardId: sv('rw-0'), userId: sv(childIds[i % 4]), familyId: sv(familyId),
      costPaid: iv(50), status: sv('approved'), redeemedAt: tv(ts), createdAt: tv(ts),
    }));
  }
  for (let i = 0; i < countNotif; i++) {
    const ts = now - sixMonthsMs + Math.floor((i / Math.max(1, countNotif)) * sixMonthsMs);
    writes.push(docUpdate(`families/${familyId}/notifications/n-${i}`, {
      familyId: sv(familyId), type: sv('task_approved'), title: sv(`Notice ${i}`), body: sv(`Body ${i}`),
      recipientIds: { arrayValue: { values: [sv(uid)] } }, createdAt: tv(ts),
    }));
  }
  for (let i = 0; i < countTasks; i++) {
    const ts = now - sixMonthsMs + Math.floor((i / Math.max(1, countTasks)) * sixMonthsMs);
    writes.push(docUpdate(`families/${familyId}/tasks/t-${i}`, {
      title: sv(`Task ${i}`), pointsReward: iv(10), assignedTo: { arrayValue: { values: [sv(childIds[i % 4])] } },
      frequency: sv('once'), isActive: bv(i >= Math.max(0, countTasks - 50)), createdBy: sv(uid), createdAt: tv(ts),
    }));
  }
  for (let i = 0; i < countComp; i++) {
    const ts = now - sixMonthsMs + Math.floor((i / Math.max(1, countComp)) * sixMonthsMs);
    writes.push(docUpdate(`families/${familyId}/task_completions/tc-${i}`, {
      taskId: sv(`t-${i % Math.max(1, countTasks)}`), taskTitle: sv(`Task ${i}`),
      childId: sv(childIds[i % 4]), userId: sv(childIds[i % 4]), familyId: sv(familyId),
      pointsEarned: iv(10), status: sv('approved'), completedAt: tv(ts), approvedAt: tv(ts), createdAt: tv(ts),
    }));
  }
  await batchCommit(writes);
  return writes.length;
}

async function measureSpaNav(page: Page, expectNonEmpty: boolean) {
  // Navigate back to Home via real nav link so React Router keeps store warm
  await page.locator('header a[href="/"]').first().click({ timeout: 5_000 });
  await page.waitForURL(u => u.pathname === '/', { timeout: 10_000 });
  await page.waitForTimeout(100);

  // Measure real SPA navigation into /history via More menu -> History (client-side React Router, no full reload)
  const t0 = Date.now();
  await page.getByRole('button', { name: /more/i }).click({ timeout: 5_000 });
  await page.getByTestId('more-history').click({ timeout: 5_000 });
  if (expectNonEmpty) {
    await page.locator('[data-testid="history-list"]').waitFor({ state: 'visible', timeout: 15_000 });
  } else {
    await page.locator('h1').filter({ hasText: /Transactions|History/i }).waitFor({ state: 'visible', timeout: 15_000 });
  }
  const firstContentMs = Date.now() - t0;
  await page.locator('input[type="search"], input[placeholder*="Search" i]').first().waitFor({ state: 'visible', timeout: 10_000 });
  const usableMs = Date.now() - t0;

  const initialCards = await page.locator('[data-testid="history-list"] button, [data-testid="history-list"] [role="button"]').count();
  const countLoc = page.locator('[data-testid="history-count-summary"]');
  const countSummary = (await countLoc.count()) > 0
    ? await countLoc.textContent({ timeout: 1_000 }).catch(() => null)
    : null;

  let loadMoreMs: number | null = null;
  let afterLoadMoreCards = initialCards;
  let duplicateLabelsAfterLoadMore = 0;
  const loadMoreBtn = page.getByTestId('history-load-more');
  if ((await loadMoreBtn.count()) > 0 && await loadMoreBtn.isVisible().catch(() => false)) {
    const lm0 = Date.now();
    await loadMoreBtn.click({ timeout: 5_000 });
    await expect.poll(() => page.locator('[data-testid="history-list"] button, [data-testid="history-list"] [role="button"]').count(), { timeout: 5_000 }).toBeGreaterThan(initialCards);
    loadMoreMs = Date.now() - lm0;
    afterLoadMoreCards = await page.locator('[data-testid="history-list"] button, [data-testid="history-list"] [role="button"]').count();
    const ariaLabels = await page.locator('[data-testid="history-list"] button').evaluateAll(els =>
      els.map(el => el.getAttribute('aria-label') || el.textContent || ''),
    );
    duplicateLabelsAfterLoadMore = ariaLabels.length - new Set(ariaLabels).size;
  }

  return { firstContentMs, usableMs, loadMoreMs, initialCards, afterLoadMoreCards, duplicateLabelsAfterLoadMore, countSummary };
}

async function measureColdReload(page: Page, expectNonEmpty: boolean) {
  const t0 = Date.now();
  await page.goto('/history', { waitUntil: 'domcontentloaded' });
  if (expectNonEmpty) {
    await page.locator('[data-testid="history-list"]').waitFor({ state: 'visible', timeout: 25_000 });
  } else {
    await page.locator('h1').filter({ hasText: /Transactions|History/i }).waitFor({ state: 'visible', timeout: 25_000 });
  }
  const firstContentMs = Date.now() - t0;
  await page.locator('input[type="search"], input[placeholder*="Search" i]').first().waitFor({ state: 'visible', timeout: 10_000 });
  const usableMs = Date.now() - t0;
  return { firstContentMs, usableMs };
}

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

const results: Record<string, any> = {};
const CONFIGS = [
  { label: 'empty', fam: 'hb-0', email: 'hb0@example.com', w: 0, r: 0, n: 0, t: 0, c: 0 },
  { label: '100-entries', fam: 'hb-100', email: 'hb100@example.com', w: 60, r: 40, n: 20, t: 10, c: 10 },
  { label: '1000-entries', fam: 'hb-1k', email: 'hb1k@example.com', w: 600, r: 400, n: 200, t: 100, c: 200 },
  { label: '5019-docs', fam: 'hb-5k', email: 'hb5k@example.com', w: 1000, r: 500, n: 1000, t: 500, c: 2000 },
];

test.describe.serial('BUG-013 — History performance benchmark (5 runs across 0 / 100 / 1,000 / 5,019 docs)', () => {
  test.afterAll(() => {
    mkdirSync(resolve('test-results'), { recursive: true });
    writeFileSync('/tmp/queki-history-bench.json', JSON.stringify(results, null, 2));
    console.log('HIST_BENCH=', JSON.stringify(results));
  });

  for (const cfg of CONFIGS) {
    test(`benchmarks ${cfg.label}`, async ({ browser }) => {
      test.setTimeout(90_000);
      console.log(`[bench] seeding ${cfg.label}...`);
      const seededDocs = await seedDataset(cfg.fam, cfg.email, cfg.w, cfg.r, cfg.n, cfg.t, cfg.c);
      console.log(`[bench] seeded ${seededDocs} docs for ${cfg.label}`);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      page.on('pageerror', err => console.log(`[bench-pageerror] ${err.message}`));
      page.on('console', msg => {
        if (msg.type() === 'error') console.log(`[bench-console-err] ${msg.text()}`);
      });

      await page.goto('/login', { waitUntil: 'domcontentloaded' });
      await page.locator('input[type="email"]').fill(cfg.email);
      await page.locator('input[type="password"]').fill(PASSWORD);
      await page.getByRole('button', { name: /^sign in$/i }).click();
      await page.waitForURL(u => u.pathname === '/', { timeout: 30_000 });
      await page.waitForTimeout(400);

      const expectNonEmpty = cfg.w + cfg.r > 0;
      const coldReload = await measureColdReload(page, expectNonEmpty);
      console.log(`[bench] ${cfg.label} coldReload=${JSON.stringify(coldReload)}`);

      const runs: any[] = [];
      for (let run = 0; run < 5; run++) {
        runs.push(await measureSpaNav(page, expectNonEmpty));
      }

      const firstVals = runs.map(r => r.firstContentMs);
      const usableVals = runs.map(r => r.usableMs);
      const loadMoreVals = runs.map(r => r.loadMoreMs).filter((v): v is number => v !== null);
      results[cfg.label] = {
        seededDocs,
        initialLoadedDocsBreakdown: {
          walletTransactions: cfg.w,
          redemptions: cfg.r,
          tasks: cfg.t,
          taskCompletions: cfg.c,
          notificationsLoadedLimit: Math.min(cfg.n, 50),
          feedLoadedLimit: 100,
        },
        historyEntriesExpected: cfg.w + cfg.r,
        coldReload,
        spaFirstContentMedianMs: median(firstVals),
        spaFirstContentWorstMs: Math.max(...firstVals),
        spaUsableMedianMs: median(usableVals),
        spaUsableWorstMs: Math.max(...usableVals),
        loadMoreMedianMs: loadMoreVals.length ? median(loadMoreVals) : null,
        loadMoreWorstMs: loadMoreVals.length ? Math.max(...loadMoreVals) : null,
        sampleInitialCards: runs[0].initialCards,
        sampleAfterLoadMoreCards: runs[0].afterLoadMoreCards,
        sampleDuplicateLabelsAfterLoadMore: runs[0].duplicateLabelsAfterLoadMore,
        sampleCountSummary: runs[0].countSummary,
        runs,
      };

      if (cfg.w + cfg.r > 40) {
        expect(runs[0].initialCards).toBe(40);
        expect(runs[0].afterLoadMoreCards).toBe(80);
        expect(runs[0].duplicateLabelsAfterLoadMore).toBe(0);
      }
      if (cfg.label === '5019-docs') {
        expect(median(firstVals), 'first meaningful content < 1500ms').toBeLessThan(1500);
        expect(median(usableVals), 'usable initial screen < 2500ms').toBeLessThan(2500);
        if (loadMoreVals.length) {
          expect(median(loadMoreVals), 'load more < 1000ms').toBeLessThan(1000);
        }
      }
      await ctx.close();
    });
  }
});
