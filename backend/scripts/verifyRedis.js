import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { io as createClient } from 'socket.io-client';

/**
 * Optional live-Redis verification.
 *
 * Boots TWO API processes against the same MongoDB and Redis, then checks:
 *  1. Socket.IO broadcasts cross instances through the Redis adapter
 *     (order assignment notification + driver GPS update).
 *  2. The cache is shared and invalidated across instances.
 *  3. Location rate-limit counters are shared across transports and instances.
 *
 * Requirements: MongoDB and Redis running locally. Override endpoints with
 * VERIFY_MONGO_URI (database name must end in "_verify"), VERIFY_REDIS_URL,
 * VERIFY_PORT_A, and VERIFY_PORT_B.
 */
const VERIFY_DB = 'bhejodost_redis_verify';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const mongoUri =
  process.env.VERIFY_MONGO_URI || `mongodb://127.0.0.1:27017/${VERIFY_DB}`;
const redisUrl = process.env.VERIFY_REDIS_URL || 'redis://127.0.0.1:6379';
const portA = Number(process.env.VERIFY_PORT_A || 4311);
const portB = Number(process.env.VERIFY_PORT_B || 4312);
const baseA = `http://127.0.0.1:${portA}`;
const baseB = `http://127.0.0.1:${portB}`;
const jwtSecret = 'redis-verification-only-secret-that-is-at-least-32-chars';
const password = 'Password123';

function databaseName(uri) {
  const withoutQuery = uri.split('?')[0];
  return withoutQuery.slice(withoutQuery.lastIndexOf('/') + 1);
}

if (!databaseName(mongoUri).endsWith('_verify')) {
  console.error(
    `Refusing to run: verification database name must end in "_verify" (got "${databaseName(mongoUri)}")`,
  );
  process.exit(1);
}

// Set env before importing src/config/env.js so dotenv does not override it.
Object.assign(process.env, {
  NODE_ENV: 'development',
  PORT: String(portA),
  MONGO_URI: mongoUri,
  JWT_ACCESS_SECRET: jwtSecret,
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_ISSUER: 'bhejodost-api',
  JWT_AUDIENCE: 'bhejodost-clients',
  REFRESH_TOKEN_TTL_DAYS: '7',
  BCRYPT_ROUNDS: '4',
  REDIS_URL: redisUrl,
  REDIS_REQUIRED: 'true',
  REDIS_CONNECT_TIMEOUT_MS: '3000',
  AUTH_RATE_LIMIT_WINDOW_SECONDS: '60',
  AUTH_RATE_LIMIT_MAX: '1000',
  LOCATION_RATE_LIMIT_WINDOW_SECONDS: '60',
  LOCATION_RATE_LIMIT_MAX: '3',
  TRUST_PROXY: 'false',
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: 'lax',
  CORS_ORIGINS: 'http://localhost:5173',
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestJson(base, method, urlPath, { token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }

  return { status: res.status, headers: res.headers, body: parsed };
}

function startApi(port, label) {
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: repoRoot,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs = [];
  child.stdout.on('data', (chunk) => logs.push(chunk.toString()));
  child.stderr.on('data', (chunk) => logs.push(chunk.toString()));

  return { child, label, logs };
}

async function waitForHealth(server, base) {
  const deadline = Date.now() + 20_000;

  while (Date.now() < deadline) {
    if (server.child.exitCode !== null || server.child.signalCode !== null) {
      throw new Error(
        `${server.label} exited early (code ${server.child.exitCode}, signal ${server.child.signalCode}):\n${server.logs.join('')}`,
      );
    }

    try {
      const res = await requestJson(base, 'GET', '/api/v1/health');
      if (
        res.status === 200 &&
        res.body?.data?.db === 'connected' &&
        res.body?.data?.redis === 'ready'
      ) {
        return res.body.data;
      }
    } catch {
      // Server not listening yet.
    }

    await sleep(150);
  }

  throw new Error(`${server.label} did not become healthy:\n${server.logs.join('')}`);
}

async function stopApi(server) {
  if (!server || server.child.exitCode !== null || server.child.signalCode !== null) return;

  const exited = once(server.child, 'exit');
  server.child.kill('SIGTERM');
  await Promise.race([exited, sleep(5000)]);

  if (server.child.exitCode === null && server.child.signalCode === null) {
    server.child.kill('SIGKILL');
    await Promise.race([once(server.child, 'exit'), sleep(2000)]);
  }
}

function connectSocket(token, base) {
  return new Promise((resolve, reject) => {
    const socket = createClient(base, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      timeout: 5000,
      auth: { token },
    });

    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error(`Timed out connecting socket to ${base}`));
    }, 6000);

    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });

    socket.once('connect_error', (error) => {
      clearTimeout(timer);
      socket.disconnect();
      reject(error);
    });
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for ack: ${event}`)),
      5000,
    );
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

function waitForEvent(socket, event, predicate = () => true, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for "${event}"`));
    }, timeoutMs);

    function handler(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }

    socket.on(event, handler);
  });
}

function validOrder() {
  return {
    pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
    dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
    recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
    parcel: { description: 'Small electronics box', weightKg: 1.5 },
  };
}

function check(condition, message) {
  if (!condition) throw new Error(`Check failed: ${message}`);
  console.log(`  ok  ${message}`);
}

async function main() {
  const { env } = await import('../src/config/env.js');
  const { connectDb, disconnectDb } = await import('../src/config/db.js');
  const { ROLES } = await import('../src/constants/roles.js');
  const { User } = await import('../src/models/user.model.js');

  let serverA = null;
  let serverB = null;
  const sockets = [];

  try {
    await connectDb(env.MONGO_URI);
    await User.db.dropDatabase();

    const passwordHash = await bcrypt.hash(password, 4);
    await User.create([
      {
        name: 'Verify Customer',
        email: 'customer@verify.test',
        passwordHash,
        role: ROLES.CUSTOMER,
      },
      {
        name: 'Verify Driver',
        email: 'driver@verify.test',
        passwordHash,
        role: ROLES.DRIVER,
      },
      {
        name: 'Verify Admin',
        email: 'admin@verify.test',
        passwordHash,
        role: ROLES.ADMIN,
      },
    ]);

    console.log('Starting two API instances with REDIS_REQUIRED=true...');
    serverA = startApi(portA, 'api-A');
    serverB = startApi(portB, 'api-B');

    const [healthA, healthB] = await Promise.all([
      waitForHealth(serverA, baseA),
      waitForHealth(serverB, baseB),
    ]);

    check(healthA.redis === 'ready' && healthB.redis === 'ready', 'both instances report redis=ready');

    async function login(email, base = baseA) {
      const res = await requestJson(base, 'POST', '/api/v1/auth/login', {
        body: { email, password },
      });
      if (res.status !== 200) {
        throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
      }
      return res.body.data.accessToken;
    }

    const [customerToken, driverToken, adminToken] = await Promise.all([
      login('customer@verify.test'),
      login('driver@verify.test', baseB),
      login('admin@verify.test', baseA),
    ]);

    const created = await requestJson(baseA, 'POST', '/api/v1/orders', {
      token: customerToken,
      body: validOrder(),
    });
    check(created.status === 201, 'order created through api-A');
    const order = created.body.data.order;

    const customerSocket = await connectSocket(customerToken, baseA);
    sockets.push(customerSocket);

    // Cross-instance notification: assignment happens on B, customer socket is on A.
    const assignmentNotification = waitForEvent(
      customerSocket,
      'notification:new',
      (notification) =>
        notification.type === 'order_assigned' && notification.data.orderId === order.id,
    );

    const assigned = await requestJson(baseB, 'PATCH', `/api/v1/orders/${order.id}/assign`, {
      token: adminToken,
      body: { driverId: (await User.findOne({ email: 'driver@verify.test' })).id },
    });
    check(assigned.status === 200, 'order assigned through api-B');

    const notification = await assignmentNotification;
    check(
      notification.title === 'Driver assigned',
      'notification created on B reaches customer socket on A via Redis adapter',
    );

    const driverSocket = await connectSocket(driverToken, baseB);
    sockets.push(driverSocket);

    // Cross-instance GPS: driver emits on B, customer listens on A.
    const firstLocation = waitForEvent(
      customerSocket,
      'order:location',
      (location) => location.orderId === order.id && location.lat === 12.98,
    );

    const pingOne = await emitAck(driverSocket, 'location:update', {
      orderId: order.id,
      lat: 12.98,
      lng: 77.6,
      accuracyMeters: 5,
    });
    check(pingOne.ok === true, 'location:update ack ok on api-B');

    const firstEvent = await firstLocation;
    check(firstEvent.lat === 12.98, 'order:location broadcast crosses from api-B to api-A');

    // Cache written by A must be invalidated by a ping processed on B.
    const latestOne = await requestJson(baseA, 'GET', `/api/v1/orders/${order.id}/location`, {
      token: customerToken,
    });
    check(latestOne.status === 200 && latestOne.body.data.location.lat === 12.98, 'api-A reads and caches latest location from Redis');

    const secondLocation = waitForEvent(
      customerSocket,
      'order:location',
      (location) => location.orderId === order.id && location.lat === 12.99,
    );
    const pingTwo = await emitAck(driverSocket, 'location:update', {
      orderId: order.id,
      lat: 12.99,
      lng: 77.61,
    });
    check(pingTwo.ok === true, 'second GPS ping accepted on api-B');
    await secondLocation;

    const latestTwo = await requestJson(baseA, 'GET', `/api/v1/orders/${order.id}/location`, {
      token: customerToken,
    });
    check(
      latestTwo.status === 200 && latestTwo.body.data.location.lat === 12.99,
      'ping on api-B invalidates cached latest location read by api-A',
    );

    // Shared rate limit: two socket pings already consumed the budget of 3.
    const pingThree = await requestJson(baseA, 'POST', `/api/v1/orders/${order.id}/location`, {
      token: driverToken,
      body: { lat: 13.0, lng: 77.62 },
    });
    check(pingThree.status === 201, 'third GPS ping (REST on api-A) accepted');

    const pingFour = await requestJson(baseB, 'POST', `/api/v1/orders/${order.id}/location`, {
      token: driverToken,
      body: { lat: 13.01, lng: 77.63 },
    });
    check(
      pingFour.status === 429 && pingFour.body?.error?.code === 'TOO_MANY_REQUESTS',
      'fourth GPS ping (REST on api-B) is 429 using shared Redis counter',
    );
    check(
      Number(pingFour.headers.get('retry-after')) > 0,
      '429 response includes Retry-After header',
    );

    console.log('\nLive Redis verification passed.');
  } finally {
    for (const socket of sockets) socket.disconnect();
    await Promise.all([stopApi(serverA), stopApi(serverB)]);

    try {
      const mongoose = (await import('mongoose')).default;
      if (mongoose.connection.readyState === 1) {
        await mongoose.connection.dropDatabase();
      }
      await disconnectDb();
    } catch (error) {
      console.error('Cleanup error:', error.message);
    }
  }
}

main().catch((error) => {
  console.error(`\nLive Redis verification failed: ${error.message}`);
  process.exit(1);
});
