/**
 * One end-to-end browser spec for the three apps:
 * customer -> driver -> admin, including the admin role guard.
 *
 * Requires the dev stack to be running (npm run dev:all) and seeded demo data.
 * Run: npx playwright test e2e/role-guard.spec.ts
 */
import { test, expect, type Page } from '@playwright/test';

const CUSTOMER = { email: 'customer@bhejodost.com', password: 'Password123' };
const DRIVER = { email: 'driver1@bhejodost.com', password: 'Password123' };
const ADMIN = { email: 'admin@bhejodost.com', password: 'Password123' };

const CUSTOMER_URL = 'http://localhost:5173';
const DRIVER_URL = 'http://localhost:5174';
const ADMIN_URL = 'http://localhost:5175';

async function signIn(page: Page, url: string, email: string, password: string) {
  await page.goto(url);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('customer -> driver -> admin flow with role guards', async ({ browser }) => {
  test.setTimeout(120000);

  // 1. Customer app
  const customerCtx = await browser.newContext();
  const customerPage = await customerCtx.newPage();
  await signIn(customerPage, CUSTOMER_URL, CUSTOMER.email, CUSTOMER.password);
  await expect(customerPage.getByRole('heading', { name: 'Your orders' })).toBeVisible();
  await customerPage.screenshot({ path: 'e2e/screenshots/customer-home.png', fullPage: true });
  await customerCtx.close();

  // 2. Driver app
  const driverCtx = await browser.newContext();
  const driverPage = await driverCtx.newPage();
  await signIn(driverPage, DRIVER_URL, DRIVER.email, DRIVER.password);
  await expect(driverPage.getByRole('heading', { name: 'Deliveries and offers' })).toBeVisible();
  await driverPage.screenshot({ path: 'e2e/screenshots/driver-home.png', fullPage: true });
  await driverCtx.close();

  // 3. Admin app: a customer account must hit the role mismatch screen.
  const adminCtx = await browser.newContext();
  const adminPage = await adminCtx.newPage();
  await signIn(adminPage, ADMIN_URL, CUSTOMER.email, CUSTOMER.password);
  await expect(adminPage.getByText('This app is for admin accounts')).toBeVisible();
  await adminPage.screenshot({ path: 'e2e/screenshots/admin-role-mismatch.png', fullPage: true });

  // ...and the real admin gets into the dashboard.
  await adminPage.getByRole('button', { name: 'Sign out' }).click();
  await signIn(adminPage, ADMIN_URL, ADMIN.email, ADMIN.password);
  await expect(adminPage.getByRole('link', { name: 'Dashboard' })).toBeVisible();
  await adminPage.screenshot({ path: 'e2e/screenshots/admin-dashboard.png', fullPage: true });
  await adminCtx.close();
});
