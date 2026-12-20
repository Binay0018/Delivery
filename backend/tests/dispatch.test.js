import bcrypt from 'bcryptjs';
import { DISPATCH_STATUS, DRIVER_APPROVAL_STATUS, OFFER_STATUS } from '../src/constants/driver.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverOffer } from '../src/models/driverOffer.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { Order } from '../src/models/order.model.js';
import { User } from '../src/models/user.model.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';

async function createUser({ name = 'Test User', email, role = ROLES.CUSTOMER, password = DEFAULT_PASSWORD }) {
  const passwordHash = await bcrypt.hash(password, 4);
  return User.create({ name, email, passwordHash, role });
}

async function loginAs(email, password = DEFAULT_PASSWORD) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

function bearer(token) {
  return { Authorization: `Bearer ${token}` };
}

function validOrder(overrides = {}) {
  return {
    pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
    dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
    recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
    parcel: { description: 'Small electronics box', weightKg: 1.5 },
    serviceType: 'two_wheeler',
    notes: 'Call on arrival',
    ...overrides,
  };
}

async function createOrderAs(token, body = validOrder()) {
  const res = await api().post('/api/v1/orders').set(bearer(token)).send(body);
  expect(res.status).toBe(201);
  return res.body.data.order;
}

async function seedApprovedDriver({ name, email, lat = 12.9719, lng = 77.5948, vehicleType = 'two_wheeler' }) {
  const driver = await createUser({ name, email, role: ROLES.DRIVER });
  const token = await loginAs(email);

  await DriverProfile.findOneAndUpdate(
    { user: driver._id },
    {
      $set: {
        user: driver._id,
        approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED,
        vehicleType,
        vehicleNumber: `KA01${email.slice(0, 2).toUpperCase()}1234`,
        isOnline: true,
        location: { type: 'Point', coordinates: [lng, lat] },
        locationUpdatedAt: new Date(),
        onlineSince: new Date(),
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );

  return { driver, token };
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

describe('Driver profile and approval', () => {
  test('driver can save profile, upload a document, and admin can approve', async () => {
    const driver = await createUser({ name: 'Driver One', email: 'driver1@example.com', role: ROLES.DRIVER });
    const admin = await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });
    const driverToken = await loginAs('driver1@example.com');
    const adminToken = await loginAs('admin@example.com');

    const profileRes = await api()
      .put('/api/v1/drivers/me/profile')
      .set(bearer(driverToken))
      .send({ vehicleType: 'two_wheeler', vehicleNumber: 'KA 01 AB 1234', licenseNumber: 'DL12345' });
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.profile.approvalStatus).toBe(DRIVER_APPROVAL_STATUS.PENDING);

    for (const kind of ['driving_license', 'vehicle_rc', 'insurance']) {
      const uploadRes = await api()
        .post('/api/v1/drivers/me/documents')
        .set(bearer(driverToken))
        .send({
          kind,
          fileName: `${kind}.pdf`,
          mimeType: 'application/pdf',
          contentBase64: Buffer.from(`%PDF-1.4 ${kind} document`).toString('base64'),
        });
      expect(uploadRes.status).toBe(201);
      expect(uploadRes.body.data.document.kind).toBe(kind);
    }

    const adminList = await api()
      .get('/api/v1/admin/drivers?approvalStatus=pending')
      .set(bearer(adminToken));
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.drivers.some((d) => d.user.id === String(driver._id))).toBe(true);

    const reviewRes = await api()
      .patch(`/api/v1/admin/drivers/${driver._id}/approval`)
      .set(bearer(adminToken))
      .send({ status: DRIVER_APPROVAL_STATUS.APPROVED });
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.data.driver.approvalStatus).toBe(DRIVER_APPROVAL_STATUS.APPROVED);
  });
});

describe('Dispatch and offers', () => {
  test('creating an order dispatches to nearest online approved driver and driver can accept', async () => {
    const customer = await createUser({ name: 'Customer', email: 'customer@example.com', role: ROLES.CUSTOMER });
    const { driver, token: driverToken } = await seedApprovedDriver({
      name: 'Driver Near',
      email: 'near@example.com',
      lat: 12.972,
      lng: 77.595,
      vehicleType: 'two_wheeler',
    });
    const customerToken = await loginAs('customer@example.com');

    const order = await createOrderAs(customerToken, validOrder());

    const offersRes = await api().get('/api/v1/drivers/me/offers?status=pending').set(bearer(driverToken));
    expect(offersRes.status).toBe(200);
    expect(offersRes.body.data.offers).toHaveLength(1);
    expect(offersRes.body.data.offers[0].order.id).toBe(order.id);

    const offerId = offersRes.body.data.offers[0].id;
    const acceptRes = await api()
      .post(`/api/v1/drivers/me/offers/${offerId}/accept`)
      .set(bearer(driverToken))
      .send({});
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.order.status).toBe(ORDER_STATUS.ASSIGNED);
    expect(acceptRes.body.data.order.driver.id).toBe(String(driver._id));

    const storedOrder = await Order.findById(order.id);
    expect(storedOrder.status).toBe(ORDER_STATUS.ASSIGNED);
    expect(storedOrder.dispatch.status).toBe(DISPATCH_STATUS.ASSIGNED);

    const offer = await DriverOffer.findById(offerId);
    expect(offer.status).toBe(OFFER_STATUS.ACCEPTED);
  });

  test('only one driver can accept the same offer/order race', async () => {
    await createUser({ name: 'Customer', email: 'race-customer@example.com', role: ROLES.CUSTOMER });
    const { token: driverOneToken } = await seedApprovedDriver({
      name: 'Driver One',
      email: 'race1@example.com',
      lat: 12.972,
      lng: 77.595,
    });
    const { token: driverTwoToken } = await seedApprovedDriver({
      name: 'Driver Two',
      email: 'race2@example.com',
      lat: 12.9721,
      lng: 77.5951,
    });
    const customerToken = await loginAs('race-customer@example.com');
    const order = await createOrderAs(customerToken, validOrder());

    const offersOne = await api().get('/api/v1/drivers/me/offers?status=pending').set(bearer(driverOneToken));
    const offersTwo = await api().get('/api/v1/drivers/me/offers?status=pending').set(bearer(driverTwoToken));
    expect(offersOne.body.data.offers).toHaveLength(1);
    expect(offersTwo.body.data.offers).toHaveLength(1);

    const [r1, r2] = await Promise.all([
      api().post(`/api/v1/drivers/me/offers/${offersOne.body.data.offers[0].id}/accept`).set(bearer(driverOneToken)).send({}),
      api().post(`/api/v1/drivers/me/offers/${offersTwo.body.data.offers[0].id}/accept`).set(bearer(driverTwoToken)).send({}),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const stored = await Order.findById(order.id);
    expect(stored.status).toBe(ORDER_STATUS.ASSIGNED);
    expect(stored.driver).toBeTruthy();
  });

  test('a declined/expired offer flow allows redispatch and admin can trigger dispatch', async () => {
    const admin = await createUser({ name: 'Admin', email: 'admin2@example.com', role: ROLES.ADMIN });
    await createUser({ name: 'Customer', email: 'customer2@example.com', role: ROLES.CUSTOMER });
    const { token: driverToken } = await seedApprovedDriver({
      name: 'Driver Decline',
      email: 'decline@example.com',
      lat: 12.972,
      lng: 77.595,
    });
    const adminToken = await loginAs('admin2@example.com');
    const customerToken = await loginAs('customer2@example.com');

    const order = await createOrderAs(customerToken, validOrder());
    const offersRes = await api().get('/api/v1/drivers/me/offers?status=pending').set(bearer(driverToken));
    const offerId = offersRes.body.data.offers[0].id;

    const declineRes = await api()
      .post(`/api/v1/drivers/me/offers/${offerId}/decline`)
      .set(bearer(driverToken))
      .send({ reason: 'Too far' });
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.data.offer.status).toBe(OFFER_STATUS.DECLINED);

    // No other candidates -> order can become exhausted; admin dispatch endpoint should respond.
    const adminDispatch = await api()
      .post(`/api/v1/admin/orders/${order.id}/dispatch`)
      .set(bearer(adminToken))
      .send({});
    expect(adminDispatch.status).toBe(200);
    expect([DISPATCH_STATUS.SEARCHING, DISPATCH_STATUS.EXHAUSTED, DISPATCH_STATUS.ASSIGNED]).toContain(
      adminDispatch.body.data.order.dispatch?.status ?? adminDispatch.body.data.order.dispatchStatus,
    );
  });
});
