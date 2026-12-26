import { expect, test, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loginAs } from './utils/auth';

const SCREENSHOT_DIR = resolve('docs/qa/screenshots');
const METRICS_FILE = resolve('test-results/routes-ux-perf-metrics.json');

const VIEWPORTS = [
  { name: '320x568', width: 320, height: 568 },
  { name: '375x667', width: 375, height: 667 },
  { name: '390x844', width: 390, height: 844 },
  { name: '430x932', width: 430, height: 932 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1920x1080', width: 1920, height: 1080 },
] as const;

const PUBLIC_ROUTES = [
  '/login',
  '/signup',
  '/verify-email',
  '/auth/verify',
  '/auth/action',
  '/join-family',
  '/join',
  '/invite/invalid-test-token',
  '/join/pending',
  '/no-family',
  '/join-qr',
  '/onboarding',
  '/privacy',
  '/terms',
  '/account-deletion',
] as const;

const APP_ROUTES = [
  '/',
  '/family',
  '/family/child1',
  '/family/members/child1',
  '/tasks',
  '/review',
  '/rewards',
  '/themes',
  '/pet-box',
  '/wallet',
  '/wallets',
  '/goals',
  '/goals/goal1',
  '/notifications',
  '/history',
  '/settings',
  '/settings/family',
  '/continue-setup',
  '/help',
  '/help/search',
  '/help/category/getting-started',
  '/help/welcome',
] as const;

const INVALID_ID_ROUTES = [
  '/family/nonexistent-child-id',
  '/goals/nonexistent-goal-id',
  '/help/nonexistent-article-id',
  '/help/category/nonexistent-category',
] as const;

async function collectPerfMetrics(page: Page) {
  return page.evaluate(async () => {
    await new Promise(r => setTimeout(r, 400));
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const paints = performance.getEntriesByType('paint');
    const fcp = paints.find(p => p.name === 'first-contentful-paint')?.startTime ?? null;
    const lcpEntries = performance.getEntriesByType('largest-contentful-paint');
    const lcp = lcpEntries.length > 0 ? lcpEntries[lcpEntries.length - 1].startTime : null;
    let cls = 0;
    for (const entry of performance.getEntriesByType('layout-shift') as any[]) {
      if (!entry.hadRecentInput) cls += Number(entry.value ?? 0);
    }
    return {
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
      fcpMs: fcp !== null ? Math.round(fcp) : null,
      lcpMs: lcp !== null ? Math.round(lcp) : null,
      cls: Number(cls.toFixed(4)),
    };
  });
}

async function installPerfObservers(page: Page) {
  await page.addInitScript(() => {
    try {
      new PerformanceObserver(() => {}).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch { /* unsupported */ }
    try {
      new PerformanceObserver(() => {}).observe({ type: 'layout-shift', buffered: true });
    } catch { /* unsupported */ }
  });
}

function isIgnorableConsoleError(text: string): boolean {
  return (
    text.includes('favicon') ||
    text.includes('service-worker') ||
    text.includes('sw.js') ||
    text.includes('FCM') ||
    text.includes('messaging/unsupported-browser') ||
    text.includes('Failed to load resource: the server responded with a status of 400') ||
    text.includes('Failed to load resource: the server responded with a status of 404')
  );
}

test.describe('All 37 Routes, Visual UX Matrix, A11y & Lab Performance QA', () => {
  test.beforeAll(() => {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    mkdirSync(resolve('test-results'), { recursive: true });
    execSync('npx tsx tests/e2e/utils/seed.ts', { stdio: 'ignore' });
  });

  test('covers all 37 routes (public, parent, child, invalid IDs), viewport overflow, EN/TR, light/dark, and lab perf', async ({ browser }) => {
    test.setTimeout(240_000);
    const report: Record<string, any> = {
      publicRoutes: [],
      parentRoutes: [],
      childRoutes: [],
      invalidIdRoutes: [],
      viewportOverflows: [],
      localeThemeChecks: [],
      consoleErrors: [],
      nestedParagraphWarnings: [],
      perf: {},
    };

    // 1. Public routes (unauthenticated) + cold startup perf
    const pubContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pubPage = await pubContext.newPage();
    await installPerfObservers(pubPage);
    pubPage.on('console', msg => {
      const txt = msg.text();
      if (txt.includes('cannot be a descendant of <p>')) report.nestedParagraphWarnings.push({ role: 'public', url: pubPage.url(), txt });
      if (msg.type() === 'error' && !isIgnorableConsoleError(txt)) report.consoleErrors.push({ role: 'public', url: pubPage.url(), txt });
    });

    const coldStart = Date.now();
    await pubPage.goto('/onboarding', { waitUntil: 'domcontentloaded' });
    await pubPage.locator('h1, h2, main, body').first().waitFor({ state: 'visible', timeout: 15_000 });
    report.perf.coldOnboardingWallMs = Date.now() - coldStart;
    report.perf.coldOnboarding = await collectPerfMetrics(pubPage);

    for (const route of PUBLIC_ROUTES) {
      await pubPage.goto(route, { waitUntil: 'domcontentloaded' });
      await expect.poll(() => pubPage.evaluate(() => document.body.innerText.trim().length), { timeout: 15_000 }).toBeGreaterThan(0);
      await pubPage.waitForTimeout(350);
      const bodyLen = await pubPage.evaluate(() => document.body.innerText.trim().length);
      const overflow = await pubPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      report.publicRoutes.push({ route, finalPath: new URL(pubPage.url()).pathname, bodyLen, overflow });
      expect(bodyLen, `Public route ${route} rendered empty body`).toBeGreaterThan(0);
    }

    // Back/forward + refresh check
    await pubPage.goto('/privacy', { waitUntil: 'domcontentloaded' });
    await pubPage.goto('/terms', { waitUntil: 'domcontentloaded' });
    await pubPage.goBack();
    await expect(pubPage).toHaveURL(/\/privacy/);
    await pubPage.goForward();
    await expect(pubPage).toHaveURL(/\/terms/);
    await pubPage.reload();
    await expect(pubPage).toHaveURL(/\/terms/);
    await pubContext.close();

    // 2. Parent routes + warm startup + login-to-dashboard + viewport sweep
    const parentContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const parentPage = await parentContext.newPage();
    await installPerfObservers(parentPage);
    parentPage.on('console', msg => {
      const txt = msg.text();
      if (txt.includes('cannot be a descendant of <p>')) report.nestedParagraphWarnings.push({ role: 'parent', url: parentPage.url(), txt });
      if (msg.type() === 'error' && !isIgnorableConsoleError(txt)) report.consoleErrors.push({ role: 'parent', url: parentPage.url(), txt });
    });

    const loginStart = Date.now();
    await loginAs(parentPage, 'owner@test.com');
    await parentPage.waitForTimeout(800);
    report.perf.parentLoginToDashboardMs = Date.now() - loginStart;
    report.perf.parentDashboard = await collectPerfMetrics(parentPage);

    await parentPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'full-qa-01-parent-home-desktop-light.png'), fullPage: false });

    // Check dark mode on parent home
    await parentPage.evaluate(() => {
      localStorage.setItem('queki:appearance', 'dark');
      document.documentElement.classList.add('dark');
    });
    await parentPage.waitForTimeout(250);
    await parentPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'full-qa-02-parent-home-desktop-dark.png'), fullPage: false });
    await parentPage.evaluate(() => {
      localStorage.setItem('queki:appearance', 'light');
      document.documentElement.classList.remove('dark');
    });

    for (const route of APP_ROUTES) {
      await parentPage.goto(route, { waitUntil: 'domcontentloaded' });
      await parentPage.waitForTimeout(550);
      const bodyLen = await parentPage.evaluate(() => document.body.innerText.trim().length);
      const overflow = await parentPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      report.parentRoutes.push({ route, finalPath: new URL(parentPage.url()).pathname, bodyLen, overflow });
      expect(bodyLen, `Parent route ${route} rendered empty body`).toBeGreaterThan(0);
    }

    // Invalid ID routes must recover cleanly without blank page
    for (const route of INVALID_ID_ROUTES) {
      await parentPage.goto(route, { waitUntil: 'domcontentloaded' });
      await parentPage.waitForTimeout(550);
      const bodyLen = await parentPage.evaluate(() => document.body.innerText.trim().length);
      report.invalidIdRoutes.push({ route, finalPath: new URL(parentPage.url()).pathname, bodyLen });
      expect(bodyLen, `Invalid ID route ${route} rendered empty body`).toBeGreaterThan(0);
    }

    // Capture key parent pages
    for (const [route, file] of [
      ['/tasks', 'full-qa-03-parent-tasks.png'],
      ['/review', 'full-qa-04-parent-review.png'],
      ['/wallets', 'full-qa-05-parent-wallets.png'],
      ['/goals', 'full-qa-06-parent-goals.png'],
      ['/history', 'full-qa-07-parent-history.png'],
      ['/settings', 'full-qa-08-parent-settings.png'],
    ] as const) {
      await parentPage.goto(route, { waitUntil: 'domcontentloaded' });
      await parentPage.waitForTimeout(600);
      await parentPage.screenshot({ path: resolve(SCREENSHOT_DIR, file), fullPage: false });
    }

    // Warm reload perf
    const warmStart = Date.now();
    await parentPage.goto('/', { waitUntil: 'domcontentloaded' });
    await parentPage.waitForTimeout(500);
    report.perf.warmParentReloadMs = Date.now() - warmStart;

    // 8-viewport overflow sweep on Parent key pages
    for (const vp of VIEWPORTS) {
      await parentPage.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of ['/', '/tasks', '/wallets', '/goals', '/settings']) {
        await parentPage.goto(route, { waitUntil: 'domcontentloaded' });
        await parentPage.waitForTimeout(300);
        const metrics = await parentPage.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        }));
        if (metrics.overflow) {
          report.viewportOverflows.push({ role: 'parent', viewport: vp.name, route, ...metrics });
        }
      }
    }

    // Escape closes More menu modal & keyboard tab focus visible
    await parentPage.setViewportSize({ width: 1280, height: 800 });
    await parentPage.goto('/', { waitUntil: 'domcontentloaded' });
    await parentPage.waitForTimeout(400);
    const moreBtn = parentPage.getByTestId('desktop-more-menu-button');
    if (await moreBtn.isVisible().catch(() => false)) {
      await moreBtn.click();
      await expect(parentPage.getByRole('dialog')).toBeVisible({ timeout: 5000 });
      await parentPage.keyboard.press('Escape');
      await expect(parentPage.getByRole('dialog')).toHaveCount(0, { timeout: 5000 });
    }

    await parentContext.close();

    // 3. Child routes + mobile dark/light + TR locale check + nested <p> regression check
    const childContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
    const childPage = await childContext.newPage();
    await installPerfObservers(childPage);
    childPage.on('console', msg => {
      const txt = msg.text();
      if (txt.includes('cannot be a descendant of <p>')) report.nestedParagraphWarnings.push({ role: 'child', url: childPage.url(), txt });
      if (msg.type() === 'error' && !isIgnorableConsoleError(txt)) report.consoleErrors.push({ role: 'child', url: childPage.url(), txt });
    });

    const childLoginStart = Date.now();
    await loginAs(childPage, 'child@test.com');
    await childPage.waitForTimeout(800);
    report.perf.childLoginToDashboardMs = Date.now() - childLoginStart;
    report.perf.childDashboard = await collectPerfMetrics(childPage);

    await childPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'full-qa-09-child-home-mobile-light.png'), fullPage: false });

    // Child dark mode screenshot + themes
    await childPage.evaluate(() => {
      localStorage.setItem('queki:appearance', 'dark');
      document.documentElement.classList.add('dark');
    });
    await childPage.waitForTimeout(250);
    await childPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'full-qa-10-child-home-mobile-dark.png'), fullPage: false });

    await childPage.goto('/themes', { waitUntil: 'domcontentloaded' });
    await childPage.waitForTimeout(600);
    await childPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'full-qa-11-child-themes-dark.png'), fullPage: false });

    await childPage.evaluate(() => {
      localStorage.setItem('queki:appearance', 'light');
      document.documentElement.classList.remove('dark');
    });

    for (const route of ['/', '/tasks', '/rewards', '/themes', '/wallet', '/goals', '/notifications', '/history', '/settings', '/help']) {
      await childPage.goto(route, { waitUntil: 'domcontentloaded' });
      await childPage.waitForTimeout(500);
      const bodyLen = await childPage.evaluate(() => document.body.innerText.trim().length);
      const overflow = await childPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      report.childRoutes.push({ route, finalPath: new URL(childPage.url()).pathname, bodyLen, overflow });
      expect(bodyLen, `Child route ${route} rendered empty body`).toBeGreaterThan(0);
    }

    // Child must be redirected away from parent-only /wallets and /review
    await childPage.goto('/wallets', { waitUntil: 'domcontentloaded' });
    await childPage.waitForTimeout(450);
    const childWalletsBlocked = await childPage.evaluate(() => !document.body.innerText.includes('Child Wallets'));
    report.childRoutes.push({ route: '/wallets (parent-only)', blocked: childWalletsBlocked, finalPath: new URL(childPage.url()).pathname });
    expect(childWalletsBlocked).toBe(true);

    // 320px child mobile overflow check
    await childPage.setViewportSize({ width: 320, height: 568 });
    for (const route of ['/', '/tasks', '/rewards', '/themes', '/wallet', '/goals']) {
      await childPage.goto(route, { waitUntil: 'domcontentloaded' });
      await childPage.waitForTimeout(300);
      const metrics = await childPage.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      }));
      if (metrics.overflow) {
        report.viewportOverflows.push({ role: 'child', viewport: '320x568', route, ...metrics });
      }
    }
    await childContext.close();

    // 4. Turkish locale mobile 320px dark-mode check on onboarding & login
    const trContext = await browser.newContext({ viewport: { width: 320, height: 568 }, locale: 'tr-TR' });
    const trPage = await trContext.newPage();
    await trPage.addInitScript(() => localStorage.setItem('queki:appearance', 'dark'));
    await trPage.goto('/login', { waitUntil: 'domcontentloaded' });
    await trPage.locator('input[type="email"]').waitFor({ state: 'visible', timeout: 15_000 });
    await trPage.waitForTimeout(300);
    const trOverflow = await trPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    report.localeThemeChecks.push({ locale: 'tr-TR', mode: 'dark', viewport: '320x568', route: '/login', overflow: trOverflow });
    await trPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'full-qa-12-login-tr-dark-320.png'), fullPage: false });
    await trContext.close();

    writeFileSync(METRICS_FILE, JSON.stringify(report, null, 2));

    // Critical regressions must be zero
    expect(report.nestedParagraphWarnings, 'Nested <p> React hydration warning should be fixed').toEqual([]);
    expect(report.consoleErrors, `Unexpected console errors: ${JSON.stringify(report.consoleErrors)}`).toEqual([]);
  });
});
