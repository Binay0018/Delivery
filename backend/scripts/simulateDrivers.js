#!/usr/bin/env node
/**
 * Driver simulator for demos and local testing without real phones.
 *
 * - Creates/logs in demo driver accounts through the public API.
 * - Marks each demo driver online (Phase 2 wires this to the real
 *   availability endpoint/socket event; Phase 0 logs the online state).
 * - Optionally assigns pending orders round-robin when admin credentials are
 *   configured (`--auto-assign`).
 * - Optionally accepts pending delivery offers after 3 seconds and advances
 *   accepted orders through pickup and delivery via the real driver flow where
 *   possible and the OTP-less admin override for OTP-gated steps
 *   (`--auto-accept`, off by default).
 * - Moves each assigned driver along the pickup -> dropoff route and posts
 *   the same REST location updates that the driver app sends.
 *
 * Usage:
 *   npm run simulate:drivers
 *   npm run simulate:drivers -- --once --auto-assign
 *   npm run simulate:drivers -- --auto-accept
 *   npm run simulate:drivers -- --ticks=10 --interval-ms=1000
 *
 * Environment:
 *   SIMULATE_API_URL            default http://localhost:4000
 *   SIMULATE_DRIVER_COUNT       default 2
 *   SIMULATE_DRIVER_EMAILS      comma-separated override (driver1@bhejodost.dev,...)
 *   SIMULATE_USE_SEED_DRIVERS   use driver1..N@bhejodost.com demo accounts
 *   SIMULATE_DRIVER_PASSWORD    default Driver@12345
 *   SIMULATE_ADMIN_EMAIL / SIMULATE_ADMIN_PASSWORD
 *   SIMULATE_AUTO_ASSIGN=true   optional round-robin assignment of pending orders
 *   SIMULATE_AUTO_ACCEPT=true   same as --auto-accept (default false)
 *   SIMULATE_INTERVAL_MS        default 2000
 *   SIMULATE_SPEED_KPH          default 25
 *   SIMULATE_MAX_TICKS          default 0 (run until interrupted)
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { advanceAlongRoute, bearingDegrees, haversineMeters } from '../src/utils/geo.js';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDir, '../.env'), quiet: true });

const TRACKABLE = new Set(['assigned', 'picked_up', 'in_transit']);
const DEFAULT_DRIVER_PASSWORD = 'Driver@12345';
const REFRESH_COOKIE_NAME = 'lt_refresh';
const ACCESS_TOKEN_RETRY_CODES = new Set(['ACCESS_TOKEN_EXPIRED', 'INVALID_ACCESS_TOKEN']);
const AUTO_ACCEPT_DELAY_MS = 3000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function printHelp() {
  console.log(`Driver simulator (BhejoDost)

Options:
  --once              Run one tick, then exit.
  --auto-assign       Assign pending orders round-robin using admin credentials.
  --auto-accept       Accept pending offers after 3s and advance pickup/delivery
                      (OTP steps use the logged admin override). Off by default.
  --ticks=N           Stop after N ticks (default: run until Ctrl+C).
  --interval-ms=N     Delay between ticks (default: 2000).
  --speed-kph=N       Simulated driving speed (default: 25).
  --help              Show this help.

Environment overrides:
  SIMULATE_API_URL, SIMULATE_DRIVER_COUNT, SIMULATE_DRIVER_EMAILS,
  SIMULATE_USE_SEED_DRIVERS, SIMULATE_DRIVER_PASSWORD,
  SIMULATE_ADMIN_EMAIL, SIMULATE_ADMIN_PASSWORD,
  SIMULATE_AUTO_ASSIGN, SIMULATE_AUTO_ACCEPT, SIMULATE_INTERVAL_MS,
  SIMULATE_SPEED_KPH, SIMULATE_MAX_TICKS

Demo driver accounts (created on first run if missing):
  driver1@bhejodost.dev / Driver@12345
  driver2@bhejodost.dev / Driver@12345`);
}

function parseCli(argv) {
  const options = {
    once: false,
    autoAssign: false,
    autoAccept: false,
    help: false,
    ticks: null,
    intervalMs: null,
    speedKph: null,
  };

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--once') options.once = true;
    else if (arg === '--auto-assign') options.autoAssign = true;
    else if (arg === '--auto-accept') options.autoAccept = true;
    else if (arg.startsWith('--ticks=')) options.ticks = Number(arg.slice('--ticks='.length));
    else if (arg.startsWith('--interval-ms=')) {
      options.intervalMs = Number(arg.slice('--interval-ms='.length));
    } else if (arg.startsWith('--speed-kph=')) {
      options.speedKph = Number(arg.slice('--speed-kph='.length));
    } else {
      throw new Error(`Unknown option: ${arg} (use --help)`);
    }
  }

  return options;
}

function extractRefreshCookie(response) {
  const setCookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')] : []);

  for (const raw of setCookies) {
    if (!raw) continue;
    const pair = raw.split(';', 1)[0].trim();
    if (pair.startsWith(`${REFRESH_COOKIE_NAME}=`)) return pair;
  }
  return null;
}

function errorFromResponse(response, payload, urlPath) {
  const error = new Error(
    payload?.error?.message || `HTTP ${response.status} from ${urlPath}`,
  );
  error.status = response.status;
  error.code = payload?.error?.code;
  return error;
}

async function sendRequest(baseUrl, urlPath, { method = 'GET', token, cookie, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;

  let response;
  try {
    response = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    throw new Error(
      `Cannot reach API at ${baseUrl}${urlPath}: ${error?.message || error}`,
    );
  }

  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { raw: text };
  }

  return { response, payload };
}

async function refreshAccessToken(baseUrl, session) {
  if (!session?.refreshCookie) {
    throw new Error('Cannot refresh access token: no refresh cookie in session');
  }

  const { response, payload } = await sendRequest(baseUrl, '/api/v1/auth/refresh', {
    method: 'POST',
    cookie: session.refreshCookie,
  });

  if (!response.ok) {
    throw errorFromResponse(response, payload, '/api/v1/auth/refresh');
  }

  const nextCookie = extractRefreshCookie(response);
  if (nextCookie) session.refreshCookie = nextCookie;
  session.accessToken = payload.data.accessToken;
  console.log(
    `[simulate] refreshed access token${session.email ? ` for ${session.email}` : ''}`,
  );
  return payload;
}

async function apiRequest(
  baseUrl,
  urlPath,
  { method = 'GET', token, session, body, retryOnExpired = true } = {},
) {
  const call = () =>
    sendRequest(baseUrl, urlPath, {
      method,
      body,
      token: session?.accessToken || token,
      // The refresh cookie is scoped to auth routes, mirroring the browser.
      cookie: urlPath.startsWith('/api/v1/auth/') ? session?.refreshCookie : undefined,
    });

  let { response, payload } = await call();
  const setCookie = session ? extractRefreshCookie(response) : null;
  if (setCookie) session.refreshCookie = setCookie;
  if (session && payload?.data?.accessToken) {
    session.accessToken = payload.data.accessToken;
  }

  if (
    response.status === 401 &&
    session &&
    retryOnExpired &&
    ACCESS_TOKEN_RETRY_CODES.has(payload?.error?.code)
  ) {
    console.log(
      `[simulate] access token ${payload.error.code === 'ACCESS_TOKEN_EXPIRED' ? 'expired' : 'rejected'} for ${session.email || 'session'}; refreshing`,
    );
    await refreshAccessToken(baseUrl, session);
    ({ response, payload } = await call());
    const refreshedCookie = extractRefreshCookie(response);
    if (refreshedCookie) session.refreshCookie = refreshedCookie;
  }

  if (!response.ok) {
    throw errorFromResponse(response, payload, urlPath);
  }

  return payload;
}

function envNumber(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

const DEMO_PICKUP = { lat: 12.9716, lng: 77.5946 };

function buildDriverSpecs() {
  const emailOverride = (process.env.SIMULATE_DRIVER_EMAILS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  const count = Math.max(
    1,
    Number(process.env.SIMULATE_DRIVER_COUNT) || 2,
  );

  const useSeedDrivers = process.env.SIMULATE_USE_SEED_DRIVERS === 'true';
  const defaultEmails = useSeedDrivers
    ? Array.from({ length: count }, (_, index) => `driver${index + 1}@bhejodost.com`)
    : Array.from({ length: count }, (_, index) => `driver${index + 1}@bhejodost.dev`);

  const emails = emailOverride.length > 0 ? emailOverride : defaultEmails;

  const password = process.env.SIMULATE_DRIVER_PASSWORD || (useSeedDrivers ? 'Password123' : DEFAULT_DRIVER_PASSWORD);

  return emails.map((email, index) => ({
    name: `Demo Driver ${index + 1}`,
    email: email.toLowerCase(),
    password,
  }));
}

async function withStartupRetry(label, fn, { attempts = 15, delayMs = 1000 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt >= attempts) break;
      console.warn(
        `[simulate] ${label} failed (attempt ${attempt}/${attempts}): ${error.message}; retrying in ${delayMs} ms`,
      );
      await sleep(delayMs);
    }
  }
  throw lastError;
}

async function refreshPresence(baseUrl, driver, index) {
  // Spread drivers slightly around demo pickup so they remain within 2km and keep locationUpdatedAt fresh.
  const offsets = [
    [0, 0],
    [0.004, 0.003],
    [-0.003, 0.005],
    [0.006, -0.002],
    [-0.005, -0.004],
  ];
  const [dLat, dLng] = offsets[index % offsets.length];
  try {
    await apiRequest(baseUrl, '/api/v1/drivers/me/availability', {
      method: 'PATCH',
      session: driver,
      body: { isOnline: true, lat: DEMO_PICKUP.lat + dLat, lng: DEMO_PICKUP.lng + dLng, accuracyMeters: 10 },
    });
  } catch (error) {
    console.warn(`[simulate] presence refresh failed for ${driver.email}: ${error.message}`);
  }
}

async function ensureDriver(baseUrl, spec) {
  const driver = {
    id: null,
    name: spec.name,
    email: spec.email,
    accessToken: null,
    refreshCookie: null,
  };

  let session;
  try {
    session = await apiRequest(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      session: driver,
      body: {
        name: spec.name,
        email: spec.email,
        password: spec.password,
        role: 'driver',
      },
    });
  } catch (error) {
    if (error.status !== 409) throw error;
    session = await apiRequest(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      session: driver,
      body: { email: spec.email, password: spec.password },
    });
  }

  const user = session.data.user;
  driver.id = user.id;
  driver.name = user.name;
  driver.email = user.email;
  console.log(
    `[simulate] ${driver.email} online (id=${driver.id}, Phase 2 will publish real availability)`,
  );
  return driver;
}

async function loginAdminIfConfigured(baseUrl, { useDemoDefaults = false } = {}) {
  const email =
    process.env.SIMULATE_ADMIN_EMAIL ||
    process.env.ADMIN_EMAIL ||
    (useDemoDefaults ? 'admin@bhejodost.com' : '');
  const password =
    process.env.SIMULATE_ADMIN_PASSWORD ||
    process.env.ADMIN_PASSWORD ||
    (useDemoDefaults ? 'Password123' : '');
  if (!email || !password) return null;

  const admin = { email, accessToken: null, refreshCookie: null };
  try {
    await apiRequest(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      session: admin,
      body: { email, password },
    });
    return admin;
  } catch (error) {
    console.warn(`[simulate] Admin login skipped: ${error.message}`);
    return null;
  }
}

async function assignPendingOrders(baseUrl, admin, drivers) {
  if (!admin || drivers.length === 0) return 0;

  const response = await apiRequest(baseUrl, '/api/v1/orders?status=pending&limit=100', {
    session: admin,
  });
  const pending = (response.data?.orders || []).filter(
    (order) => order.status === 'pending' && !order.driver,
  );

  let assigned = 0;
  for (let index = 0; index < pending.length; index += 1) {
    const order = pending[index];
    const driver = drivers[index % drivers.length];
    try {
      await apiRequest(baseUrl, `/api/v1/orders/${order.id}/assign`, {
        method: 'PATCH',
        session: admin,
        body: { driverId: driver.id },
      });
      assigned += 1;
      console.log(
        `[simulate] assigned order ${order.orderNumber} to ${driver.email}`,
      );
    } catch (error) {
      console.warn(
        `[simulate] could not assign order ${order.orderNumber}: ${error.message}`,
      );
    }
  }

  if (assigned > 0) console.log(`[simulate] assigned ${assigned} pending order(s)`);
  return assigned;
}

async function acceptEligibleOffers({ baseUrl, driver, autoAcceptDelayMs }) {
  const payload = await apiRequest(baseUrl, '/api/v1/drivers/me/offers?status=pending', {
    session: driver,
  });
  const offers = payload.data?.offers || [];
  let accepted = 0;

  for (const offer of offers) {
    const offerId = offer.id || offer._id;
    const createdAt = new Date(offer.createdAt || 0).getTime();
    if (!offerId || !Number.isFinite(createdAt) || Date.now() - createdAt < autoAcceptDelayMs) {
      continue;
    }

    try {
      await apiRequest(baseUrl, `/api/v1/drivers/me/offers/${offerId}/accept`, {
        method: 'POST',
        session: driver,
      });
      accepted += 1;
      console.log(
        `[simulate] ${driver.email} auto-accepted offer ${offerId} for order ${offer.order?.orderNumber || 'unknown'}`,
      );
    } catch (error) {
      console.warn(`[simulate] auto-accept offer ${offerId} failed: ${error.message}`);
    }
  }

  return accepted;
}

async function adminAdvanceOrderStatus(baseUrl, admin, order, toStatus, reason) {
  try {
    const payload = await apiRequest(baseUrl, `/api/v1/orders/${order.id}/status`, {
      method: 'PATCH',
      session: admin,
      body: {
        status: toStatus,
        adminOverrideReason: reason,
        note: `Simulator auto-accept ${toStatus}`,
      },
    });
    console.log(`[simulate] admin override order ${order.orderNumber} -> ${toStatus}`);
    return payload.data?.order || null;
  } catch (error) {
    console.warn(
      `[simulate] admin override ${toStatus} for ${order.orderNumber} failed: ${error.message}`,
    );
    return null;
  }
}

/**
 * One simulation tick for one driver: fetch assigned orders and send the next
 * plausible location ping along each active route.
 */
async function tickDriver({
  baseUrl,
  driver,
  state,
  intervalSeconds,
  speedKph,
  admin = null,
  autoAccept = false,
  autoAcceptDelayMs = AUTO_ACCEPT_DELAY_MS,
}) {
  const response = await apiRequest(baseUrl, '/api/v1/orders?limit=100', {
    session: driver,
  });
  const orders = (response.data?.orders || []).filter((order) =>
    TRACKABLE.has(order.status),
  );

  if (orders.length === 0) {
    console.log(`[simulate] ${driver.email}: no active deliveries`);
    return { sent: 0, active: 0 };
  }

  let sent = 0;
  for (const order of orders) {
    const pickup = order.pickup;
    const dropoff = order.dropoff;
    if (
      !Number.isFinite(pickup?.lat) ||
      !Number.isFinite(pickup?.lng) ||
      !Number.isFinite(dropoff?.lat) ||
      !Number.isFinite(dropoff?.lng)
    ) {
      console.warn(
        `[simulate] skipping ${order.orderNumber}: pickup/dropoff coordinates missing`,
      );
      continue;
    }

    const key = order.id;
    const orderState = state.get(key) || {
      distance: 0,
      lastStatus: null,
      atDestination: false,
      atPickupSent: false,
      assignedAt: null,
      inTransitAt: null,
      waitingPaymentLogged: false,
    };
    if (orderState.assignedAt === undefined) orderState.assignedAt = null;
    if (orderState.inTransitAt === undefined) orderState.inTransitAt = null;
    if (orderState.waitingPaymentLogged === undefined) orderState.waitingPaymentLogged = false;
    if (orderState.atPickupSent === undefined) orderState.atPickupSent = false;
    if (orderState.atDestinationSent === undefined) orderState.atDestinationSent = false;

    if (orderState.lastStatus !== order.status) {
      orderState.lastStatus = order.status;
      if (order.status === 'picked_up' && orderState.distance === 0) {
        console.log(
          `[simulate] ${driver.email} is moving order ${order.orderNumber} toward dropoff`,
        );
      }
    }

    const total = haversineMeters(pickup, dropoff);
    let reading = null;

    if (order.status === 'assigned') {
      // Wait at the pickup point until the driver marks the order picked up.
      if (!orderState.atPickupSent) {
        orderState.atPickupSent = true;
        reading = {
          lat: pickup.lat,
          lng: pickup.lng,
          accuracyMeters: 8,
          heading: Number(bearingDegrees(pickup, dropoff).toFixed(1)),
          speedKph: 0,
        };
      }
    } else if (!(orderState.atDestination && orderState.atDestinationSent)) {
      const stepMeters = (speedKph * 1000 * intervalSeconds) / 3600;
      orderState.distance = Math.min(total, orderState.distance + stepMeters);
      const progress = advanceAlongRoute(pickup, dropoff, orderState.distance);
      orderState.atDestination = progress.reached;

      if (orderState.atDestination) orderState.atDestinationSent = true;

      reading = {
        lat: progress.point.lat,
        lng: progress.point.lng,
        accuracyMeters: 8,
        heading: progress.heading,
        speedKph: progress.reached ? 0 : Number(speedKph.toFixed(1)),
      };
    }

    if (reading) {
      try {
        await apiRequest(baseUrl, `/api/v1/orders/${order.id}/location`, {
          method: 'POST',
          session: driver,
          body: reading,
        });
        sent += 1;

        if (order.status !== 'assigned') {
          const remaining = Math.max(0, total - orderState.distance);
          console.log(
            `[simulate] ${driver.email} -> ${order.orderNumber} ` +
              `(${reading.lat.toFixed(5)}, ${reading.lng.toFixed(5)}) ` +
              `${Math.round(remaining)} m remaining`,
          );
        }
      } catch (error) {
        console.warn(
          `[simulate] location update for ${order.orderNumber} failed: ${error.message}`,
        );
      }
    }

    if (autoAccept && admin) {
      if (order.status === 'assigned') {
        if (!orderState.assignedAt) orderState.assignedAt = Date.now();
        if (Date.now() - orderState.assignedAt >= autoAcceptDelayMs) {
          const updated = await adminAdvanceOrderStatus(
            baseUrl,
            admin,
            order,
            'picked_up',
            'Simulator auto-accept pickup (OTP-less admin override)',
          );
          if (updated) orderState.lastStatus = 'picked_up';
        }
      } else if (order.status === 'picked_up') {
        try {
          await apiRequest(baseUrl, `/api/v1/orders/${order.id}/status`, {
            method: 'PATCH',
            session: driver,
            body: {
              status: 'in_transit',
              note: 'Simulator auto-accept moving to dropoff',
            },
          });
          orderState.lastStatus = 'in_transit';
          orderState.inTransitAt = Date.now();
          console.log(
            `[simulate] ${driver.email} marked order ${order.orderNumber} in transit (real driver flow)`,
          );
        } catch (error) {
          console.warn(
            `[simulate] in-transit update for ${order.orderNumber} failed: ${error.message}`,
          );
        }
      } else if (order.status === 'in_transit') {
        if (!orderState.inTransitAt) orderState.inTransitAt = Date.now();
        const method = order.payment?.method || 'cod';
        const paymentReady = method !== 'online' || order.payment?.status === 'paid';
        if (paymentReady && Date.now() - orderState.inTransitAt >= autoAcceptDelayMs) {
          const updated = await adminAdvanceOrderStatus(
            baseUrl,
            admin,
            order,
            'delivered',
            'Simulator auto-accept delivery (OTP-less admin override)',
          );
          if (updated) orderState.lastStatus = 'delivered';
        } else if (!paymentReady && !orderState.waitingPaymentLogged) {
          orderState.waitingPaymentLogged = true;
          console.log(
            `[simulate] waiting for online payment before delivering ${order.orderNumber}`,
          );
        }
      }
    }

    state.set(key, orderState);
  }

  // Drop state for orders no longer in the active list.
  const activeIds = new Set(orders.map((order) => order.id));
  for (const key of state.keys()) {
    if (!activeIds.has(key)) state.delete(key);
  }

  return { sent, active: orders.length };
}

async function main() {
  let cli;
  try {
    cli = parseCli(process.argv.slice(2));
  } catch (error) {
    console.error(`[simulate] ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (cli.help) {
    printHelp();
    return;
  }

  const baseUrl = String(
    process.env.SIMULATE_API_URL || `http://localhost:${process.env.PORT || 4000}`,
  ).replace(/\/+$/, '');

  const intervalMs = cli.intervalMs ?? envNumber('SIMULATE_INTERVAL_MS', 2000);
  const speedKph = cli.speedKph ?? envNumber('SIMULATE_SPEED_KPH', 25);
  const once = cli.once || process.env.SIMULATE_ONCE === 'true';
  const autoAssign = cli.autoAssign || process.env.SIMULATE_AUTO_ASSIGN === 'true';
  const autoAccept = cli.autoAccept || process.env.SIMULATE_AUTO_ACCEPT === 'true';
  const requestedTicks = cli.ticks ?? envNumber('SIMULATE_MAX_TICKS', 0);

  if (!Number.isFinite(intervalMs) || intervalMs < 100) {
    throw new Error('interval-ms must be a number >= 100');
  }
  if (!Number.isFinite(speedKph) || speedKph <= 0) {
    throw new Error('speed-kph must be a positive number');
  }

  console.log(
    `[simulate] API ${baseUrl} | speed ${speedKph} km/h | tick ${intervalMs} ms` +
      `${once ? ' | once' : ''}${autoAssign ? ' | auto-assign' : ''}` +
      `${autoAccept ? ` | auto-accept (${AUTO_ACCEPT_DELAY_MS} ms)` : ''}`,
  );

  const drivers = [];
  for (const spec of buildDriverSpecs()) {
    drivers.push(
      await withStartupRetry(`driver login for ${spec.email}`, () => ensureDriver(baseUrl, spec)),
    );
  }

  // Keep seeded/demo drivers online and fresh so dispatch can match new orders.
  for (let i = 0; i < drivers.length; i += 1) {
    await refreshPresence(baseUrl, drivers[i], i);
  }
  console.log(`[simulate] refreshed presence for ${drivers.length} driver(s)`);

  let admin = null;
  if (autoAssign || autoAccept) {
    admin = await withStartupRetry('admin login', () =>
      loginAdminIfConfigured(baseUrl, { useDemoDefaults: autoAccept }),
    );
    if (!admin) {
      console.warn(
        '[simulate] --auto-assign/--auto-accept needs SIMULATE_ADMIN_EMAIL/SIMULATE_ADMIN_PASSWORD (or ADMIN_EMAIL/ADMIN_PASSWORD)',
      );
    } else if (autoAssign) {
      await assignPendingOrders(baseUrl, admin, drivers);
    }
  } else {
    console.log(
      '[simulate] assign orders to these driver IDs from the admin UI/API, or pass --auto-assign/--auto-accept with admin credentials.',
    );
  }

  const intervalSeconds = intervalMs / 1000;
  const state = new Map();
  let ticks = 0;
  let totalSent = 0;
  let stopping = false;

  const stop = () => {
    stopping = true;
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  const maxTicks = once ? 1 : Math.max(0, Math.floor(requestedTicks || 0));

  while (!stopping && (maxTicks === 0 || ticks < maxTicks)) {
    ticks += 1;

    // Refresh presence every tick so idle drivers don't become stale (DISPATCH_PRESENCE_TTL).
    for (let i = 0; i < drivers.length; i += 1) {
      await refreshPresence(baseUrl, drivers[i], i);
    }

    if (autoAssign && admin && ticks > 1) {
      try {
        await assignPendingOrders(baseUrl, admin, drivers);
      } catch (error) {
        console.warn(`[simulate] auto-assign failed: ${error.message}`);
      }
    }

    for (const driver of drivers) {
      if (stopping) break;
      try {
        if (autoAccept) {
          await acceptEligibleOffers({
            baseUrl,
            driver,
            autoAcceptDelayMs: AUTO_ACCEPT_DELAY_MS,
          });
        }
        const result = await tickDriver({
          baseUrl,
          driver,
          state,
          intervalSeconds,
          speedKph,
          admin,
          autoAccept,
          autoAcceptDelayMs: AUTO_ACCEPT_DELAY_MS,
        });
        totalSent += result.sent;
      } catch (error) {
        console.warn(`[simulate] ${driver.email} tick failed: ${error.message}`);
      }
    }

    if (maxTicks !== 0 && ticks >= maxTicks) break;
    if (stopping) break;
    await sleep(intervalMs);
  }

  console.log(
    `[simulate] finished after ${ticks} tick(s); sent ${totalSent} location update(s).`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[simulate] Failed: ${error?.message || error}`);
    process.exitCode = 1;
  });
}
