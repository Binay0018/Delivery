import { jest } from '@jest/globals';
import bcrypt from 'bcryptjs';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { io as createClient } from 'socket.io-client';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { LocationPing } from '../src/models/locationPing.model.js';
import { Notification } from '../src/models/notification.model.js';
import { Order } from '../src/models/order.model.js';
import { User } from '../src/models/user.model.js';
import { deriveOrderOtp } from '../src/services/otp.service.js';
import { closeSocketServer, initSocketServer } from '../src/realtime/socket.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';
import { ensureApprovedDriverProfile } from './helpers/driver.js';

jest.setTimeout(20000);

let httpServer;
let ioServer;
let socketUrl;
const openClients = new Set();

async function createUser({
  name = 'Test User',
  email,
  role = ROLES.CUSTOMER,
  password = DEFAULT_PASSWORD,
}) {
  const passwordHash = await bcrypt.hash(password, 4);
  return User.create({ name, email, passwordHash, role });
}

async function loginToken(email, password = DEFAULT_PASSWORD) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

function validOrder() {
  return {
    pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
    dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
    recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
    parcel: { description: 'Small electronics box', weightKg: 1.5 },
    notes: 'Call on arrival',
  };
}

function reading(overrides = {}) {
  return {
    lat: 12.9716,
    lng: 77.5946,
    accuracyMeters: 8,
    heading: 90,
    speedKph: 24,
    ...overrides,
  };
}

async function createOrder(customerToken) {
  const res = await api()
    .post('/api/v1/orders')
    .set(authHeaders(customerToken))
    .send(validOrder());
  expect(res.status).toBe(201);
  return res.body.data.order;
}

async function assignDriver(adminToken, orderId, driverId) {
  await ensureApprovedDriverProfile(driverId);
  const res = await api()
    .patch(`/api/v1/orders/${orderId}/assign`)
    .set(authHeaders(adminToken))
    .send({ driverId });
  expect(res.status).toBe(200);
  return res.body.data.order;
}

async function updateOrderStatus(token, orderId, status) {
  const body = { status };
  if (status === ORDER_STATUS.DELIVERED) body.cashCollected = true;
  if ((status === ORDER_STATUS.PICKED_UP || status === ORDER_STATUS.DELIVERED)) {
    const order = await Order.findById(orderId).lean();
    if (order) {
      const purpose = status === ORDER_STATUS.PICKED_UP ? 'pickup' : 'delivery';
      const nonce = order.otp?.[purpose]?.nonce;
      if (nonce) body.otp = deriveOrderOtp({ orderId: String(orderId), purpose, nonce });
      const target = status === ORDER_STATUS.PICKED_UP ? order.pickup : order.dropoff;
      const driverId = order.driver;
      if (driverId && target?.lat != null && target?.lng != null) {
        await DriverLocation.findOneAndUpdate(
          { driver: driverId },
          { $set: { order: order._id, location: { type: 'Point', coordinates: [target.lng, target.lat] }, updatedAt: new Date() } },
          { upsert: true },
        );
      }
    }
  }
  return api()
    .patch(`/api/v1/orders/${orderId}/status`)
    .set(authHeaders(token))
    .send(body);
}

function postLocation(token, orderId, body) {
  return api()
    .post(`/api/v1/orders/${orderId}/location`)
    .set(authHeaders(token))
    .send(body);
}

async function seedActors() {
  const customer = await createUser({ name: 'Asha', email: 'asha@example.com' });
  const otherCustomer = await createUser({ name: 'Bala', email: 'bala@example.com' });
  const driver = await createUser({
    name: 'Driver One',
    email: 'driver1@example.com',
    role: ROLES.DRIVER,
  });
  const otherDriver = await createUser({
    name: 'Driver Two',
    email: 'driver2@example.com',
    role: ROLES.DRIVER,
  });
  const admin = await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

  return {
    customer,
    otherCustomer,
    driver,
    otherDriver,
    admin,
    tokens: {
      customer: await loginToken('asha@example.com'),
      otherCustomer: await loginToken('bala@example.com'),
      driver: await loginToken('driver1@example.com'),
      otherDriver: await loginToken('driver2@example.com'),
      admin: await loginToken('admin@example.com'),
    },
  };
}

function connectClient(token, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = createClient(socketUrl, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      timeout: 4000,
      ...options,
      auth: token === undefined ? {} : { token },
    });

    const onConnect = () => {
      cleanup();
      openClients.add(socket);
      resolve(socket);
    };
    const onError = (error) => {
      cleanup();
      socket.disconnect();
      reject(error);
    };
    function cleanup() {
      socket.off('connect', onConnect);
      socket.off('connect_error', onError);
    }

    socket.once('connect', onConnect);
    socket.once('connect_error', onError);
  });
}

function connectFailure(token, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = createClient(socketUrl, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      timeout: 4000,
      ...options,
      auth: token === undefined ? {} : { token },
    });

    socket.once('connect', () => {
      socket.disconnect();
      reject(new Error('Expected the socket connection to be rejected'));
    });
    socket.once('connect_error', (error) => {
      const result = { message: error.message, data: error.data };
      socket.disconnect();
      resolve(result);
    });
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ack: ${event}`)), 4000);
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

function waitForEvent(socket, event, predicate = () => true, timeoutMs = 4000) {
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

function expectNoEvent(socket, event, ms = 250) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve();
    }, ms);

    function handler() {
      clearTimeout(timer);
      socket.off(event, handler);
      reject(new Error(`Unexpected "${event}" event received`));
    }

    socket.on(event, handler);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeAll(async () => {
  await connectTestDb();

  httpServer = http.createServer(app);
  ioServer = await initSocketServer(httpServer);

  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', resolve);
  });

  const { port } = httpServer.address();
  socketUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  for (const socket of openClients) {
    socket.disconnect();
  }
  openClients.clear();
  await clearTestDb();
});

afterAll(async () => {
  await closeSocketServer(ioServer);
  await disconnectTestDb();
});

describe('Socket.IO authentication', () => {
  test('rejects missing, invalid, expired, and deleted-user tokens', async () => {
    const customer = await createUser({ name: 'Asha', email: 'asha@example.com' });
    const validToken = await loginToken('asha@example.com');

    const missing = await connectFailure(undefined);
    expect(missing.message).toContain('Authentication required');
    expect(missing.data.code).toBe('UNAUTHORIZED');

    const invalid = await connectFailure('garbage.token.value');
    expect(invalid.data.code).toBe('INVALID_ACCESS_TOKEN');

    const expiredToken = jwt.sign(
      { sub: customer._id.toString(), role: ROLES.CUSTOMER, type: 'access' },
      env.JWT_ACCESS_SECRET,
      {
        algorithm: 'HS256',
        expiresIn: -10,
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
        jwtid: 'expired-socket-test',
      },
    );
    const expired = await connectFailure(expiredToken);
    expect(expired.data.code).toBe('ACCESS_TOKEN_EXPIRED');

    // Token for a user that was deleted after the token was issued.
    const deletedUser = await createUser({ name: 'Ghost', email: 'ghost@example.com' });
    const ghostToken = await loginToken('ghost@example.com');
    await User.deleteOne({ _id: deletedUser._id });
    const deleted = await connectFailure(ghostToken);
    expect(deleted.data.code).toBe('INVALID_ACCESS_TOKEN');

    const connected = await connectClient(validToken);
    expect(connected.connected).toBe(true);

    // The Authorization header is accepted as an alternative to auth.token.
    const headerClient = await connectClient(undefined, {
      extraHeaders: { Authorization: `Bearer ${validToken}` },
    });
    expect(headerClient.connected).toBe(true);
  });
});

describe('Socket.IO order room subscriptions', () => {
  test('authorizes subscriptions by role and ownership', async () => {
    const { driver, tokens } = await seedActors();
    const order = await createOrder(tokens.customer);

    const customerSocket = await connectClient(tokens.customer);
    const otherCustomerSocket = await connectClient(tokens.otherCustomer);
    const driverSocket = await connectClient(tokens.driver);
    const adminSocket = await connectClient(tokens.admin);

    const owner = await emitAck(customerSocket, 'order:subscribe', { orderId: order.id });
    expect(owner.ok).toBe(true);
    expect(owner.data.orderId).toBe(order.id);
    expect([ORDER_STATUS.PENDING, ORDER_STATUS.NO_DRIVER_FOUND]).toContain(owner.data.status);

    const otherCustomer = await emitAck(otherCustomerSocket, 'order:subscribe', {
      orderId: order.id,
    });
    expect(otherCustomer.ok).toBe(false);
    expect(otherCustomer.error.code).toBe('ORDER_ACCESS_DENIED');

    // Driver is not assigned yet.
    const unassignedDriver = await emitAck(driverSocket, 'order:subscribe', {
      orderId: order.id,
    });
    expect(unassignedDriver.ok).toBe(false);
    expect(unassignedDriver.error.code).toBe('ORDER_ACCESS_DENIED');

    const admin = await emitAck(adminSocket, 'order:subscribe', { orderId: order.id });
    expect(admin.ok).toBe(true);

    const invalidPayload = await emitAck(customerSocket, 'order:subscribe', {
      orderId: 'not-an-object-id',
    });
    expect(invalidPayload.ok).toBe(false);
    expect(invalidPayload.error.code).toBe('VALIDATION_ERROR');

    const unknownPayload = await emitAck(customerSocket, 'order:subscribe', {
      orderId: order.id,
      extra: true,
    });
    expect(unknownPayload.ok).toBe(false);
    expect(unknownPayload.error.code).toBe('VALIDATION_ERROR');

    const unknownOrder = await emitAck(customerSocket, 'order:subscribe', {
      orderId: '507f1f77bcf86cd799439011',
    });
    expect(unknownOrder.ok).toBe(false);
    expect(unknownOrder.error.code).toBe('ORDER_NOT_FOUND');

    // Once assigned, the driver may subscribe.
    await assignDriver(tokens.admin, order.id, driver._id);

    const assignedDriver = await emitAck(driverSocket, 'order:subscribe', {
      orderId: order.id,
    });
    expect(assignedDriver).toEqual({
      ok: true,
      data: { orderId: order.id, status: ORDER_STATUS.ASSIGNED },
    });

    const unsubscribe = await emitAck(customerSocket, 'order:unsubscribe', {
      orderId: order.id,
    });
    expect(unsubscribe.ok).toBe(true);
  });

  test('broadcasts order lifecycle events to the right users exactly once', async () => {
    const { customer, driver, tokens } = await seedActors();

    const customerSocket = await connectClient(tokens.customer);
    const otherCustomerSocket = await connectClient(tokens.otherCustomer);
    const driverSocket = await connectClient(tokens.driver);
    const adminSocket = await connectClient(tokens.admin);

    // First order is used for assign/status/cancel broadcasts.
    const order = await createOrder(tokens.customer);

    // Customer is in both their personal room and the order room after subscribing.
    const subscribe = await emitAck(customerSocket, 'order:subscribe', { orderId: order.id });
    expect(subscribe.ok).toBe(true);

    // --- created ---
    const customerCreated = waitForEvent(
      customerSocket,
      'order:updated',
      (event) => event.action === 'created',
    );
    const adminCreated = waitForEvent(
      adminSocket,
      'order:updated',
      (event) => event.action === 'created',
    );
    const otherCustomerQuiet = expectNoEvent(otherCustomerSocket, 'order:updated');
    const createdOrder = await createOrder(tokens.customer);

    const createdEvent = await customerCreated;
    const createdAdminEvent = await adminCreated;
    await otherCustomerQuiet;

    expect(createdEvent.order.id).toBe(createdOrder.id);
    expect(createdEvent.order.status).toBe(ORDER_STATUS.PENDING);
    expect(createdEvent.order.customer.id).toBe(customer._id.toString());
    expect(createdAdminEvent.order.id).toBe(createdOrder.id);

    // --- assigned ---
    const customerAssigned = waitForEvent(
      customerSocket,
      'order:updated',
      (event) => event.action === 'assigned' && event.order.id === order.id,
    );
    const driverAssigned = waitForEvent(
      driverSocket,
      'order:updated',
      (event) => event.action === 'assigned' && event.order.id === order.id,
    );
    const adminAssigned = waitForEvent(
      adminSocket,
      'order:updated',
      (event) => event.action === 'assigned' && event.order.id === order.id,
    );
    const otherCustomerStillQuiet = expectNoEvent(otherCustomerSocket, 'order:updated');

    await assignDriver(tokens.admin, order.id, driver._id);
    const [assignedCustomerEvent, assignedDriverEvent, assignedAdminEvent] = await Promise.all([
      customerAssigned,
      driverAssigned,
      adminAssigned,
      otherCustomerStillQuiet,
    ]);

    expect(assignedDriverEvent.order.driver.id).toBe(driver._id.toString());
    expect(assignedCustomerEvent.order.status).toBe(ORDER_STATUS.ASSIGNED);
    expect(assignedAdminEvent.order.status).toBe(ORDER_STATUS.ASSIGNED);

    // --- status update, subscribed to order room AND personal room: one delivery ---
    expect((await emitAck(customerSocket, 'order:subscribe', { orderId: order.id })).ok).toBe(
      true,
    );

    const received = [];
    const collector = (event) => received.push(event);
    customerSocket.on('order:updated', collector);

    const statusEventPromise = waitForEvent(
      customerSocket,
      'order:updated',
      (event) => event.action === 'status_updated' && event.order.id === order.id,
    );
    const statusRes = await updateOrderStatus(
      tokens.driver,
      order.id,
      ORDER_STATUS.PICKED_UP,
    );
    expect(statusRes.status).toBe(200);
    const statusEvent = await statusEventPromise;
    await sleep(200);
    customerSocket.off('order:updated', collector);

    expect(statusEvent.order.status).toBe(ORDER_STATUS.PICKED_UP);
    const statuses = statusEvent.order.statusHistory.map((entry) => entry.status);
    expect(statuses[0]).toBe(ORDER_STATUS.PENDING);
    expect(statuses).toContain(ORDER_STATUS.ASSIGNED);
    expect(statuses[statuses.length - 1]).toBe(ORDER_STATUS.PICKED_UP);
    expect(
      received.filter(
        (event) => event.action === 'status_updated' && event.order.id === order.id,
      ),
    ).toHaveLength(1);

    // --- cancelled ---
    const secondOrder = await createOrder(tokens.customer);
    const cancelledEventPromise = waitForEvent(
      customerSocket,
      'order:updated',
      (event) => event.action === 'cancelled' && event.order.id === secondOrder.id,
    );
    const cancelRes = await api()
      .patch(`/api/v1/orders/${secondOrder.id}/cancel`)
      .set(authHeaders(tokens.customer))
      .send({ reason: 'Changed my plans' });
    expect(cancelRes.status).toBe(200);
    const cancelledEvent = await cancelledEventPromise;
    expect(cancelledEvent.order.status).toBe(ORDER_STATUS.CANCELLED);
    expect(cancelledEvent.order.cancellationReason).toBe('Changed my plans');
  });
});

describe('In-app notifications over Socket.IO', () => {
  test('pushes persisted notifications to the target user rooms', async () => {
    const { driver, tokens } = await seedActors();
    const order = await createOrder(tokens.customer);

    const customerSocket = await connectClient(tokens.customer);
    const driverSocket = await connectClient(tokens.driver);

    const customerNotification = waitForEvent(
      customerSocket,
      'notification:new',
      (notification) =>
        notification.type === 'order_assigned' && notification.data.orderId === order.id,
    );
    const driverNotification = waitForEvent(
      driverSocket,
      'notification:new',
      (notification) =>
        notification.type === 'order_assigned' && notification.data.orderId === order.id,
    );

    await assignDriver(tokens.admin, order.id, driver._id);

    const [customerEvent, driverEvent] = await Promise.all([
      customerNotification,
      driverNotification,
    ]);

    expect(customerEvent).toMatchObject({
      type: 'order_assigned',
      title: 'Driver assigned',
      readAt: null,
      data: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: ORDER_STATUS.ASSIGNED,
      },
    });
    expect(driverEvent).toMatchObject({
      type: 'order_assigned',
      title: 'New delivery assigned',
      readAt: null,
      data: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: ORDER_STATUS.ASSIGNED,
      },
    });
    expect(customerEvent.id).not.toBe(driverEvent.id);

    // Persisted once per recipient before the socket broadcast.
    expect(await Notification.countDocuments({ 'data.orderId': order.id })).toBe(2);
  });
});

describe('Live location over Socket.IO', () => {
  test('the assigned driver shares GPS and authorized viewers receive it', async () => {
    const { driver, tokens } = await seedActors();
    const order = await createOrder(tokens.customer);
    await assignDriver(tokens.admin, order.id, driver._id);

    const customerSocket = await connectClient(tokens.customer);
    const otherCustomerSocket = await connectClient(tokens.otherCustomer);
    const driverSocket = await connectClient(tokens.driver);
    const adminSocket = await connectClient(tokens.admin);

    const customerLocation = waitForEvent(
      customerSocket,
      'order:location',
      (event) => event.orderId === order.id,
    );
    const adminLocation = waitForEvent(
      adminSocket,
      'order:location',
      (event) => event.orderId === order.id,
    );
    const otherCustomerQuiet = expectNoEvent(otherCustomerSocket, 'order:location');

    const payload = {
      orderId: order.id,
      ...reading({ lat: 12.98, lng: 77.6, accuracyMeters: 5, heading: 45, speedKph: 30 }),
    };
    const ack = await emitAck(driverSocket, 'location:update', payload);
    expect(ack.ok).toBe(true);
    expect(ack.data.location).toMatchObject({
      orderId: order.id,
      driverId: driver._id.toString(),
      lat: 12.98,
      lng: 77.6,
      accuracyMeters: 5,
      heading: 45,
      speedKph: 30,
    });
    expect(ack.data.location.recordedAt).toEqual(expect.any(String));

    const [customerEvent, adminEvent] = await Promise.all([
      customerLocation,
      adminLocation,
      otherCustomerQuiet,
    ]);
    expect(customerEvent).toMatchObject({
      orderId: order.id,
      driverId: driver._id.toString(),
      lat: 12.98,
      lng: 77.6,
      accuracyMeters: 5,
      heading: 45,
      speedKph: 30,
    });
    expect(adminEvent.id).toBe(customerEvent.id);

    // Persisted: full history ping + latest-location snapshot.
    expect(await LocationPing.countDocuments({ order: order.id })).toBe(1);
    const snapshot = await DriverLocation.findOne({ driver: driver._id });
    expect(snapshot.order.toString()).toBe(order.id);
    expect(snapshot.location).toMatchObject({ type: 'Point', coordinates: [77.6, 12.98] });

    // The REST endpoints return the same stored location.
    const latest = await api()
      .get(`/api/v1/orders/${order.id}/location`)
      .set(authHeaders(tokens.customer));
    expect(latest.status).toBe(200);
    expect(latest.body.data.location).toMatchObject({
      id: customerEvent.id,
      lat: 12.98,
      lng: 77.6,
    });

    const history = await api()
      .get(`/api/v1/orders/${order.id}/location/history`)
      .set(authHeaders(tokens.customer));
    expect(history.status).toBe(200);
    expect(history.body.data.locations).toHaveLength(1);
  });

  test('rejects invalid and unauthorized location events without persisting', async () => {
    const { driver, tokens } = await seedActors();
    const order = await createOrder(tokens.customer);
    await assignDriver(tokens.admin, order.id, driver._id);

    const customerSocket = await connectClient(tokens.customer);
    const driverSocket = await connectClient(tokens.driver);
    const otherDriverSocket = await connectClient(tokens.otherDriver);

    const badLat = await emitAck(driverSocket, 'location:update', {
      orderId: order.id,
      ...reading({ lat: 999 }),
    });
    expect(badLat.ok).toBe(false);
    expect(badLat.error.code).toBe('VALIDATION_ERROR');

    const unknownField = await emitAck(driverSocket, 'location:update', {
      orderId: order.id,
      ...reading(),
      spoofed: true,
    });
    expect(unknownField.ok).toBe(false);
    expect(unknownField.error.code).toBe('VALIDATION_ERROR');

    const invalidOrderId = await emitAck(driverSocket, 'location:update', {
      orderId: 'not-an-id',
      ...reading(),
    });
    expect(invalidOrderId.ok).toBe(false);
    expect(invalidOrderId.error.code).toBe('VALIDATION_ERROR');

    const missingOrder = await emitAck(driverSocket, 'location:update', {
      orderId: '507f1f77bcf86cd799439011',
      ...reading(),
    });
    expect(missingOrder.ok).toBe(false);
    expect(missingOrder.error.code).toBe('ORDER_NOT_FOUND');

    const customerAttempt = await emitAck(customerSocket, 'location:update', {
      orderId: order.id,
      ...reading(),
    });
    expect(customerAttempt.ok).toBe(false);
    expect(customerAttempt.error.code).toBe('FORBIDDEN');

    const wrongDriver = await emitAck(otherDriverSocket, 'location:update', {
      orderId: order.id,
      ...reading(),
    });
    expect(wrongDriver.ok).toBe(false);
    expect(wrongDriver.error.code).toBe('ORDER_ACCESS_DENIED');

    expect(await LocationPing.countDocuments()).toBe(0);
    expect(await DriverLocation.countDocuments()).toBe(0);

    // Once the order is delivered, tracking is closed.
    for (const status of [
      ORDER_STATUS.PICKED_UP,
      ORDER_STATUS.IN_TRANSIT,
      ORDER_STATUS.DELIVERED,
    ]) {
      expect((await updateOrderStatus(tokens.driver, order.id, status)).status).toBe(200);
    }

    const afterDelivery = await emitAck(driverSocket, 'location:update', {
      orderId: order.id,
      ...reading(),
    });
    expect(afterDelivery.ok).toBe(false);
    expect(afterDelivery.error.code).toBe('ORDER_NOT_TRACKABLE');
    expect(afterDelivery.error.details).toEqual({ status: ORDER_STATUS.DELIVERED });

    expect(await LocationPing.countDocuments()).toBe(0);
  });
});

describe('Location REST endpoints', () => {
  test('the assigned driver posts readings and tracking access is enforced', async () => {
    const { driver, tokens } = await seedActors();
    const order = await createOrder(tokens.customer);
    await assignDriver(tokens.admin, order.id, driver._id);

    const customerAttempt = await postLocation(tokens.customer, order.id, reading());
    expect(customerAttempt.status).toBe(403);
    expect(customerAttempt.body.error.code).toBe('FORBIDDEN');

    const adminAttempt = await postLocation(tokens.admin, order.id, reading());
    expect(adminAttempt.status).toBe(403);

    const wrongDriver = await postLocation(tokens.otherDriver, order.id, reading());
    expect(wrongDriver.status).toBe(403);
    expect(wrongDriver.body.error.code).toBe('ORDER_ACCESS_DENIED');

    const invalidBody = await postLocation(tokens.driver, order.id, reading({ lat: 200 }));
    expect(invalidBody.status).toBe(400);
    expect(invalidBody.body.error.code).toBe('VALIDATION_ERROR');

    const unknownField = await postLocation(tokens.driver, order.id, {
      ...reading(),
      recordedAt: '2020-01-01T00:00:00.000Z',
    });
    expect(unknownField.status).toBe(400);
    expect(unknownField.body.error.code).toBe('VALIDATION_ERROR');

    const missingOrder = await postLocation(
      tokens.driver,
      '507f1f77bcf86cd799439011',
      reading(),
    );
    expect(missingOrder.status).toBe(404);
    expect(missingOrder.body.error.code).toBe('ORDER_NOT_FOUND');

    const first = await postLocation(tokens.driver, order.id, reading());
    expect(first.status).toBe(201);
    const firstLocation = first.body.data.location;
    expect(firstLocation).toMatchObject({
      orderId: order.id,
      driverId: driver._id.toString(),
      lat: 12.9716,
      lng: 77.5946,
      accuracyMeters: 8,
      heading: 90,
      speedKph: 24,
    });
    expect(firstLocation.recordedAt).toEqual(expect.any(String));

    // The second ping is a realistic drive later: backdate the stored snapshot
    // so the ~2.5 km move passes the GPS plausibility guard.
    await DriverLocation.updateOne(
      { driver: driver._id },
      { $set: { updatedAt: new Date(Date.now() - 120 * 1000) } },
      { timestamps: false },
    );

    const second = await postLocation(tokens.driver, order.id, {
      lat: 12.99,
      lng: 77.61,
    });
    expect(second.status).toBe(201);
    expect(second.body.data.location.accuracyMeters).toBeNull();

    // Latest returns the newest ping; history is newest-first and limited.
    const latestAsCustomer = await api()
      .get(`/api/v1/orders/${order.id}/location`)
      .set(authHeaders(tokens.customer));
    expect(latestAsCustomer.status).toBe(200);
    expect(latestAsCustomer.body.data.location).toMatchObject({
      id: second.body.data.location.id,
      lat: 12.99,
      lng: 77.61,
    });

    const latestAsDriver = await api()
      .get(`/api/v1/orders/${order.id}/location`)
      .set(authHeaders(tokens.driver));
    expect(latestAsDriver.status).toBe(200);

    const latestAsAdmin = await api()
      .get(`/api/v1/orders/${order.id}/location`)
      .set(authHeaders(tokens.admin));
    expect(latestAsAdmin.status).toBe(200);

    const latestAsOtherCustomer = await api()
      .get(`/api/v1/orders/${order.id}/location`)
      .set(authHeaders(tokens.otherCustomer));
    expect(latestAsOtherCustomer.status).toBe(403);
    expect(latestAsOtherCustomer.body.error.code).toBe('ORDER_ACCESS_DENIED');

    const latestAsOtherDriver = await api()
      .get(`/api/v1/orders/${order.id}/location`)
      .set(authHeaders(tokens.otherDriver));
    expect(latestAsOtherDriver.status).toBe(403);

    const invalidOrderId = await api()
      .get('/api/v1/orders/not-an-id/location')
      .set(authHeaders(tokens.customer));
    expect(invalidOrderId.status).toBe(400);

    const missingLatest = await api()
      .get('/api/v1/orders/507f1f77bcf86cd799439011/location')
      .set(authHeaders(tokens.customer));
    expect(missingLatest.status).toBe(404);
    expect(missingLatest.body.error.code).toBe('ORDER_NOT_FOUND');

    const history = await api()
      .get(`/api/v1/orders/${order.id}/location/history`)
      .set(authHeaders(tokens.customer));
    expect(history.status).toBe(200);
    expect(history.body.data.locations.map((entry) => entry.id)).toEqual([
      second.body.data.location.id,
      firstLocation.id,
    ]);
    expect(history.body.meta).toEqual({ limit: 20, count: 2 });

    const historyLimited = await api()
      .get(`/api/v1/orders/${order.id}/location/history?limit=1`)
      .set(authHeaders(tokens.customer));
    expect(historyLimited.status).toBe(200);
    expect(historyLimited.body.data.locations).toHaveLength(1);
    expect(historyLimited.body.meta).toEqual({ limit: 1, count: 1 });

    const historyBadLimit = await api()
      .get(`/api/v1/orders/${order.id}/location/history?limit=0`)
      .set(authHeaders(tokens.customer));
    expect(historyBadLimit.status).toBe(400);
    expect(historyBadLimit.body.error.code).toBe('VALIDATION_ERROR');

    const historyUnknownQuery = await api()
      .get(`/api/v1/orders/${order.id}/location/history?page=1`)
      .set(authHeaders(tokens.customer));
    expect(historyUnknownQuery.status).toBe(400);

    const historyNoAccess = await api()
      .get(`/api/v1/orders/${order.id}/location/history`)
      .set(authHeaders(tokens.otherCustomer));
    expect(historyNoAccess.status).toBe(403);

    // A second order with no pings yet returns LOCATION_NOT_AVAILABLE.
    const freshOrder = await createOrder(tokens.customer);
    const noLocation = await api()
      .get(`/api/v1/orders/${freshOrder.id}/location`)
      .set(authHeaders(tokens.customer));
    expect(noLocation.status).toBe(404);
    expect(noLocation.body.error.code).toBe('LOCATION_NOT_AVAILABLE');

    // Delivered orders reject new pings.
    for (const status of [
      ORDER_STATUS.PICKED_UP,
      ORDER_STATUS.IN_TRANSIT,
      ORDER_STATUS.DELIVERED,
    ]) {
      expect((await updateOrderStatus(tokens.driver, order.id, status)).status).toBe(200);
    }

    const afterDelivery = await postLocation(tokens.driver, order.id, reading());
    expect(afterDelivery.status).toBe(409);
    expect(afterDelivery.body.error.code).toBe('ORDER_NOT_TRACKABLE');
    expect(afterDelivery.body.error.details).toEqual({ status: ORDER_STATUS.DELIVERED });
    expect(await LocationPing.countDocuments({ order: order.id })).toBe(2);
  });

  test('admin live map lists the latest location per driver and is admin-only', async () => {
    const { driver, otherDriver, tokens } = await seedActors();

    const orderOne = await createOrder(tokens.customer);
    const orderTwo = await createOrder(tokens.customer);
    await assignDriver(tokens.admin, orderOne.id, driver._id);
    await assignDriver(tokens.admin, orderTwo.id, otherDriver._id);

    expect((await postLocation(tokens.driver, orderOne.id, reading({ lat: 12.9, lng: 77.5 }))).status).toBe(201);
    // Backdate the snapshot so the ~7.8 km follow-up ping models plausible elapsed travel.
    await DriverLocation.updateOne(
      { driver: driver._id },
      { $set: { updatedAt: new Date(Date.now() - 5 * 60 * 1000) } },
      { timestamps: false },
    );
    expect(
      (await postLocation(tokens.driver, orderOne.id, reading({ lat: 12.95, lng: 77.55 }))).status,
    ).toBe(201);
    expect(
      (await postLocation(tokens.otherDriver, orderTwo.id, reading({ lat: 13.0, lng: 77.7 }))).status,
    ).toBe(201);

    // Two snapshot documents, even though there were three pings.
    expect(await DriverLocation.countDocuments()).toBe(2);
    expect(await LocationPing.countDocuments()).toBe(3);

    const map = await api()
      .get('/api/v1/admin/driver-locations')
      .set(authHeaders(tokens.admin));
    expect(map.status).toBe(200);
    expect(map.body.data.locations).toHaveLength(2);
    expect(map.body.meta).toEqual({ limit: 50, count: 2 });

    const driverOneEntry = map.body.data.locations.find(
      (entry) => entry.driverId === driver._id.toString(),
    );
    expect(driverOneEntry).toMatchObject({
      lat: 12.95,
      lng: 77.55,
      driver: {
        id: driver._id.toString(),
        name: 'Driver One',
        email: 'driver1@example.com',
        role: ROLES.DRIVER,
      },
      order: {
        id: orderOne.id,
        orderNumber: orderOne.orderNumber,
        status: ORDER_STATUS.ASSIGNED,
      },
    });
    expect(driverOneEntry.updatedAt).toEqual(expect.any(String));

    const limited = await api()
      .get('/api/v1/admin/driver-locations?limit=1')
      .set(authHeaders(tokens.admin));
    expect(limited.status).toBe(200);
    expect(limited.body.data.locations).toHaveLength(1);
    expect(limited.body.meta).toEqual({ limit: 1, count: 1 });

    const badLimit = await api()
      .get('/api/v1/admin/driver-locations?limit=500')
      .set(authHeaders(tokens.admin));
    expect(badLimit.status).toBe(400);
    expect(badLimit.body.error.code).toBe('VALIDATION_ERROR');

    const unknownQuery = await api()
      .get('/api/v1/admin/driver-locations?status=assigned')
      .set(authHeaders(tokens.admin));
    expect(unknownQuery.status).toBe(400);

    const customerAttempt = await api()
      .get('/api/v1/admin/driver-locations')
      .set(authHeaders(tokens.customer));
    expect(customerAttempt.status).toBe(403);

    const driverAttempt = await api()
      .get('/api/v1/admin/driver-locations')
      .set(authHeaders(tokens.driver));
    expect(driverAttempt.status).toBe(403);

    const anonymous = await api().get('/api/v1/admin/driver-locations');
    expect(anonymous.status).toBe(401);
  });
});
