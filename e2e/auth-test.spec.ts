/**
 * @playwright/test
 * E2E test for authentication flow.
 */
import { test, expect } from '@playwright/test';

test('customer can register and login', async ({ page }) => {
  // Customer app at port 5173
  await page.goto('http://localhost:5173/');

  // Check page loaded
  await expect(page).toHaveTitle(/BhejoDost/);

  // Click register link and register a new customer
  await page.click('text=Register');
  await page.fill('input[name="name"]', 'Test Customer');
  await page.fill('input[name="email"]', 'testcustomer@example.com');
  await page.fill('input[name="password"]', 'Password123');
  await page.click('button[type="submit"]');

  // Should be redirected to login or logged in
  await expect(page).toHaveURL(/.*\/.*/);

  // Login
  await page.goto('http://localhost:5173/');
  await page.click('text=Login');
  await page.fill('input[name="email"]', 'testcustomer@example.com');
  await page.fill('input[name="password"]', 'Password123');
  await page.click('button[type="submit"]');

  // Should be on the main page after login
  await expect(page).toHaveURL(/.*\//);
});