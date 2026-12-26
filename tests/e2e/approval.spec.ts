import { test, expect } from '@playwright/test';
import { execSync } from 'child_process';
import { loginAs, logout } from './utils/auth';

test.describe('Approval Center Flows', () => {
  test.beforeEach(async () => {
    execSync('npx tsx tests/e2e/utils/seed.ts', { stdio: 'ignore' });
  });

  test('Task Approval & Rejection', async ({ page }) => {
    // 1. Child completes task via Queki v2 HoldToCompleteButton on /tasks
    await loginAs(page, 'child@test.com');
    await page.goto('/tasks');
    const holdBtn = page.getByRole('button', { name: /Clean Room/i }).first();
    await expect(holdBtn).toBeVisible({ timeout: 10_000 });
    const box = await holdBtn.boundingBox();
    if (!box) throw new Error('Hold button missing bounding box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1300);
    await page.mouse.up();
    await expect(page.getByTestId('pending-quest').first()).toBeVisible({ timeout: 10_000 });
    await logout(page);

    // 2. Parent rejects task in /review
    await loginAs(page, 'parent@test.com');
    await page.goto('/review');
    await expect(page.getByText(/Clean Room/i).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Reject' }).first().click();
    await page.waitForTimeout(400);
    const reasonDialog = page.getByRole('dialog');
    if (await reasonDialog.isVisible().catch(() => false)) {
      await reasonDialog.getByRole('button', { name: /Reject|Send back/i }).last().click();
    }
    await expect(page.getByText(/Clean Room/i)).toHaveCount(0, { timeout: 10_000 });
    await logout(page);

    // 3. Child marks task complete again
    await loginAs(page, 'child@test.com');
    await page.goto('/tasks');
    const retryBtn = page.getByRole('button', { name: /Clean Room/i }).first();
    await expect(retryBtn).toBeVisible({ timeout: 10_000 });
    const rBox = await retryBtn.boundingBox();
    if (!rBox) throw new Error('Retry hold button missing bounding box');
    await page.mouse.move(rBox.x + rBox.width / 2, rBox.y + rBox.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1300);
    await page.mouse.up();
    await expect(page.getByTestId('pending-quest').first()).toBeVisible({ timeout: 10_000 });
    await logout(page);

    // 4. Parent approves task in /review
    await loginAs(page, 'parent@test.com');
    await page.goto('/review');
    await expect(page.getByText(/Clean Room/i).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Approve' }).first().click();
    await expect(page.getByText(/Clean Room/i)).toHaveCount(0, { timeout: 10_000 });
  });

  test('Pet Box Approval', async ({ page }) => {
    // 1. Child donates
    await loginAs(page, 'child@test.com');
    await page.goto('/pet-box');
    await page.getByRole('button', { name: '£5' }).click();
    // Confirmation dialog asks for parent approval
    await expect(page.getByText('You are asking to donate')).toBeVisible();
    await page.getByRole('button', { name: 'Request Donation' }).click();
    await expect(page.getByText('You are asking to donate')).not.toBeVisible();
    await logout(page);

    // 2. Parent approves the donation in the Approval Center (/review)
    await loginAs(page, 'parent@test.com');
    await page.goto('/review');
    await expect(page.locator('text="Pet Box Donation"').first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Approve' }).first().click();
    await expect(page.locator('text="Pet Box Donation"')).not.toBeVisible({ timeout: 10_000 });

    // 3. The contribution is now reflected in the fund's donation list
    await page.goto('/pet-box');
    await expect(page.locator('text="Child Leo"').first()).toBeVisible();
  });

  test('Money Request: parent accepts a pending_acceptance request (assigned bug fix)', async ({ page }) => {
    // Seed has mr-accept-parent: child1 -> parent1, status 'pending_acceptance'.
    // The parent (requested-from) must see "Accept" (not Approve) and pressing it
    // must NOT surface "You no longer have permission to manage this request."
    await loginAs(page, 'parent@test.com');
    await page.goto('/review');
    // mr-accept-parent is the only card that renders an "Accept" button
    // (mr-pending renders Approve/Reject; mr-accept renders only Reject).
    const moneyCard = page.locator('div.cursor-pointer', { has: page.getByRole('button', { name: 'Accept' }) }).first();
    await expect(moneyCard).toBeVisible({ timeout: 10_000 });
    // The assigned bug: this used to show Approve/Reject AND a permission-denied dead-end.
    await expect(page.locator('text=/permission-denied|You no longer have permission/i')).toHaveCount(0);
    // Accept is the actionable button for a pending_acceptance request where parent is requested-from.
    await expect(moneyCard.getByRole('button', { name: 'Accept' })).toBeVisible();
    await moneyCard.getByRole('button', { name: 'Accept' }).click();
    // After Accept, the request transitions to 'pending' and the Accept button is gone
    // (it now shows Approve/Reject like any other parent-approvable request).
    await expect(page.locator('div.cursor-pointer', { has: page.getByRole('button', { name: 'Accept' }) })).toHaveCount(0, { timeout: 10000 });
    await logout(page);
  });

  test('Money Request: parent rejects a pending_acceptance request (no permission-denied)', async ({ page }) => {
    // mr-accept: child2 -> child1, status 'pending_acceptance'. Parent can reject it.
    await loginAs(page, 'parent@test.com');
    await page.goto('/review');
    const moneyCard = page.locator('div.cursor-pointer', { hasText: 'Child Ava requested' }).first();
    await expect(moneyCard).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('text=/permission-denied|You no longer have permission/i')).toHaveCount(0);
    await moneyCard.getByRole('button', { name: 'Reject' }).click();
    // Card leaves Pending immediately (optimistic removal).
    await expect(page.locator('text=/Child Ava requested/')).toHaveCount(0);
    // Open History and wait for the listener to reflect the rejected request.
    await page.getByRole('button', { name: 'History' }).click();
    // The rejected request now appears in History (resolved description + REJECTED badge).
    // The pending text "Child Ava requested" becomes "Child Leo accepted Child Ava's request…"
    // once resolved, so we assert on the child name + the REJECTED status badge.
    await expect(page.locator('div.cursor-pointer', { hasText: 'Child Ava' }).first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=REJECTED').first()).toBeVisible({ timeout: 10000 });
    await logout(page);
  });
});
