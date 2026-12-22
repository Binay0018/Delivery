#!/usr/bin/env node
/**
 * End-to-end API + Socket.IO smoke test for BhejoDost.
 *
 * Runs against a live backend (default http://localhost:5002) with the demo
 * data seeded (`npm run seed:demo`). Creates its own fresh customer, drivers
 * and orders so it is safe to run repeatedly.
 *
 * Usage:
 *   npm run smoke                   (root, uses scripts/smoke-e2e.mjs)
 *   node scripts/smoke-e2e.mjs
 *
 * Exit code 0 = every step passed, 1 = at least one FAIL.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = (process.env.SMOKE_API_URL || 'http://localhost:5002').replace(/\/+$/, '');
const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

// ---------------------------------------------------------------------------
// Environment (secrets for webhook signing / short-lived JWTs come from .env)
// ---------------------------------------------------------------------------
function loadEnvFile(file) {
  const values = {};
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return values;
  }
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || line.trim().startsWith('#')) continue;
    values[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
  return values;
}
const backendEnv = loadEnvFile(path.join(root, 'backend', '.env'));
function envValue(name, fallback = '') {
  const override = process.env[name];
  if (override !== undefined && override !== '') return override;
  return backendEnv[name] || fallback;
}
const NODE_ENV = envValue('NODE_ENV', 'development');
// Same development fallback the API uses when the secret is not configured.
const PAYMENT_WEBHOOK_SECRET =
  envValue('PAYMENT_WEBHOOK_SECRET') || `dev-only-payment-webhook-secret-${NODE_ENV}`;
const JWT_ACCESS_SECRET = envValue('JWT_ACCESS_SECRET');
const JWT_ISSUER = envValue('JWT_ISSUER', 'bhejodost-api');
const JWT_AUDIENCE = envValue('JWT_AUDIENCE', 'bhejodost-clients');

// ---------------------------------------------------------------------------
// Tiny test harness
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}${detail ? `  [${detail}]` : ''}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ''}`);
  }
  return !!condition;
}

async function step(number, title, fn) {
  console.log(`\n--- Step ${number}: ${title} ---`);
  try {
    await fn();
  } catch (error) {
    failed += 1;
    failures.push(`Step ${number}: ${title}`);
    console.log(`FAIL  Step ${number} crashed: ${error?.message || error}`);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
async function api(method, pathname, { token, body, headers } = {}) {
  const res = await fetch(`${API}${pathname}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers || {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return { status: res.status, json, text };
}

function code(res) {
  return res.json?.error?.code || '';
}

const idOf = (entity) => entity?.id || entity?._id;

async function login(email, password) {
  const res = await api('POST', '/api/v1/auth/login', { body: { email, password } });
  if (res.status !== 200) throw new Error(`login ${email} failed: HTTP ${res.status} ${res.text}`);
  return { token: res.json.data.accessToken, user: res.json.data.user };
}

async function register(name, email, role) {
  const res = await api('POST', '/api/v1/auth/register', {
    body: { name, email, password: 'Password123', role },
  });
  if (res.status !== 201) throw new Error(`register ${email} failed: HTTP ${res.status} ${res.text}`);
  return { token: res.json.data.accessToken, user: res.json.data.user };
}

// ---------------------------------------------------------------------------
// Socket helpers
// ---------------------------------------------------------------------------
function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const socket = io(API, { auth: { token }, transports: ['websocket'], reconnection: false });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('socket connect timeout'));
    }, 10000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function waitForEvent(socket, event, { timeout = 15000, predicate = () => true } = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timeout waiting for socket event "${event}"`));
    }, timeout);
    function handler(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}

function emitAck(socket, event, payload, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`ack timeout for "${event}"`)), timeout);
    socket.emit(event, payload, (ack) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}

// Short-lived access token (same claims as the API) for the expiry test.
function base64url(input) {
  return Buffer.from(input).toString('base64url');
}
function signShortLivedToken(userId, role, seconds = 2) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = base64url(
    JSON.stringify({
      sub: String(userId),
      role,
      type: 'access',
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      jti: crypto.randomUUID(),
      iat: now,
      exp: now + seconds,
    }),
  );
  const signature = crypto
    .createHmac('sha256', JWT_ACCESS_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

// ---------------------------------------------------------------------------
// Shared state across steps
// ---------------------------------------------------------------------------
const PICKUP = { address: 'MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 };
// ~420 m from the pickup so a real drive between them stays plausible.
const DROPOFF = { address: 'Church Street, Bengaluru', lat: 12.973, lng: 77.5982 };
// ~325 m from the pickup: outside the 300 m geofence but reachable by "driving".
const FAR_AWAY = { lat: 12.9716, lng: 77.5976 };

const state = {
  admin: null,
  customer: null,
  driver: null, // approved driver used for deliveries
  driverSocket: null,
  customerSocket: null,
  offerQueue: [],
  rejectedDriverId: null,
  incompleteDriverId: null,
  lastPing: null,
  orders: {},
};

// ---------------------------------------------------------------------------
// Step 0 (setup): accounts, sockets, demo data sanity
// ---------------------------------------------------------------------------
await step(0, 'setup: logins, fresh driver with documents, sockets', async () => {
  state.admin = await login('admin@bhejodost.com', 'Password123');
  check('admin login', !!state.admin.token, 'HTTP 200');

  state.customer = await register(`Smoke Customer ${suffix}`, `smoke-customer-${suffix}@example.com`, 'customer');
  check('fresh customer registered', !!state.customer.token, `smoke-customer-${suffix}@example.com`);

  // Fresh driver with a complete profile + documents.
  const driverAccount = await register(`Smoke Driver ${suffix}`, `smoke-driver-${suffix}@example.com`, 'driver');
  state.driver = { ...driverAccount, email: `smoke-driver-${suffix}@example.com` };
  const profile = await api('PUT', '/api/v1/drivers/me/profile', {
    token: state.driver.token,
    body: { vehicleType: 'two_wheeler', vehicleNumber: 'KA01SM1234', licenseNumber: 'DL-SMOKE-1234' },
  });
  check('driver profile saved', profile.status === 200, `HTTP ${profile.status}`);
  for (const kind of ['driving_license', 'vehicle_rc', 'insurance']) {
    const doc = await api('POST', '/api/v1/drivers/me/documents', {
      token: state.driver.token,
      body: {
        kind,
        fileName: `${kind}.pdf`,
        mimeType: 'application/pdf',
        contentBase64: Buffer.from(`%PDF-1.4 smoke test document for ${kind}`).toString('base64'),
      },
    });
    check(`driver document uploaded: ${kind}`, doc.status === 201, `HTTP ${doc.status} ${doc.status === 201 ? '' : code(doc)}`);
  }

  // Second driver: complete docs, used for rejection.
  const rejectAccount = await register(`Smoke Reject ${suffix}`, `smoke-reject-${suffix}@example.com`, 'driver');
  await api('PUT', '/api/v1/drivers/me/profile', {
    token: rejectAccount.token,
    body: { vehicleType: 'two_wheeler', vehicleNumber: 'KA02SM1234', licenseNumber: 'DL-SMOKE-5678' },
  });
  for (const kind of ['driving_license', 'vehicle_rc', 'insurance']) {
    await api('POST', '/api/v1/drivers/me/documents', {
      token: rejectAccount.token,
      body: {
        kind,
        fileName: `${kind}.pdf`,
        mimeType: 'application/pdf',
        contentBase64: Buffer.from(`%PDF-1.4 smoke reject document for ${kind}`).toString('base64'),
      },
    });
  }
  state.rejectedDriverId = rejectAccount.user.id;

  // Third driver: incomplete docs (missing insurance), must not be approvable.
  const incomplete = await register(`Smoke Incomplete ${suffix}`, `smoke-incomplete-${suffix}@example.com`, 'driver');
  await api('PUT', '/api/v1/drivers/me/profile', {
    token: incomplete.token,
    body: { vehicleType: 'two_wheeler', vehicleNumber: 'KA03SM1234', licenseNumber: 'DL-SMOKE-9012' },
  });
  for (const kind of ['driving_license', 'vehicle_rc']) {
    await api('POST', '/api/v1/drivers/me/documents', {
      token: incomplete.token,
      body: {
        kind,
        fileName: `${kind}.pdf`,
        mimeType: 'application/pdf',
        contentBase64: Buffer.from(`%PDF-1.4 smoke incomplete document for ${kind}`).toString('base64'),
      },
    });
  }
  state.incompleteDriverId = incomplete.user.id;

  state.driverSocket = await connectSocket(state.driver.token);
  state.driverSocket.on('order:offer', (payload) => state.offerQueue.push(payload));
  check('driver socket connected', state.driverSocket.connected);

  state.customerSocket = await connectSocket(state.customer.token);
  check('customer socket connected', state.customerSocket.connected);
});

// ---------------------------------------------------------------------------
// Step 1: admin driver approval
// ---------------------------------------------------------------------------
await step(1, 'admin approves/rejects drivers; incomplete driver cannot be approved', async () => {
  const pending = await api('GET', '/api/v1/admin/drivers?approvalStatus=pending', { token: state.admin.token });
  check('admin lists pending drivers', pending.status === 200 && Array.isArray(pending.json?.data?.drivers), `HTTP ${pending.status}`);

  const reject = await api('PATCH', `/api/v1/admin/drivers/${state.rejectedDriverId}/approval`, {
    token: state.admin.token,
    body: { status: 'rejected', reason: 'Smoke test rejection reason' },
  });
  check(
    'admin rejects a driver with a reason',
    reject.status === 200 && reject.json?.data?.driver?.approvalStatus === 'rejected',
    `HTTP ${reject.status}, status=${reject.json?.data?.driver?.approvalStatus}`,
  );

  const incomplete = await api('PATCH', `/api/v1/admin/drivers/${state.incompleteDriverId}/approval`, {
    token: state.admin.token,
    body: { status: 'approved' },
  });
  check(
    'incomplete driver cannot be approved',
    incomplete.status === 409 && code(incomplete) === 'DRIVER_PROFILE_INCOMPLETE',
    `HTTP ${incomplete.status} ${code(incomplete)}`,
  );

  const approve = await api('PATCH', `/api/v1/admin/drivers/${idOf(state.driver.user)}/approval`, {
    token: state.admin.token,
    body: { status: 'approved' },
  });
  check(
    'admin approves a driver with complete documents',
    approve.status === 200 && approve.json?.data?.driver?.approvalStatus === 'approved',
    `HTTP ${approve.status}, status=${approve.json?.data?.driver?.approvalStatus}`,
  );
});

// ---------------------------------------------------------------------------
// Step 2: driver goes online near the demo pickup
// ---------------------------------------------------------------------------
await step(2, 'approved driver goes online near the demo pickup', async () => {
  const online = await api('PATCH', '/api/v1/drivers/me/availability', {
    token: state.driver.token,
    body: { isOnline: true, lat: PICKUP.lat, lng: PICKUP.lng, accuracyMeters: 10 },
  });
  check('driver goes online', online.status === 200 && online.json?.data?.profile?.isOnline === true, `HTTP ${online.status}`);
});

// ---------------------------------------------------------------------------
// Step 3: pricing quote + tampered price
// ---------------------------------------------------------------------------
let quote = null;
await step(3, 'customer gets a quote; tampered price in order creation is rejected', async () => {
  const res = await api('POST', '/api/v1/pricing/quote', {
    token: state.customer.token,
    body: { pickup: PICKUP, dropoff: DROPOFF },
  });
  quote = res.json?.data?.quote || null;
  check(
    'quote returns vehicle prices',
    res.status === 201 && !!quote && typeof quote.pricing?.total === 'number' && quote.pricing.total > 0,
    `HTTP ${res.status}, total=${quote?.pricing?.total}, service=${quote?.serviceType}`,
  );

  const tampered = await api('POST', '/api/v1/orders', {
    token: state.customer.token,
    body: {
      pickup: PICKUP,
      dropoff: DROPOFF,
      recipient: { name: 'Smoke Recipient', phone: '+919999999999' },
      parcel: { description: 'Smoke parcel' },
      quoteId: idOf(quote),
      pricing: { total: 1 },
    },
  });
  check(
    'tampered price is rejected (strict schema)',
    tampered.status === 400,
    `HTTP ${tampered.status} ${code(tampered) || tampered.json?.error?.message || ''}`,
  );
});

// ---------------------------------------------------------------------------
// Step 4: online order -> dispatch offer -> accept (twice)
// ---------------------------------------------------------------------------
async function waitForOffer(orderId, timeout = 45000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const res = await api('GET', '/api/v1/drivers/me/offers?status=pending', { token: state.driver.token });
    const offer = (res.json?.data?.offers || []).find((o) => String(idOf(o.order)) === String(orderId));
    if (offer) return offer;
    await sleep(500);
  }
  throw new Error(`no dispatch offer for order ${orderId} within ${timeout} ms`);
}

// The offer socket event can fire during order creation, before a fresh
// listener attaches; the persistent queue listener from step 0 captures it.
async function waitForOfferEvent(orderId, timeout = 45000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = state.offerQueue.find(
      (payload) => String(payload?.order?.id || payload?.order?._id || payload?.orderId) === String(orderId),
    );
    if (found) return found;
    await sleep(250);
  }
  throw new Error(`no order:offer socket event for order ${orderId} within ${timeout} ms`);
}

async function refreshPresence() {
  const res = await api('PATCH', '/api/v1/drivers/me/availability', {
    token: state.driver.token,
    body: { isOnline: true, lat: PICKUP.lat, lng: PICKUP.lng, accuracyMeters: 10 },
  });
  if (res.status !== 200) throw new Error(`could not refresh driver presence: HTTP ${res.status} ${res.text}`);
}

async function waitUntil(fn, timeout = 10000, interval = 250) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await sleep(interval);
  }
  throw new Error(`condition not met within ${timeout} ms`);
}

// Accepts the next pending offer for an order; retries once with a newer
// offer if the first one expired between listing and accepting.
async function acceptOfferFor(orderId) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const offer = await waitForOffer(orderId);
    const res = await api('POST', `/api/v1/drivers/me/offers/${idOf(offer)}/accept`, {
      token: state.driver.token,
    });
    if (res.status === 200) return { res, offer };
    if (attempt === 1) return { res, offer };
    await sleep(1000);
  }
  throw new Error('unreachable');
}

async function createOrder(body) {
  const res = await api('POST', '/api/v1/orders', {
    token: state.customer.token,
    body,
    headers: { 'Idempotency-Key': `smoke-order-${suffix}-${Math.random().toString(36).slice(2)}` },
  });
  if (res.status !== 201) throw new Error(`create order failed: HTTP ${res.status} ${res.text}`);
  return res.json.data.order;
}

await step(4, 'online order dispatched by socket offer, driver accepts, second accept fails', async () => {
  await refreshPresence();
  const order = await createOrder({
    pickup: PICKUP,
    dropoff: DROPOFF,
    recipient: { name: 'Smoke Recipient', phone: '+919999999999' },
    parcel: { description: 'Smoke online parcel' },
    quoteId: idOf(quote),
    paymentMethod: 'online',
  });
  state.orders.online = order;
  check('online order created', !!idOf(order), `${order.orderNumber}`);

  const offerEvent = await waitForOfferEvent(idOf(order));
  check('driver socket received order:offer', !!offerEvent);

  const offer = await waitForOffer(idOf(order));
  const accept = await api('POST', `/api/v1/drivers/me/offers/${idOf(offer)}/accept`, { token: state.driver.token });
  check('driver accepts the offer', accept.status === 200 && accept.json?.data?.order?.status === 'assigned', `HTTP ${accept.status}`);

  const secondAccept = await api('POST', `/api/v1/drivers/me/offers/${idOf(offer)}/accept`, { token: state.driver.token });
  check('second accept attempt fails', secondAccept.status >= 400, `HTTP ${secondAccept.status} ${code(secondAccept)}`);

  const asCustomer = await api('GET', `/api/v1/orders/${idOf(order)}`, { token: state.customer.token });
  check('order is assigned', asCustomer.json?.data?.order?.status === 'assigned', `status=${asCustomer.json?.data?.order?.status}`);
});

// ---------------------------------------------------------------------------
// Step 5: pickup OTP flow, geofence, wrong OTP, delivery OTP, payment gate
// ---------------------------------------------------------------------------
async function readOtp(orderId) {
  const res = await api('GET', `/api/v1/orders/${orderId}/otp`, { token: state.customer.token });
  if (res.status !== 200) throw new Error(`read OTP failed: HTTP ${res.status} ${res.text}`);
  return res.json.data.otp;
}

function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// The API rejects impossible GPS jumps (MAX_PLAUSIBLE_SPEED_KPH=120), so the
// script "drives" between pings: it waits long enough for the move to be
// plausible, like a real driver would take.
async function travelTo(target) {
  if (!state.lastPing) return;
  const meters = haversineMeters(state.lastPing, target);
  // At 120 km/h a meter takes 30 ms; add 15% margin for scheduling jitter.
  const msNeeded = meters * 30 * 1.15;
  if (msNeeded > 200) {
    console.log(`      (driving ${Math.round(meters)} m, waiting ${(msNeeded / 1000).toFixed(1)} s)`);
    await sleep(msNeeded);
  }
}

async function pingLocation(orderId, lat, lng, { viaSocket = false } = {}) {
  await travelTo({ lat, lng });
  let res;
  if (viaSocket) {
    const ack = await emitAck(state.driverSocket, 'location:update', { orderId, lat, lng, accuracyMeters: 10 });
    res = { status: ack?.ok ? 200 : 400, ack };
  } else {
    res = await api('POST', `/api/v1/orders/${orderId}/location`, {
      token: state.driver.token,
      body: { lat, lng, accuracyMeters: 10 },
    });
  }
  if (res.status < 300) state.lastPing = { lat, lng };
  return res;
}

async function advance(orderId, status, extra = {}) {
  return api('PATCH', `/api/v1/orders/${orderId}/status`, {
    token: state.driver.token,
    body: { status, ...extra },
    headers: { 'Idempotency-Key': `smoke-status-${suffix}-${Math.random().toString(36).slice(2)}` },
  });
}

await step(5, 'pickup: geofence, wrong OTP, right OTP, delivery OTP, payment gate', async () => {
  const orderId = idOf(state.orders.online);
  const pickupOtp = await readOtp(orderId);
  check('customer reads the pickup OTP', pickupOtp?.purpose === 'pickup' && /^\d{4}$/.test(pickupOtp?.code), `purpose=${pickupOtp?.purpose}`);

  // Far away -> geofence violation.
  const farPing = await pingLocation(orderId, FAR_AWAY.lat, FAR_AWAY.lng);
  check('driver location ping accepted while assigned', farPing.status < 300, `HTTP ${farPing.status}`);
  const geofenced = await advance(orderId, 'picked_up', { otp: pickupOtp.code });
  check('pickup far away is blocked by geofence', geofenced.status === 422 && code(geofenced) === 'GEOFENCE_VIOLATION', `HTTP ${geofenced.status} ${code(geofenced)}`);

  // Back near the pickup -> wrong OTP.
  await pingLocation(orderId, PICKUP.lat, PICKUP.lng);
  const wrongCode = pickupOtp.code === '0000' ? '1111' : '0000';
  const wrongOtp = await advance(orderId, 'picked_up', { otp: wrongCode });
  check(
    'wrong OTP is rejected with attempts remaining',
    wrongOtp.status === 400 && code(wrongOtp) === 'OTP_INVALID' && typeof wrongOtp.json?.error?.details?.attemptsRemaining === 'number',
    `HTTP ${wrongOtp.status} ${code(wrongOtp)} attemptsRemaining=${wrongOtp.json?.error?.details?.attemptsRemaining}`,
  );

  const pickedUp = await advance(orderId, 'picked_up', { otp: pickupOtp.code });
  check('pickup with the right OTP succeeds', pickedUp.status === 200 && pickedUp.json?.data?.order?.status === 'picked_up', `HTTP ${pickedUp.status}`);

  const deliveryOtp = await readOtp(orderId);
  check('delivery OTP appears for the customer', deliveryOtp?.purpose === 'delivery' && /^\d{4}$/.test(deliveryOtp?.code), `purpose=${deliveryOtp?.purpose}`);

  const inTransit = await advance(orderId, 'in_transit');
  check('order moves to in_transit', inTransit.status === 200 && inTransit.json?.data?.order?.status === 'in_transit', `HTTP ${inTransit.status}`);

  // Near the dropoff, correct OTP, but unpaid -> PAYMENT_PENDING.
  await pingLocation(orderId, DROPOFF.lat, DROPOFF.lng);
  const blocked = await advance(orderId, 'delivered', { otp: deliveryOtp.code });
  check('delivery blocked until payment is paid', blocked.status === 409 && code(blocked) === 'PAYMENT_PENDING', `HTTP ${blocked.status} ${code(blocked)}`);
  state.orders.onlineDeliveryOtp = deliveryOtp.code;
});

// ---------------------------------------------------------------------------
// Step 6: payment, webhook idempotency/tamper, delivery
// ---------------------------------------------------------------------------
await step(6, 'payment via mock gateway; webhook replay ignored; tampered webhook 401; delivery succeeds', async () => {
  const orderId = idOf(state.orders.online);
  const created = await api('POST', `/api/v1/orders/${orderId}/payments`, {
    token: state.customer.token,
    headers: { 'Idempotency-Key': `smoke-payment-${suffix}` },
  });
  const payment = created.json?.data?.payment;
  check('customer creates the payment', created.status === 201 && !!idOf(payment), `HTTP ${created.status}`);

  const gateway = await api('POST', `/api/v1/mock-gateway/payments/${idOf(payment)}/action`, {
    token: state.customer.token,
    body: { action: 'success' },
  });
  check('mock gateway action processed', gateway.status === 200, `HTTP ${gateway.status}`);

  const payState = await api('GET', `/api/v1/orders/${orderId}/payment`, { token: state.customer.token });
  const paidPayment = payState.json?.data?.payment;
  check('payment becomes paid', paidPayment?.status === 'paid', `status=${paidPayment?.status}`);

  // Signed webhook: processed once, replay ignored, tampered rejected.
  const body = JSON.stringify({
    eventId: `smoke_evt_${suffix}`,
    type: 'payment.captured',
    providerOrderId: payment.providerOrderId,
    providerPaymentId: `smoke_pay_${suffix}`,
    amountPaise: payment.amountPaise,
    currency: payment.currency || 'INR',
  });
  const signature = crypto.createHmac('sha256', PAYMENT_WEBHOOK_SECRET).update(body).digest('hex');

  const first = await api('POST', '/api/v1/webhooks/payments/mock', {
    body: JSON.parse(body),
    headers: { 'x-mock-signature': signature },
  });
  check('signed webhook accepted', first.status === 200, `HTTP ${first.status}`);

  const replay = await api('POST', '/api/v1/webhooks/payments/mock', {
    body: JSON.parse(body),
    headers: { 'x-mock-signature': signature },
  });
  check('replayed webhook is ignored', replay.status === 200 && replay.json?.data?.replayed === true, `HTTP ${replay.status} replayed=${replay.json?.data?.replayed}`);

  const tampered = await api('POST', '/api/v1/webhooks/payments/mock', {
    body: JSON.parse(body),
    headers: { 'x-mock-signature': 'tampered-signature' },
  });
  check('tampered webhook returns 401', tampered.status === 401 && code(tampered) === 'INVALID_WEBHOOK_SIGNATURE', `HTTP ${tampered.status} ${code(tampered)}`);

  const delivered = await advance(orderId, 'delivered', { otp: state.orders.onlineDeliveryOtp });
  check('delivery with the right OTP succeeds', delivered.status === 200 && delivered.json?.data?.order?.status === 'delivered', `HTTP ${delivered.status}`);
});

// ---------------------------------------------------------------------------
// Step 7: rating (once, then 409)
// ---------------------------------------------------------------------------
await step(7, 'customer rates the driver; second rating returns 409', async () => {
  const orderId = idOf(state.orders.online);
  const first = await api('POST', `/api/v1/orders/${orderId}/rating`, {
    token: state.customer.token,
    body: { stars: 5, comment: 'Smoke test rating' },
    headers: { 'Idempotency-Key': `smoke-rating-${suffix}-a` },
  });
  check('first rating accepted', first.status === 201, `HTTP ${first.status}`);

  const second = await api('POST', `/api/v1/orders/${orderId}/rating`, {
    token: state.customer.token,
    body: { stars: 4, comment: 'Second rating' },
    headers: { 'Idempotency-Key': `smoke-rating-${suffix}-b` },
  });
  check('second rating returns 409', second.status === 409 && code(second) === 'RATING_EXISTS', `HTTP ${second.status} ${code(second)}`);
});

// ---------------------------------------------------------------------------
// Step 8: COD order end to end (cashCollected required)
// ---------------------------------------------------------------------------
await step(8, 'COD order end to end (cash collection required at delivery)', async () => {
  await refreshPresence();
  const order = await createOrder({
    pickup: PICKUP,
    dropoff: DROPOFF,
    recipient: { name: 'Smoke COD Recipient', phone: '+919888888888' },
    parcel: { description: 'Smoke COD parcel' },
    serviceType: 'two_wheeler',
    paymentMethod: 'cod',
  });
  state.orders.cod = order;
  const orderId = idOf(order);

  // Subscribe the customer socket to this order to prove order:updated arrives.
  const updates = [];
  const onUpdated = (payload) => {
    if (String(idOf(payload?.order)) === String(orderId)) updates.push(payload);
  };
  state.customerSocket.on('order:updated', onUpdated);
  // Subscribe only works after the order exists.
  const subAck = await emitAck(state.customerSocket, 'order:subscribe', { orderId });
  check('customer subscribes to order socket room', subAck?.ok === true, JSON.stringify(subAck?.error || 'ok'));

  const { res: accept } = await acceptOfferFor(orderId);
  check('driver accepts the COD offer', accept.status === 200, `HTTP ${accept.status}`);
  const updated = await waitUntil(() => updates.length > 0, 15000).catch(() => null);
  check('customer socket received order:updated', !!updated);
  state.customerSocket.off('order:updated', onUpdated);

  // Socket-based location update -> customer receives order:location.
  const locationEvent = waitForEvent(state.customerSocket, 'order:location', { timeout: 30000 });
  const ping = await pingLocation(orderId, PICKUP.lat, PICKUP.lng, { viaSocket: true });
  check('socket location ping accepted', ping.status === 200, JSON.stringify(ping.ack?.error || 'ok'));
  check('customer socket received order:location', !!(await locationEvent));

  const pickupOtp = await readOtp(orderId);
  const pickedUp = await advance(orderId, 'picked_up', { otp: pickupOtp.code });
  check('COD pickup succeeds', pickedUp.status === 200, `HTTP ${pickedUp.status}`);

  await advance(orderId, 'in_transit');
  await pingLocation(orderId, DROPOFF.lat, DROPOFF.lng);
  const deliveryOtp = await readOtp(orderId);

  const noCash = await advance(orderId, 'delivered', { otp: deliveryOtp.code });
  check('COD delivery without cashCollected is rejected', noCash.status === 400 && code(noCash) === 'CASH_COLLECTION_REQUIRED', `HTTP ${noCash.status} ${code(noCash)}`);

  const withCash = await advance(orderId, 'delivered', { otp: deliveryOtp.code, cashCollected: true });
  check('COD delivery with cashCollected succeeds', withCash.status === 200 && withCash.json?.data?.order?.status === 'delivered', `HTTP ${withCash.status}`);
});

// ---------------------------------------------------------------------------
// Step 9: cancellation fees
// ---------------------------------------------------------------------------
await step(9, 'cancel while pending is free; cancel after assignment charges a fee and refunds the rest', async () => {
  const pending = await createOrder({
    pickup: PICKUP,
    dropoff: DROPOFF,
    recipient: { name: 'Smoke Cancel Recipient', phone: '+919777777777' },
    parcel: { description: 'Smoke cancel parcel' },
    serviceType: 'two_wheeler',
    paymentMethod: 'cod',
  });
  const pendingCancel = await api('PATCH', `/api/v1/orders/${idOf(pending)}/cancel`, {
    token: state.customer.token,
    body: { reason: 'Smoke pending cancel' },
  });
  check(
    'pending cancellation is free',
    pendingCancel.status === 200 && (pendingCancel.json?.data?.order?.cancellationFeePaise || 0) === 0,
    `HTTP ${pendingCancel.status}, fee=${pendingCancel.json?.data?.order?.cancellationFeePaise}`,
  );

  // Assigned, paid online order -> cancel -> fee retained, rest refunded.
  await refreshPresence();
  const assigned = await createOrder({
    pickup: PICKUP,
    dropoff: DROPOFF,
    recipient: { name: 'Smoke Fee Recipient', phone: '+919666666666' },
    parcel: { description: 'Smoke fee parcel' },
    serviceType: 'two_wheeler',
    paymentMethod: 'online',
  });
  const { res: accept } = await acceptOfferFor(idOf(assigned));
  check('driver accepts the fee-test offer', accept.status === 200, `HTTP ${accept.status}`);

  const assignedNow = await api('GET', `/api/v1/orders/${idOf(assigned)}`, { token: state.customer.token });
  check('fee-test order is assigned before cancelling', assignedNow.json?.data?.order?.status === 'assigned', `status=${assignedNow.json?.data?.order?.status}`);

  const paymentRes = await api('POST', `/api/v1/orders/${idOf(assigned)}/payments`, {
    token: state.customer.token,
    headers: { 'Idempotency-Key': `smoke-fee-payment-${suffix}` },
  });
  const payment = paymentRes.json?.data?.payment;
  await api('POST', `/api/v1/mock-gateway/payments/${idOf(payment)}/action`, {
    token: state.customer.token,
    body: { action: 'success' },
  });

  const cancel = await api('PATCH', `/api/v1/orders/${idOf(assigned)}/cancel`, {
    token: state.customer.token,
    body: { reason: 'Smoke assigned cancel' },
  });
  check(
    'assigned cancellation charges the fee',
    cancel.status === 200 && cancel.json?.data?.order?.cancellationFeePaise === 3000,
    `HTTP ${cancel.status}, fee=${cancel.json?.data?.order?.cancellationFeePaise}`,
  );

  const after = await api('GET', `/api/v1/orders/${idOf(assigned)}/payment`, { token: state.customer.token });
  const refunded = after.json?.data?.payment;
  check(
    'partial refund after cancellation',
    refunded?.status === 'partially_refunded' && (refunded?.refundedPaise || 0) === payment.amountPaise - 3000,
    `status=${refunded?.status}, refundedPaise=${refunded?.refundedPaise}, amount=${payment.amountPaise}`,
  );
});

// ---------------------------------------------------------------------------
// Step 10: SOS issue -> admin resolves
// ---------------------------------------------------------------------------
await step(10, 'customer raises SOS; admin lists and resolves it', async () => {
  const orderId = idOf(state.orders.online);
  const sos = await api('POST', `/api/v1/orders/${orderId}/issues`, {
    token: state.customer.token,
    body: { type: 'sos', message: 'Smoke SOS: need help' },
  });
  check('customer raises SOS', sos.status === 201 && !!idOf(sos.json?.data?.issue), `HTTP ${sos.status}`);

  const issues = await api('GET', '/api/v1/admin/issues', { token: state.admin.token });
  const issue = (issues.json?.data?.issues || []).find((i) => String(idOf(i)) === String(idOf(sos.json.data.issue)));
  check('admin lists the issue', issues.status === 200 && !!issue, `HTTP ${issues.status}, total=${issues.json?.data?.total}`);

  const resolved = await api('PATCH', `/api/v1/admin/issues/${idOf(issue)}`, {
    token: state.admin.token,
    body: { resolutionNote: 'Resolved by smoke test' },
  });
  check(
    'admin resolves the issue',
    resolved.status === 200 && resolved.json?.data?.issue?.status === 'resolved',
    `HTTP ${resolved.status}, status=${resolved.json?.data?.issue?.status}`,
  );
});

// ---------------------------------------------------------------------------
// Step 11: admin surfaces + vehicle price change
// ---------------------------------------------------------------------------
await step(11, 'admin orders/analytics/live; vehicle price edit affects the next quote', async () => {
  const list = await api('GET', '/api/v1/admin/orders?status=delivered&limit=5', { token: state.admin.token });
  check('admin orders list with filter', list.status === 200 && Array.isArray(list.json?.data?.orders), `HTTP ${list.status}, count=${list.json?.data?.orders?.length}`);

  const detail = await api('GET', `/api/v1/admin/orders/${idOf(state.orders.online)}`, { token: state.admin.token });
  check('admin order detail', detail.status === 200 && !!detail.json?.data?.order, `HTTP ${detail.status}`);

  const analytics = await api('GET', '/api/v1/admin/analytics/summary', { token: state.admin.token });
  check('admin analytics summary', analytics.status === 200 && typeof analytics.json?.data === 'object', `HTTP ${analytics.status}`);

  const live = await api('GET', '/api/v1/admin/live', { token: state.admin.token });
  check('admin live endpoint', live.status === 200, `HTTP ${live.status}`);

  const vehicleTypes = await api('GET', '/api/v1/admin/vehicle-types', { token: state.admin.token });
  const list2 = vehicleTypes.json?.data?.vehicleTypes || vehicleTypes.json?.data?.items || [];
  const twoWheeler = list2.find((v) => (v.key || v.id) === 'two_wheeler');
  check('admin lists vehicle types', vehicleTypes.status === 200 && !!twoWheeler, `HTTP ${vehicleTypes.status}, count=${list2.length}`);

  const beforeQuote = await api('POST', '/api/v1/pricing/quote', { token: state.customer.token, body: { pickup: PICKUP, dropoff: DROPOFF } });
  const beforeTotal = beforeQuote.json?.data?.quote?.pricing?.total;

  const newBaseFare = Number(twoWheeler.baseFare) + 10;
  const edit = await api('PATCH', '/api/v1/admin/vehicle-types/two_wheeler', {
    token: state.admin.token,
    body: { baseFare: newBaseFare },
  });
  check('admin edits the vehicle price', edit.status === 200, `HTTP ${edit.status}, baseFare=${newBaseFare}`);

  const afterQuote = await api('POST', '/api/v1/pricing/quote', { token: state.customer.token, body: { pickup: PICKUP, dropoff: DROPOFF } });
  const afterTotal = afterQuote.json?.data?.quote?.pricing?.total;
  check('new quote reflects the new price', typeof afterTotal === 'number' && afterTotal > beforeTotal, `before=${beforeTotal}, after=${afterTotal}`);

  const restore = await api('PATCH', '/api/v1/admin/vehicle-types/two_wheeler', {
    token: state.admin.token,
    body: { baseFare: Number(twoWheeler.baseFare) },
  });
  check('original price restored', restore.status === 200, `HTTP ${restore.status}`);
});

// ---------------------------------------------------------------------------
// Step 12: driver wallet + payouts
// ---------------------------------------------------------------------------
await step(12, 'driver wallet has ledger entries; payout works once, over-balance payout fails', async () => {
  const wallet = await api('GET', '/api/v1/drivers/me/wallet', { token: state.driver.token });
  const balance = wallet.json?.data?.balancePaise ?? 0;
  check(
    'driver wallet shows ledger entries',
    wallet.status === 200 && Array.isArray(wallet.json?.data?.entries) && wallet.json.data.entries.length > 0,
    `HTTP ${wallet.status}, balancePaise=${balance}, entries=${wallet.json?.data?.entries?.length}`,
  );

  const payout = await api('POST', '/api/v1/drivers/me/payouts', {
    token: state.driver.token,
    body: { amountPaise: 100 },
    headers: { 'Idempotency-Key': `smoke-payout-${suffix}-a` },
  });
  check('first payout request works', payout.status === 201, `HTTP ${payout.status}, balanceAfter=${payout.json?.data?.balancePaise}`);

  const over = await api('POST', '/api/v1/drivers/me/payouts', {
    token: state.driver.token,
    body: { amountPaise: balance + 100000 },
    headers: { 'Idempotency-Key': `smoke-payout-${suffix}-b` },
  });
  check('payout over the balance fails', over.status >= 400, `HTTP ${over.status} ${code(over)}`);
});

// ---------------------------------------------------------------------------
// Step 13: socket expiry
// ---------------------------------------------------------------------------
await step(13, 'expired short-lived token gets auth:expired and is disconnected', async () => {
  if (!JWT_ACCESS_SECRET) throw new Error('JWT_ACCESS_SECRET not found in backend/.env');
  const shortToken = signShortLivedToken(idOf(state.customer.user), 'customer', 2);
  const socket = await connectSocket(shortToken);
  check('short-lived token connects', socket.connected);

  const expired = await waitForEvent(socket, 'auth:expired', { timeout: 10000 });
  check('auth:expired is emitted', !!expired, expired?.message);

  const disconnected = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 5000);
    socket.on('disconnect', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
  check('socket is disconnected after expiry', disconnected);
});

// ---------------------------------------------------------------------------
// Cleanup sockets
// ---------------------------------------------------------------------------
state.driverSocket?.close();
state.customerSocket?.close();

console.log(`\n================ SMOKE RESULT ================`);
console.log(`PASS: ${passed}   FAIL: ${failed}`);
if (failed > 0) {
  console.log('Failed checks:');
  for (const name of failures) console.log(`  - ${name}`);
}
process.exit(failed > 0 ? 1 : 0);
