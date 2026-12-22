/**
 * @playwright/test
 * E2E test for authentication flow.
 */
import { test, expect } from '@playwright/test';

test('customer can register and login', async ({ page }) => {
  await page.goto('http://localhost:5173/');

  // Check page loaded
  await expect(page).toHaveTitle(/BhejoDost/);

  // Register a new customer with a unique email so the test is repeatable.
  const email = `testcustomer-${Date.now()}@example.com`;
  await page.getByRole('tab', { name: 'Create account' }).click();
  await page.getByLabel('Full name').fill('Test Customer');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Password123');
  await page.getByLabel('Confirm password').fill('Password123');
  await page.getByRole('button', { name: 'Create customer account' }).click();

  // Registration signs the customer in.
  await expect(page.getByRole('heading', { name: 'Your orders' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();

  // Login with the newly created account.
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Password123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your orders' })).toBeVisible();
});
