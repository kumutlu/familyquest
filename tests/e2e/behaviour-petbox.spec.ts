import { test, expect } from '@playwright/test';
import { execSync } from 'child_process';
import { loginAs, logout } from './utils/auth';

test.describe('Behaviour & Pet Box Flows', () => {
  test.beforeEach(async () => {
    execSync('npx tsx tests/e2e/utils/seed.ts', { stdio: 'ignore' });
  });

  test('Log Positive and Negative Behaviour', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, 'parent@test.com');

    // Open the behaviour logging modal via the Queki v2 Action Composer
    await page.getByTestId('queki-centre-action').click();
    await page.getByTestId('composer-log-behaviour').click();
    await expect(page.getByText('Log Behaviour').first()).toBeVisible();

    // Positive Behaviour
    await page.getByRole('button', { name: 'Positive' }).click();
    await page.selectOption('select', { label: 'Child Leo' });
    await page.fill('input[placeholder*="Helped"]', 'Helped with groceries');
    await page.fill('input[type="number"]', '15');
    await page.getByRole('button', { name: 'Log Event' }).click();
    await expect(page.getByText('Log Behaviour').first()).toBeHidden({ timeout: 10_000 });

    // Verify positive event is saved and visible on Child Leo's Behaviour History (/family/child1)
    await page.goto('/family/child1');
    await expect(page.getByText('Helped with groceries').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('+15').first()).toBeVisible();

    // Negative Behaviour
    await page.goto('/');
    await page.getByTestId('queki-centre-action').click();
    await page.getByTestId('composer-log-behaviour').click();
    await page.getByRole('button', { name: 'Negative' }).click();
    await page.selectOption('select', { label: 'Child Leo' });
    await page.fill('input[placeholder*="Helped"]', 'Didn\'t listen');
    await page.fill('input[type="number"]', '10'); // Points penalty
    await page.getByRole('button', { name: 'Log Event' }).click();
    await expect(page.getByText('Log Behaviour').first()).toBeHidden({ timeout: 10_000 });

    // Verify negative event is saved and visible on Child Leo's Behaviour History (/family/child1)
    await page.goto('/family/child1');
    await expect(page.getByText('Didn\'t listen').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('-10').first()).toBeVisible();
  });

  test('Pet Box Expense', async ({ page }) => {
    await loginAs(page, 'parent@test.com');

    // Go to Pet Box Dashboard
    await page.goto('/pet-box');

    // Add Expense
    await page.getByRole('button', { name: 'Add Expense' }).click();
    await page.fill('input[placeholder*="Dry Cat Food"]', 'Dog Food');
    await page.fill('input[type="number"]', '12.50');
    await page.getByRole('button', { name: 'Save Expense' }).click();

    // The expense is recorded and shown in the Recent Expenses list
    await expect(page.locator('text=Dog Food').first()).toBeVisible();
    // The fund balance reflects the recorded expense (£100.00 - £12.50 = £87.50)
    await expect(page.locator('text="£87.50"').first()).toBeVisible();
  });
});
