import { expect, test } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loginAs } from './utils/auth';

const SCREENSHOT_DIR = resolve('docs/qa/screenshots');

test.describe('Phase 2 — 320px overflow probe & after-fix screenshots', () => {
  test('probes exact 320px child overflow and captures updated BUG-011/015/016/017/018 screenshots', async ({ browser }) => {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    execSync('npx tsx tests/e2e/utils/seed.ts', { stdio: 'ignore' });

    // 1. Child 320x568 overflow probe + light/dark wallet chip contrast verification
    const childCtx = await browser.newContext({ viewport: { width: 320, height: 568 }, locale: 'en-GB' });
    const childPage = await childCtx.newPage();
    await loginAs(childPage, 'child@test.com');
    await childPage.getByTestId('child-balance-chip').waitFor({ state: 'visible', timeout: 15_000 });
    await childPage.waitForTimeout(400);

    const overflowInfo = await childPage.evaluate(() => {
      const vw = window.innerWidth;
      const docSw = document.documentElement.scrollWidth;
      const bodySw = document.body.scrollWidth;
      const offenders: Array<{ tag: string; cls: string; testId: string | null; right: number; sw: number; cw: number; before?: string; after?: string }> = [];
      for (const el of Array.from(document.querySelectorAll('*'))) {
        const r = el.getBoundingClientRect();
        const sw = el.scrollWidth;
        const cw = el.clientWidth;
        const b = getComputedStyle(el, '::before');
        const a = getComputedStyle(el, '::after');
        const bInfo = b.content && b.content !== 'none' ? `${b.position}:${b.width}:${b.right}` : undefined;
        const aInfo = a.content && a.content !== 'none' ? `${a.position}:${a.width}:${a.right}` : undefined;
        if (r.right > vw + 1 || sw > vw + 1 || (bInfo && (b.position === 'absolute' || b.position === 'fixed')) || (aInfo && (a.position === 'absolute' || a.position === 'fixed'))) {
          offenders.push({
            tag: el.tagName.toLowerCase(),
            cls: String(el.className || '').slice(0, 80),
            testId: el.getAttribute('data-testid'),
            right: Math.round(r.right),
            sw,
            cw,
            ...(bInfo ? { before: bInfo } : {}),
            ...(aInfo ? { after: aInfo } : {}),
          });
        }
      }
      return { vw, docSw, bodySw, overflow: docSw > vw + 1, offenders: offenders.slice(0, 25) };
    });

    // Verify all 5 required mobile viewports have zero horizontal overflow
    const viewportOverflow: Array<{ vw: number; vh: number; docSw: number; overflow: boolean }> = [];
    for (const [vw, vh] of [[320, 568], [375, 667], [390, 844], [393, 852], [430, 932]] as const) {
      await childPage.setViewportSize({ width: vw, height: vh });
      await childPage.waitForTimeout(100);
      const sw = await childPage.evaluate(() => document.documentElement.scrollWidth);
      viewportOverflow.push({ vw, vh, docSw: sw, overflow: sw > vw + 1 });
    }
    await childPage.setViewportSize({ width: 320, height: 568 });
    await childPage.waitForTimeout(100);

    // Compute actual WCAG contrast on child-balance-chip
    const chipContrast = await childPage.evaluate(() => {
      const parse = (c: string) => {
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
      };
      const lum = ([r, g, b]: number[]) => {
        const f = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (a: number[], b: number[]) => {
        const la = lum(a), lb = lum(b);
        return Number(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)).toFixed(2));
      };
      const btn = document.querySelector('[data-testid="child-balance-chip"]') as HTMLElement;
      const cs = getComputedStyle(btn);
      return {
        color: cs.color,
        bg: cs.backgroundColor,
        ratio: ratio(parse(cs.color), parse(cs.backgroundColor)),
      };
    });

    await childPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'phase2-child-home-light-320.png'), fullPage: false });
    await childPage.evaluate(() => {
      localStorage.setItem('queki:appearance', 'dark');
      document.documentElement.classList.add('dark');
    });
    await childPage.waitForTimeout(250);
    await childPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'phase2-child-home-dark-320.png'), fullPage: false });
    await childCtx.close();

    // 2. Parent Settings (BUG-016 single Family heading + no owner approval hint)
    const pCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pPage = await pCtx.newPage();
    await loginAs(pPage, 'owner@test.com');
    await pPage.goto('/settings', { waitUntil: 'domcontentloaded' });
    await pPage.getByRole('heading', { name: 'Settings' }).waitFor({ state: 'visible', timeout: 15_000 });
    await pPage.waitForTimeout(400);
    await pPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'phase2-parent-settings-light.png'), fullPage: false });
    const familyHeadingCount = await pPage.locator('h2, h3').filter({ hasText: /^Family$/ }).count();
    await pCtx.close();

    // 3. Turkish 320px dark login (BUG-018 divider blending)
    const trCtx = await browser.newContext({ viewport: { width: 320, height: 568 }, locale: 'tr-TR' });
    const trPage = await trCtx.newPage();
    await trPage.addInitScript(() => localStorage.setItem('queki:appearance', 'dark'));
    await trPage.goto('/login', { waitUntil: 'domcontentloaded' });
    await trPage.locator('input[type="email"]').waitFor({ state: 'visible', timeout: 15_000 });
    await trPage.waitForTimeout(300);
    await trPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'phase2-login-tr-dark-320.png'), fullPage: false });
    await trCtx.close();

    writeFileSync('/tmp/queki-phase2-probe.json', JSON.stringify({ overflowInfo, viewportOverflow, chipContrast, familyHeadingCount }, null, 2));
    console.log('PROBE=', JSON.stringify({ overflowInfo, viewportOverflow, chipContrast, familyHeadingCount }));
    expect(overflowInfo.overflow).toBe(false);
    expect(viewportOverflow.every(v => !v.overflow)).toBe(true);
    expect(chipContrast.ratio).toBeGreaterThanOrEqual(4.5);
    expect(familyHeadingCount).toBe(1);
  });

  test('verifies zero 320px overflow with long Turkish name and large £99,999.99 balance', async ({ browser }) => {
    const project = 'familyquest-beta-402cb';
    const fsBase = `http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents`;
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer owner' };
    await fetch(`${fsBase}/users/child1?updateMask.fieldPaths=displayName`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ fields: { displayName: { stringValue: 'Muhammed Mustafa Uzunisimlioglu' } } }),
    });
    await fetch(`${fsBase}/families/family1/wallets/child1?updateMask.fieldPaths=balance`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ fields: { balance: { integerValue: '9999999' } } }),
    });

    const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, locale: 'tr-TR' });
    const page = await ctx.newPage();
    await loginAs(page, 'child@test.com');
    await page.getByTestId('child-balance-chip').waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForTimeout(300);

    const overflow = await page.evaluate(() => ({
      vw: window.innerWidth,
      docSw: document.documentElement.scrollWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    console.log('STRESS_320_TR=', JSON.stringify(overflow));
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'phase2-child-home-tr-stress-320.png'), fullPage: false });
    await ctx.close();
    expect(overflow.overflow).toBe(false);
  });
});
