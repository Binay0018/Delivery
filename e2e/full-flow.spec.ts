/**
 * Full customer -> driver -> admin delivery flow through the real UI.
 *
 * Requires the dev stack to be running: npm run dev:all -- --seed
 * Run with: npm run test:e2e
 */
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const CUSTOMER_URL = 'http://localhost:5173';
const DRIVER_URL = 'http://localhost:5174';
const ADMIN_URL = 'http://localhost:5175';
const API_URL = 'http://localhost:5002';

const CUSTOMER = { email: 'customer@bhejodost.com', password: 'Password123', name: 'Demo Customer' };
const DRIVER = { email: 'driver1@bhejodost.com', password: 'Password123', name: 'Ravi Driver' };
const ADMIN = { email: 'admin@bhejodost.com', password: 'Password123' };

const START_GEO = { latitude: 12.9716, longitude: 77.5946 };
const PICKUP_GEO = { latitude: 12.9756, longitude: 77.6068 };
const DROPOFF_GEO = { latitude: 12.9752, longitude: 77.6036 };
const FAR_GEO = { latitude: PICKUP_GEO.latitude + 0.0035, longitude: PICKUP_GEO.longitude };

const SCREENSHOTS = path.resolve('e2e/screenshots');
mkdirSync(SCREENSHOTS, { recursive: true });

type Captured = {
  consoleErrors: string[];
  pageErrors: string[];
  requestFailures: string[];
  expectedRequestFailures: string[];
  serverErrors: string[];
  expectedClientErrors: string[];
};

function isExpectedAbortedRequest(errorText: string) {
  // Full-page navigations during the flow can cancel in-flight resource loads
  // (map tiles, notification refresh). Real network failures use other codes.
  return errorText === 'net::ERR_ABORTED';
}

function trackPage(page: Page, label: string): Captured {
  const captured: Captured = {
    consoleErrors: [],
    pageErrors: [],
    requestFailures: [],
    expectedRequestFailures: [],
    serverErrors: [],
    expectedClientErrors: [],
  };

  page.on('console', (message) => {
    if (message.type() === 'error') {
      captured.consoleErrors.push(`${label}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    captured.pageErrors.push(`${label}: ${error.message}`);
  });
  page.on('requestfailed', (request) => {
    const errorText = request.failure()?.errorText || 'failed';
    const message = `${label}: ${request.method()} ${request.url()} (${errorText})`;
    if (isExpectedAbortedRequest(errorText)) {
      captured.expectedRequestFailures.push(message);
    } else {
      captured.requestFailures.push(message);
    }
  });
  page.on('response', (response) => {
    const status = response.status();
    if (status >= 500) {
      captured.serverErrors.push(
        `${label}: ${status} ${response.request().method()} ${response.url()}`,
      );
    } else if (status >= 400) {
      captured.expectedClientErrors.push(
        `${label}: ${status} ${response.request().method()} ${response.url()}`,
      );
    }
  });

  return captured;
}

const overflowFindings: string[] = [];

async function capture(page: Page, name: string, { responsive = false } = {}) {
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SCREENSHOTS, `${name}.png`), fullPage: true });

  if (!responsive) return;

  const original = page.viewportSize() || { width: 1280, height: 800 };
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: width === 360 ? 780 : 800 });
    await page.waitForTimeout(200);
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    console.log(
      `[visual] ${name} @ ${width}px: scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth}`,
    );
    if (metrics.scrollWidth > metrics.innerWidth + 1) {
      overflowFindings.push(
        `${name} @ ${width}px overflows horizontally by ${metrics.scrollWidth - metrics.innerWidth}px`,
      );
    }
    await page.screenshot({
      path: path.join(SCREENSHOTS, `${name}-${width}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize(original);
}

async function signIn(page: Page, url: string, email: string, password: string) {
  await page.goto(url);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function firstVisibleAlertText(page: Page): Promise<string> {
  return page
    .evaluate(() => {
      const alerts = Array.from(document.querySelectorAll('[role="alert"]'));
      const visible = alerts.find((element) => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          rect.width > 0 &&
          rect.height > 0
        );
      });
      return visible ? (visible.textContent || '').trim() : '';
    })
    .catch(() => '');
}

async function lastSentTime(page: Page): Promise<string> {
  const text = await page.locator('.gps-status').innerText().catch(() => '');
  const match = text.match(/Last sent ([0-9:]+)/);
  return match ? match[1] : '';
}

async function acceptedPingTimes(page: Page): Promise<{ lastSent: string; mapFix: string }> {
  const pill = await page.locator('.map-card .live-pill').innerText().catch(() => '');
  const mapMatch = pill.match(/GPS\s+([0-9:]+)/);
  return {
    lastSent: await lastSentTime(page),
    mapFix: mapMatch ? mapMatch[1] : '',
  };
}

async function moveAndWaitForAcceptedPing(
  context: BrowserContext,
  page: Page,
  coordinates: { latitude: number; longitude: number },
  label: string,
) {
  const before = await acceptedPingTimes(page);
  await context.setGeolocation(coordinates);
  await expect(page.locator('.gps-status')).toContainText(
    `${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`,
  );
  // Server-accepted pings are reflected in two independent UI surfaces:
  // the hook's "Last sent" acknowledgement and the map's broadcast GPS fix.
  let acceptedVia = '';
  await expect
    .poll(
      async () => {
        const current = await acceptedPingTimes(page);
        const lastSentChanged = Boolean(current.lastSent && current.lastSent !== before.lastSent);
        const mapFixChanged = Boolean(current.mapFix && current.mapFix !== before.mapFix);
        if (lastSentChanged || mapFixChanged) {
          acceptedVia = [lastSentChanged ? `last-sent=${current.lastSent}` : '', mapFixChanged ? `map-fix=${current.mapFix}` : '']
            .filter(Boolean)
            .join(',');
          return acceptedVia;
        }
        return null;
      },
      { timeout: 12000, message: `waiting for accepted GPS ping: ${label}` },
    )
    .not.toBeNull();
  console.log(`[e2e] accepted GPS ping (${label}) via ${acceptedVia}`);
  await expect(
    page.getByRole('alert').filter({ hasText: /Location update rejected as implausible/i }),
  ).toHaveCount(0);
}

async function registerPendingDriver(name: string, { complete }: { complete: boolean }) {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const email = `e2e-${complete ? 'approvable' : 'missing'}-${suffix}@example.com`;
  const registerRes = await fetch(`${API_URL}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'Password123', role: 'driver' }),
  });
  const registerBody = await registerRes.json();
  if (!registerRes.ok) {
    throw new Error(`Could not register driver ${email}: ${JSON.stringify(registerBody)}`);
  }
  const token = registerBody.data?.accessToken;
  if (!token) throw new Error(`No access token returned for ${email}`);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const profileRes = await fetch(`${API_URL}/api/v1/drivers/me/profile`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      vehicleType: 'two_wheeler',
      vehicleNumber: `KA09${suffix}`.toUpperCase().slice(0, 20),
      licenseNumber: `DL-${suffix.toUpperCase()}`.slice(0, 30),
    }),
  });
  if (!profileRes.ok) {
    throw new Error(`Could not update profile for ${email}: ${await profileRes.text()}`);
  }

  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const docs = complete
    ? ['driving_license', 'vehicle_rc', 'insurance']
    : ['driving_license', 'vehicle_rc'];
  for (const kind of docs) {
    const uploadRes = await fetch(`${API_URL}/api/v1/drivers/me/documents`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        kind,
        fileName: `${kind}.png`,
        mimeType: 'image/png',
        contentBase64: png,
      }),
    });
    if (!uploadRes.ok) {
      throw new Error(`Could not upload ${kind} for ${email}: ${await uploadRes.text()}`);
    }
  }
  console.log(`[e2e] provisioned pending driver ${name} (${email}), complete docs: ${complete}`);
  return { name, email };
}

async function apiLogin(email: string, password: string) {
  const res = await fetch(`${API_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`API login failed for ${email}: ${JSON.stringify(body)}`);
  return body.data.accessToken as string;
}

async function cleanupStaleState() {
  const adminToken = await apiLogin(ADMIN.email, ADMIN.password);
  const driverToken = await apiLogin(DRIVER.email, DRIVER.password);
  const customerToken = await apiLogin(CUSTOMER.email, CUSTOMER.password);

  const activeStatuses = new Set(['pending', 'assigned', 'picked_up', 'in_transit']);
  const ordersRes = await fetch(`${API_URL}/api/v1/orders?limit=100`, {
    headers: { Authorization: `Bearer ${driverToken}` },
  });
  const ordersBody = await ordersRes.json();
  for (const order of (ordersBody.data?.orders || []).filter((item: { status: string }) =>
    activeStatuses.has(item.status),
  )) {
    const cancelRes = await fetch(`${API_URL}/api/v1/orders/${order.id}/cancel`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: 'E2E cleanup of stale active delivery' }),
    });
    if (!cancelRes.ok) {
      console.warn(`[e2e] stale order cleanup skipped ${order.orderNumber}: ${await cancelRes.text()}`);
    } else {
      console.log(`[e2e] cleaned up stale active order ${order.orderNumber}`);
    }
  }

  // A previous cancelled test order can leave a cancellation fee that blocks
  // new bookings. Settle it through the same mock gateway the UI uses.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const settleRes = await fetch(`${API_URL}/api/v1/payments/dues/settle`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    const settleBody = await settleRes.json();
    if (!settleRes.ok || settleBody.data?.settled || !settleBody.data?.payment) break;
    const paymentId = settleBody.data.payment.id || settleBody.data.payment._id;
    const payRes = await fetch(`${API_URL}/api/v1/mock-gateway/payments/${paymentId}/action`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${customerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'success' }),
    });
    if (!payRes.ok) throw new Error(`Could not settle outstanding due: ${await payRes.text()}`);
    console.log(`[e2e] settled outstanding cancellation fee (${paymentId})`);
  }
}

test('customer, driver and admin complete a delivery end to end', async ({ browser }) => {
  test.setTimeout(300000);

  await cleanupStaleState();

  // Each run provisions its own pending drivers through the public API so the
  // admin approval step is repeatable even after demo pending drivers are used.
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
  const missingDriver = await registerPendingDriver(`E2E Missing ${runId}`, { complete: false });
  const approvableDriver = await registerPendingDriver(`E2E Approvable ${runId}`, { complete: true });

  const customerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const driverContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ['geolocation'],
    geolocation: START_GEO,
  });
  const adminContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });

  const customerPage = await customerContext.newPage();
  const driverPage = await driverContext.newPage();
  const adminPage = await adminContext.newPage();

  const captured: Captured[] = [
    trackPage(customerPage, 'customer'),
    trackPage(driverPage, 'driver'),
    trackPage(adminPage, 'admin'),
  ];

  try {
    // -------------------------------------------------------------------------
    // Admin: login error, dashboard, reject missing-doc driver, approve another
    // -------------------------------------------------------------------------
    await adminPage.goto(ADMIN_URL);
    await expect(adminPage.getByRole('heading', { name: 'Admin sign in' })).toBeVisible();
    await capture(adminPage, 'admin-login', { responsive: true });

    await adminPage.getByLabel('Email').fill(ADMIN.email);
    await adminPage.getByLabel('Password', { exact: true }).fill('WrongPassword1');
    await adminPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    const loginAlert = adminPage.getByRole('alert').first();
    await expect(loginAlert).toBeVisible();
    const loginErrorText = (await loginAlert.innerText()).trim();
    expect(loginErrorText.length).toBeGreaterThan(3);
    console.log(`[e2e] login error message: ${loginErrorText}`);
    await capture(adminPage, 'admin-login-error');

    await adminPage.getByLabel('Password', { exact: true }).fill(ADMIN.password);
    await adminPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(adminPage.getByRole('link', { name: 'Dashboard' })).toBeVisible();
    await capture(adminPage, 'admin-dashboard', { responsive: true });

    await adminPage.goto(`${ADMIN_URL}/this-route-does-not-exist`);
    await expect(adminPage.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await capture(adminPage, 'admin-not-found');

    await adminPage.goto(`${ADMIN_URL}/drivers`);
    await expect(adminPage.getByRole('table')).toBeVisible();
    await capture(adminPage, 'admin-drivers', { responsive: true });

    const pendingRows = adminPage.locator('tbody tr');
    await expect(pendingRows.first()).toBeVisible();

    const missingRow = pendingRows.filter({ hasText: missingDriver.name });
    await expect(missingRow).toBeVisible({ timeout: 15000 });
    await expect(missingRow).toContainText('Missing');
    await missingRow.getByRole('button', { name: 'Review' }).click();
    const reviewDialog = adminPage.getByRole('dialog', { name: /Review: / });
    await expect(reviewDialog).toBeVisible();
    await expect(reviewDialog.getByText('Cannot approve yet.')).toBeVisible();
    const disabledApprove = reviewDialog.getByRole('button', { name: 'Approve driver' });
    await expect(disabledApprove).toBeDisabled();
    await capture(adminPage, 'admin-driver-review-missing-doc');

    await reviewDialog.getByRole('button', { name: 'Reject', exact: true }).click();
    const rejectDialog = adminPage.getByRole('dialog', { name: 'Reject driver' });
    await expect(rejectDialog).toBeVisible();
    await rejectDialog
      .getByPlaceholder('Reason for rejection...')
      .fill('Insurance document is missing; please upload and reapply.');
    await expect(rejectDialog.getByRole('button', { name: 'Reject driver' })).toBeEnabled();
    await capture(adminPage, 'admin-driver-reject-dialog');
    await rejectDialog.getByRole('button', { name: 'Reject driver' }).click();
    await expect(rejectDialog).toBeHidden();
    await expect(adminPage.getByText('Driver rejected')).toBeVisible();
    await capture(adminPage, 'admin-driver-rejected');
    await reviewDialog.getByRole('button', { name: 'Close dialog' }).click();
    await expect(reviewDialog).toBeHidden();

    // Table refresh after rejection; locate the freshly provisioned driver whose documents are complete.
    await expect(adminPage.getByRole('table')).toBeVisible();
    const approvableRow = pendingRows.filter({ hasText: approvableDriver.name });
    await expect(approvableRow).toBeVisible({ timeout: 15000 });
    await expect(approvableRow).toContainText('Present');
    await expect(approvableRow).not.toContainText('Missing');
    console.log(`[e2e] approving driver row: ${approvableDriver.name}`);
    await approvableRow.getByRole('button', { name: 'Review' }).click();
    const reviewDialog2 = adminPage.getByRole('dialog', { name: /Review: / });
    await expect(reviewDialog2).toBeVisible();
    const approveButton = reviewDialog2.getByRole('button', { name: 'Approve driver' });
    await expect(approveButton).toBeEnabled();
    await capture(adminPage, 'admin-driver-review-approvable');
    await approveButton.click();
    const confirmApproveDialog = adminPage.getByRole('dialog', { name: 'Approve driver' });
    await expect(confirmApproveDialog).toBeVisible();
    await confirmApproveDialog.getByRole('button', { name: 'Approve driver' }).click();
    await expect(adminPage.getByText('Driver approved')).toBeVisible();
    await expect(confirmApproveDialog).toBeHidden();
    await capture(adminPage, 'admin-driver-approved');
    await reviewDialog2.getByRole('button', { name: 'Close dialog' }).click();
    await expect(reviewDialog2).toBeHidden();

    // -------------------------------------------------------------------------
    // Driver: login and go Online
    // -------------------------------------------------------------------------
    await driverPage.goto(DRIVER_URL);
    await expect(driverPage.getByRole('heading', { name: 'Every delivery, on the map.' })).toBeVisible();
    await capture(driverPage, 'driver-login', { responsive: true });

    await signIn(driverPage, DRIVER_URL, DRIVER.email, DRIVER.password);
    await expect(driverPage.getByRole('heading', { name: 'Deliveries and offers' })).toBeVisible();
    await expect(driverPage.getByText('Ravi Driver').first()).toBeVisible();

    const availabilityButton = driverPage.getByRole('button', { name: /^Go (online|offline)$/ });
    await expect(availabilityButton).toBeEnabled({ timeout: 10000 });
    if ((await availabilityButton.innerText()).trim() === 'Go online') {
      await availabilityButton.click();
    }
    await expect(driverPage.getByRole('heading', { name: 'Online' })).toBeVisible({ timeout: 15000 });
    await capture(driverPage, 'driver-home', { responsive: true });

    await driverPage.goto(`${DRIVER_URL}/this-route-does-not-exist`);
    await expect(driverPage.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await driverPage.goto(DRIVER_URL);
    await expect(driverPage.getByRole('heading', { name: 'Online' })).toBeVisible();

    // -------------------------------------------------------------------------
    // Customer: login, book MG Road -> Church Street online order
    // -------------------------------------------------------------------------
    await customerPage.goto(CUSTOMER_URL);
    await expect(
      customerPage.getByRole('heading', { name: 'Send it. Track it. Done.' }),
    ).toBeVisible();
    await capture(customerPage, 'customer-login', { responsive: true });

    await signIn(customerPage, CUSTOMER_URL, CUSTOMER.email, CUSTOMER.password);
    await expect(customerPage.getByRole('heading', { name: 'Your orders' })).toBeVisible();
    await expect(customerPage.getByText(CUSTOMER.name).first()).toBeVisible();
    await capture(customerPage, 'customer-home', { responsive: true });

    await customerPage.goto(`${CUSTOMER_URL}/this-route-does-not-exist`);
    await expect(customerPage.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await customerPage.goto(CUSTOMER_URL);
    await expect(customerPage.getByRole('heading', { name: 'Your orders' })).toBeVisible();

    await customerPage.getByRole('link', { name: 'Book', exact: true }).click();
    await expect(customerPage.getByRole('heading', { name: 'Book a delivery' })).toBeVisible();
    await capture(customerPage, 'customer-booking', { responsive: true });

    await customerPage.getByLabel('Pickup address').fill('MG Road');
    await customerPage
      .getByRole('option', { name: /^MG Road, Bengaluru/ })
      .first()
      .click();
    await customerPage.getByLabel('Dropoff address').fill('Church Street');
    await customerPage
      .getByRole('option', { name: /^Church Street, Bengaluru/ })
      .first()
      .click();

    await customerPage.getByLabel('Weight in kg (optional)').fill('2');
    await customerPage.getByRole('radio', { name: /Two-wheeler/ }).check();
    await customerPage.getByLabel('Full name').fill('Asha Recipient');
    await customerPage.getByLabel('Phone').fill('+919876543210');
    await customerPage.getByLabel('Description').fill('Two kg documents and books');
    await customerPage.getByLabel('How will you pay?').selectOption('online');

    const createOrderButton = customerPage.getByRole('button', { name: 'Create order', exact: true });
    await expect(createOrderButton).toBeEnabled({ timeout: 15000 });
    await capture(customerPage, 'customer-booking-filled');
    await createOrderButton.click();

    await expect(customerPage).toHaveURL(/\/orders\/[a-f0-9]{24}/);
    const orderId = new URL(customerPage.url()).pathname.split('/').pop()!;
    await expect(customerPage.getByRole('heading', { name: 'Finding your driver...' })).toBeVisible();
    const headingText = await customerPage.locator('h1').first().innerText();
    const orderNumber = headingText.split(/\s+/)[0].trim();
    console.log(`[e2e] order ${orderNumber} (${orderId}) created`);
    await capture(customerPage, 'customer-finding-driver');

    // -------------------------------------------------------------------------
    // Driver: full-screen offer -> accept
    // -------------------------------------------------------------------------
    const offerDialog = driverPage.getByRole('dialog', { name: 'New delivery offer' });
    await expect(offerDialog).toBeVisible({ timeout: 25000 });
    await expect(offerDialog.getByText('MG Road, Bengaluru').first()).toBeVisible();
    await capture(driverPage, 'driver-offer', { responsive: true });

    await offerDialog.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(offerDialog).toBeHidden();
    await expect(
      driverPage.getByText('Offer accepted. The delivery is now assigned to you.'),
    ).toBeVisible();

    const assignedCard = driverPage.getByRole('article').filter({ hasText: orderNumber });
    await expect(assignedCard).toBeVisible();
    await assignedCard.getByRole('link', { name: 'Open delivery' }).click();
    await expect(driverPage).toHaveURL(new RegExp(`/orders/${orderId}`));
    await expect(driverPage.getByRole('heading', { name: new RegExp(orderNumber) })).toBeVisible();

    // Customer sees the driver card and pickup OTP.
    await expect(customerPage.getByText('Driver assigned')).toBeVisible({ timeout: 15000 });
    await expect(customerPage.getByRole('heading', { name: DRIVER.name })).toBeVisible();
    const pickupOtpRegion = customerPage.getByRole('region', { name: 'Pickup OTP' });
    await expect(pickupOtpRegion).toBeVisible();
    const pickupOtp = (await pickupOtpRegion.getByRole('heading').innerText()).trim();
    expect(pickupOtp).toMatch(/^\d{4}$/);
    console.log(`[e2e] pickup OTP issued: ${pickupOtp}`);
    await capture(customerPage, 'customer-driver-assigned-pickup-otp');

    // Wait for the simulator's one-time at-pickup ping, then start browser GPS.
    await driverPage.waitForTimeout(3500);
    await driverPage.getByRole('button', { name: 'Start sharing location' }).click();
    await expect(driverPage.locator('.gps-status')).toContainText(
      `${START_GEO.latitude.toFixed(5)}, ${START_GEO.longitude.toFixed(5)}`,
    );

    // Move to the real pickup point (the order uses geocoded MG Road) and wait
    // for the server to accept a fresh ping.
    await driverContext.setGeolocation(PICKUP_GEO);
    await expect(driverPage.locator('.gps-status')).toContainText(
      `${PICKUP_GEO.latitude.toFixed(5)}, ${PICKUP_GEO.longitude.toFixed(5)}`,
    );
    await expect(driverPage.locator('.gps-status')).toContainText('Last sent', { timeout: 12000 });
    await expect(driverPage.locator('.gps-status')).not.toContainText('Sending GPS...');
    // Let the pickup ping settle and clear any transient error from the demo-coordinate jump.
    await driverPage.waitForTimeout(800);
    await expect(
      driverPage.getByRole('alert').filter({ hasText: /Location update rejected as implausible/i }),
    ).toHaveCount(0);

    // Far pickup: move ~390m away at a plausible speed, then try to confirm pickup.
    await driverPage.waitForTimeout(13500);
    await moveAndWaitForAcceptedPing(driverContext, driverPage, FAR_GEO, 'far pickup');

    const otpInput = driverPage.getByLabel('4-digit OTP code');
    await otpInput.fill(pickupOtp === '0000' ? '1111' : '0000');
    await driverPage.getByRole('button', { name: 'Confirm pickup' }).click();
    const farAlert = driverPage.getByRole('alert').filter({ hasText: /from the pickup point/i });
    await expect(farAlert).toBeVisible();
    await expect(farAlert).toContainText('Move within 300 m to continue');
    console.log(`[e2e] far pickup geofence message: ${(await farAlert.innerText()).trim()}`);
    await capture(driverPage, 'driver-pickup-geofence-far');

    // Return to pickup at a plausible speed (~107 km/h over ~390m in 13s).
    await driverPage.waitForTimeout(13500);
    await moveAndWaitForAcceptedPing(driverContext, driverPage, PICKUP_GEO, 'near pickup');

    // Wrong OTP, then the correct OTP.
    const wrongOtp = pickupOtp === '0000' ? '1111' : '0000';
    await otpInput.fill(wrongOtp);
    await driverPage.getByRole('button', { name: 'Confirm pickup' }).click();
    const wrongOtpAlert = driverPage.getByRole('alert').filter({ hasText: /Invalid OTP/i });
    await expect(wrongOtpAlert).toBeVisible();
    await expect(driverPage.getByText('4 attempt(s) left.')).toBeVisible();
    console.log(`[e2e] wrong OTP message: ${(await wrongOtpAlert.innerText()).trim()}`);
    await capture(driverPage, 'driver-pickup-wrong-otp');

    await otpInput.fill(pickupOtp);
    await driverPage.getByRole('button', { name: 'Confirm pickup' }).click();
    await expect(driverPage.getByRole('heading', { name: 'Start transit' })).toBeVisible();
    await capture(driverPage, 'driver-picked-up');

    await driverPage.getByRole('button', { name: 'Start transit' }).click();
    await expect(driverPage.getByRole('heading', { name: 'Mark delivered' })).toBeVisible();

    // Customer sees delivery OTP and pays through mock checkout.
    const deliveryOtpRegion = customerPage.getByRole('region', { name: 'Delivery OTP' });
    await expect(deliveryOtpRegion).toBeVisible({ timeout: 15000 });
    const deliveryOtp = (await deliveryOtpRegion.getByRole('heading').innerText()).trim();
    expect(deliveryOtp).toMatch(/^\d{4}$/);
    console.log(`[e2e] delivery OTP issued: ${deliveryOtp}`);
    await capture(customerPage, 'customer-delivery-otp');

    await customerPage.getByRole('button', { name: 'Pay now' }).click();
    await expect(customerPage).toHaveURL(/\/mock-checkout\//);
    await expect(customerPage.getByRole('heading', { name: 'Complete payment' })).toBeVisible();
    await capture(customerPage, 'customer-mock-checkout');
    await customerPage.getByRole('button', { name: 'Pay success' }).click();
    await expect(customerPage).toHaveURL(new RegExp(`/orders/${orderId}`));
    const onlinePaymentCard = customerPage
      .locator('section')
      .filter({ has: customerPage.getByRole('heading', { name: 'Online payment' }) });
    await expect(onlinePaymentCard.getByText(/Status:\s*paid/i)).toBeVisible({ timeout: 15000 });
    await capture(customerPage, 'customer-payment-paid');

    // Driver moves to drop-off geolocation and delivers with the delivery OTP.
    await driverContext.setGeolocation(DROPOFF_GEO);
    await expect(driverPage.locator('.gps-status')).toContainText(
      `${DROPOFF_GEO.latitude.toFixed(5)}, ${DROPOFF_GEO.longitude.toFixed(5)}`,
    );
    await driverPage.waitForTimeout(6000);

    let delivered = false;
    for (let attempt = 1; attempt <= 10 && !delivered; attempt += 1) {
      await otpInput.fill(deliveryOtp);
      await driverPage.getByRole('button', { name: 'Mark delivered' }).click();
      await expect
        .poll(
          async () => {
            if (await driverPage.getByRole('heading', { name: 'Delivered', exact: true }).isVisible().catch(() => false)) {
              return 'delivered';
            }
            return (await firstVisibleAlertText(driverPage)) || 'pending';
          },
          { timeout: 8000 },
        )
        .not.toBe('pending');

      if (await driverPage.getByRole('heading', { name: 'Delivered', exact: true }).isVisible().catch(() => false)) {
        delivered = true;
        break;
      }
      const alertText = await firstVisibleAlertText(driverPage);
      console.log(`[e2e] delivery attempt ${attempt} rejected: ${alertText}`);
      if (/from the drop point/i.test(alertText) || /stale/i.test(alertText)) {
        await driverPage.waitForTimeout(6000);
        continue;
      }
      throw new Error(`Unexpected delivery error: ${alertText}`);
    }
    expect(delivered, 'driver marked order delivered with delivery OTP').toBe(true);
    await expect(driverPage.getByRole('heading', { name: 'Delivered', exact: true })).toBeVisible();
    await expect(driverPage.getByText('This delivery is complete. Great work!')).toBeVisible();
    await capture(driverPage, 'driver-delivered');

    // Customer rates the driver.
    await expect(customerPage.getByRole('heading', { name: 'Rate your driver' })).toBeVisible({
      timeout: 15000,
    });
    await customerPage.getByLabel('Rating').selectOption('5');
    await customerPage
      .getByLabel('Comment (optional)')
      .fill('Great delivery, careful handling.');
    await capture(customerPage, 'customer-rating-form');
    await customerPage.getByRole('button', { name: 'Submit rating' }).click();
    await expect(customerPage.getByText(/Thanks! Your rating for Ravi Driver was submitted/)).toBeVisible();
    await capture(customerPage, 'customer-rated');

    // Admin sees delivered order, paid payment, and rating.
    await adminPage.goto(`${ADMIN_URL}/orders`);
    await expect(adminPage.getByRole('table')).toBeVisible();
    const orderLink = adminPage.getByRole('link', { name: orderNumber });
    await expect(orderLink).toBeVisible({ timeout: 15000 });
    await orderLink.click();
    await expect(adminPage).toHaveURL(new RegExp(`/orders/${orderId}`));
    await expect(adminPage.getByRole('heading', { name: new RegExp(orderNumber) })).toBeVisible();
    await expect(adminPage.getByRole('region', { name: 'Payment' })).toContainText('paid');
    await expect(adminPage.getByRole('region', { name: 'Rating' })).toContainText('5 / 5');
    await expect(adminPage.getByRole('region', { name: 'Rating' })).toContainText(
      'Great delivery, careful handling.',
    );
    await capture(adminPage, 'admin-order-delivered-rated');

    // Print captured browser diagnostics and assert no unexpected failures.
    const consoleErrors = captured.flatMap((item) => item.consoleErrors);
    const unexpectedConsoleErrors = consoleErrors.filter(
      (message) =>
        !/Failed to load resource: the server responded with a status of (400|401|422)/.test(message),
    );
    const pageErrors = captured.flatMap((item) => item.pageErrors);
    const requestFailures = captured.flatMap((item) => item.requestFailures);
    const expectedRequestFailures = captured.flatMap((item) => item.expectedRequestFailures);
    const serverErrors = captured.flatMap((item) => item.serverErrors);
    const expectedClientErrors = captured.flatMap((item) => item.expectedClientErrors);
    console.log(`[e2e] console errors (${consoleErrors.length}):`, JSON.stringify(consoleErrors, null, 2));
    console.log(`[e2e] page errors (${pageErrors.length}):`, JSON.stringify(pageErrors, null, 2));
    console.log(
      `[e2e] failed network requests (${requestFailures.length}):`,
      JSON.stringify(requestFailures, null, 2),
    );
    console.log(
      `[e2e] expected aborted requests (${expectedRequestFailures.length}):`,
      JSON.stringify(expectedRequestFailures, null, 2),
    );
    console.log(`[e2e] 5xx responses (${serverErrors.length}):`, JSON.stringify(serverErrors, null, 2));
    console.log(
      `[e2e] expected 4xx responses (${expectedClientErrors.length}):`,
      JSON.stringify(expectedClientErrors, null, 2),
    );
    console.log(`[e2e] responsive overflow findings (${overflowFindings.length}):`, JSON.stringify(overflowFindings, null, 2));

    expect(pageErrors, 'uncaught page errors').toEqual([]);
    expect(serverErrors, '5xx API responses').toEqual([]);
    expect(requestFailures, 'failed network requests').toEqual([]);
    expect(unexpectedConsoleErrors, 'browser console errors').toEqual([]);
    expect(overflowFindings, 'horizontal overflow at 1280px/360px').toEqual([]);
  } finally {
    await customerContext.close();
    await driverContext.close();
    await adminContext.close();
  }
});
