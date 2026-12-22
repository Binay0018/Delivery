import bcrypt from 'bcryptjs';
import { DRIVER_APPROVAL_STATUS } from '../src/constants/driver.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { LocationPing } from '../src/models/locationPing.model.js';
import { User } from '../src/models/user.model.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';

async function createUser({ name, email, role }) {
  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 4);
  return User.create({ name, email, passwordHash, role });
}

async function loginAs(email) {
  const res = await api().post('/api/v1/auth/login').send({ email, password: DEFAULT_PASSWORD });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

function bearer(token) {
  return { Authorization: `Bearer ${token}` };
}

function validOrder() {
  return {
    pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
    dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
    recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
    parcel: { description: 'Small electronics box', weightKg: 1.5 },
    serviceType: 'two_wheeler',
    paymentMethod: 'cod',
  };
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

test('GPS plausibility: rejects an impossible sub-second jump without persisting it', async () => {
  const admin = await createUser({ name: 'Admin', email: 'admin-subsec@example.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Customer', email: 'c-subsec@example.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Driver', email: 'd-subsec@example.com', role: ROLES.DRIVER });
  await DriverProfile.create({
    user: driver._id,
    approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED,
    vehicleType: 'two_wheeler',
    vehicleNumber: 'KA01SUB001',
    isOnline: true,
  });

  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  expect(orderRes.status).toBe(201);
  const orderId = orderRes.body.data.order.id;
  const assignRes = await api()
    .patch(`/api/v1/orders/${orderId}/assign`)
    .set(bearer(adminToken))
    .send({ driverId: String(driver._id) });
  expect(assignRes.status).toBe(200);

  const first = await api()
    .post(`/api/v1/orders/${orderId}/location`)
    .set(bearer(driverToken))
    .send({ lat: 12.9716, lng: 77.5946 });
  expect(first.status).toBe(201);

  // Make the previous snapshot ~50 ms old, so the next request is guaranteed
  // to exercise the sub-second branch of the plausibility guard.
  await DriverLocation.updateOne(
    { driver: driver._id },
    { $set: { updatedAt: new Date(Date.now() - 50) } },
    { timestamps: false },
  );

  // ~500 km away in well under a second.
  const bad = await api()
    .post(`/api/v1/orders/${orderId}/location`)
    .set(bearer(driverToken))
    .send({ lat: 17.385, lng: 78.4867 });

  expect(bad.status).toBe(422);
  expect(bad.body.error.code).toBe('IMPLAUSIBLE_LOCATION');
  expect(bad.body.error.details.deltaSeconds).toBeGreaterThanOrEqual(0);
  expect(bad.body.error.details.deltaSeconds).toBeLessThan(1);

  expect(await LocationPing.countDocuments({ order: orderId })).toBe(1);
  const snapshot = await DriverLocation.findOne({ driver: driver._id }).lean();
  expect(snapshot.location.coordinates[1]).toBeCloseTo(12.9716, 3);
});
