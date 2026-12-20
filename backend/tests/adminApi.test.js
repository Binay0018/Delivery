import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { ROLES } from '../src/constants/roles.js';
import { DRIVER_APPROVAL_STATUS } from '../src/constants/driver.js';
import { User } from '../src/models/user.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { Order } from '../src/models/order.model.js';
import { Payment } from '../src/models/payment.model.js';
import { DriverOffer } from '../src/models/driverOffer.model.js';
import { Issue } from '../src/models/issue.model.js';
import { AdminAuditLog } from '../src/models/adminAuditLog.model.js';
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
function bearer(token) { return { Authorization: `Bearer ${token}` }; }

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

test('admin endpoints require auth and admin role', async () => {
  const customer = await createUser({ email: 'c@ex.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ email: 'd@ex.com', role: ROLES.DRIVER });
  const cTok = await loginAs(customer.email);
  const dTok = await loginAs(driver.email);

  const endpoints = [
    ['get', '/api/v1/admin/orders'],
    ['get', '/api/v1/admin/payments'],
    ['get', '/api/v1/admin/vehicle-types'],
    ['get', '/api/v1/admin/analytics/summary'],
    ['get', '/api/v1/admin/live'],
    ['get', '/api/v1/admin/outbox'],
  ];
  for (const [m, url] of endpoints) {
    const unauth = await api()[m](url);
    expect(unauth.status).toBe(401);
    const cust = await api()[m](url).set(bearer(cTok));
    expect(cust.status).toBe(403);
    const drv = await api()[m](url).set(bearer(dTok));
    expect(drv.status).toBe(403);
  }
});

test('admin orders list supports filters/pagination and detail returns grouped data', async () => {
  const admin = await createUser({ name:'Admin', email:'a@ex.com', role: ROLES.ADMIN });
  const customer = await createUser({ name:'Cust', email:'cust@ex.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name:'Drv', email:'drv@ex.com', role: ROLES.DRIVER });
  const adminTok = await loginAs(admin.email);

  const o1 = await new Order({ orderNumber:'LT-ADM-1', customer: customer._id, driver: driver._id, status:'delivered', pickup:{address:'Addr A, BLR',lat:12.9716,lng:77.5946}, dropoff:{address:'Addr B, BLR',lat:12.9756,lng:77.6036}, recipient:{name:'Ravi',phone:'+919999999999'}, serviceType:'two_wheeler', pricing:{currency:'INR',total:50,totalPaise:5000,distanceKm:2}, payment:{method:'online',status:'paid',amountPaise:5000,currency:'INR'}, statusHistory:[{status:'pending',changedBy:customer._id,note:'x'}], assignedAt:new Date(Date.now()-3600000), deliveredAt:new Date() }).save({validateBeforeSave:false});
  await new Order({ orderNumber:'LT-ADM-2', customer: customer._id, status:'pending', pickup:{address:'Addr A, BLR',lat:12.9716,lng:77.5946}, dropoff:{address:'Addr B, BLR',lat:12.9756,lng:77.6036}, recipient:{name:'Sita',phone:'+918888888888'}, serviceType:'mini_truck', pricing:{currency:'INR',total:200,totalPaise:20000,distanceKm:5}, payment:{method:'cod',status:'pending',amountPaise:20000,currency:'INR'}, statusHistory:[{status:'pending',changedBy:customer._id,note:'x'}] }).save({validateBeforeSave:false});
  await Payment.create({ order:o1._id, customer:customer._id, method:'online', provider:'mock', providerOrderId:'p1', amountPaise:5000, currency:'INR', status:'paid' });
  await DriverOffer.create({ order:o1._id, driver:driver._id, status:'accepted', attempt:1, expiresAt:new Date(Date.now()+60000) });
  await Issue.create({ order:o1._id, reporter:customer._id, reporterRole:'customer', type:'other', message:'help', status:'open' });

  const list = await api().get('/api/v1/admin/orders?status=delivered&page=1&limit=10').set(bearer(adminTok));
  expect(list.status).toBe(200);
  expect(list.body.success).toBe(true);
  expect(list.body.data.orders).toHaveLength(1);
  expect(list.body.meta.total).toBe(1);

  const search = await api().get('/api/v1/admin/orders?search=8888').set(bearer(adminTok));
  expect(search.status).toBe(200);
  expect(search.body.data.orders[0].orderNumber).toBe('LT-ADM-2');

  const detail = await api().get(`/api/v1/admin/orders/${o1._id}`).set(bearer(adminTok));
  expect(detail.status).toBe(200);
  expect(detail.body.data.order.orderNumber).toBe('LT-ADM-1');
  expect(detail.body.data.payments).toHaveLength(1);
  expect(detail.body.data.offers).toHaveLength(1);
  expect(detail.body.data.issues).toHaveLength(1);
});

test('driver approval requires reason for rejection and writes audit; vehicle type edit validates/audits/updates estimate', async () => {
  const admin = await createUser({ name:'Admin', email:'a2@ex.com', role: ROLES.ADMIN });
  const driver = await createUser({ name:'Drv', email:'drv2@ex.com', role: ROLES.DRIVER });
  const customer = await createUser({ name:'Cust2', email:'cust2@ex.com', role: ROLES.CUSTOMER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.PENDING, vehicleType:'two_wheeler', vehicleNumber:'KA01AB1234' });
  const adminTok = await loginAs(admin.email);
  const custTok = await loginAs(customer.email);

  const missingReason = await api().patch(`/api/v1/admin/drivers/${driver._id}/approval`).set(bearer(adminTok)).send({ status:'rejected' });
  expect(missingReason.status).toBe(400);

  const rejected = await api().patch(`/api/v1/admin/drivers/${driver._id}/approval`).set(bearer(adminTok)).send({ status:'rejected', reason:'Docs unclear' });
  expect(rejected.status).toBe(200);
  expect(rejected.body.data.driver.approvalStatus).toBe('rejected');

  const audit = await AdminAuditLog.find({ action: 'driver.approval' }).lean();
  expect(audit.length).toBe(1);
  expect(audit[0].after.approvalStatus).toBe('rejected');

  // vehicle type
  const bad = await api().patch('/api/v1/admin/vehicle-types/two_wheeler').set(bearer(adminTok)).send({ baseFare: -1 });
  expect(bad.status).toBe(400);

  const beforeEstimate = await api().post('/api/v1/pricing/quote').set(bearer(custTok)).send({ serviceType:'two_wheeler', pickup:{address:'Addr A, BLR',lat:12.9716,lng:77.5946}, dropoff:{address:'Addr B, BLR',lat:12.9756,lng:77.6036}, weightKg:1 });
  expect(beforeEstimate.status).toBe(201);
  const beforeBase = beforeEstimate.body.data.quote.pricing.baseFare;

  const edit = await api().patch('/api/v1/admin/vehicle-types/two_wheeler').set(bearer(adminTok)).send({ baseFare: 99 });
  expect(edit.status).toBe(200);
  const vtAudit = await AdminAuditLog.find({ action: 'vehicle_type.update' }).lean();
  expect(vtAudit.length).toBe(1);
  expect(vtAudit[0].before.baseFare).not.toBe(99);
  expect(vtAudit[0].after.baseFare).toBe(99);

  const afterEstimate = await api().post('/api/v1/pricing/quote').set(bearer(custTok)).send({ serviceType:'two_wheeler', pickup:{address:'Addr A, BLR',lat:12.9716,lng:77.5946}, dropoff:{address:'Addr B, BLR',lat:12.9756,lng:77.6036}, weightKg:1 });
  expect(afterEstimate.status).toBe(201);
  expect(afterEstimate.body.data.quote.pricing.baseFare).toBe(99);
  expect(afterEstimate.body.data.quote.pricing.baseFare).not.toBe(beforeBase);
});

test('analytics summary and live return expected numbers', async () => {
  const admin = await createUser({ name:'Admin', email:'a3@ex.com', role: ROLES.ADMIN });
  const customer = await createUser({ name:'Cust', email:'cust3@ex.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name:'Drv', email:'drv3@ex.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType:'two_wheeler', vehicleNumber:'KA01AB9999', isOnline:true, location:{type:'Point',coordinates:[77.5946,12.9716]} });
  const adminTok = await loginAs(admin.email);

  const now = new Date();
  const delivered = await new Order({ orderNumber:'LT-AN-1', customer: customer._id, driver: driver._id, status:'delivered', pickup:{address:'Addr A, BLR',lat:12.9716,lng:77.5946}, dropoff:{address:'Addr B, BLR',lat:12.9756,lng:77.6036}, recipient:{name:'Ravi',phone:'+919999999999'}, serviceType:'two_wheeler', pricing:{currency:'INR',total:50,totalPaise:5000,distanceKm:2,baseFare:30,platformFee:5,gstAmount:2.5}, payment:{method:'online',status:'paid',amountPaise:5000,currency:'INR'}, statusHistory:[{status:'pending',changedBy:customer._id,note:'x'}], assignedAt:new Date(now.getTime()-30*60000), deliveredAt:now, createdAt:now, updatedAt:now }).save({validateBeforeSave:false});
  await new Order({ orderNumber:'LT-AN-2', customer: customer._id, status:'cancelled', pickup:{address:'Addr A, BLR',lat:12.9716,lng:77.5946}, dropoff:{address:'Addr B, BLR',lat:12.9756,lng:77.6036}, recipient:{name:'Ravi',phone:'+919999999999'}, serviceType:'two_wheeler', pricing:{currency:'INR',total:50,totalPaise:5000,distanceKm:2,baseFare:30,platformFee:5,gstAmount:2.5}, payment:{method:'cod',status:'pending',amountPaise:5000,currency:'INR'}, statusHistory:[{status:'pending',changedBy:customer._id,note:'x'}], createdAt:now, updatedAt:now }).save({ validateBeforeSave:false });
  await new Order({ orderNumber:'LT-AN-3', customer: customer._id, status:'pending', pickup:{address:'Addr A, BLR',lat:12.9716,lng:77.5946}, dropoff:{address:'Addr B, BLR',lat:12.9756,lng:77.6036}, recipient:{name:'Ravi',phone:'+919999999999'}, serviceType:'two_wheeler', pricing:{currency:'INR',total:50,totalPaise:5000,distanceKm:2,baseFare:30,platformFee:5,gstAmount:2.5}, payment:{method:'cod',status:'pending',amountPaise:5000,currency:'INR'}, statusHistory:[{status:'pending',changedBy:customer._id,note:'x'}], createdAt:now, updatedAt:now }).save({ validateBeforeSave:false });
  await Payment.create({ order:delivered._id, customer:customer._id, method:'online', provider:'mock', providerOrderId:'p-an', amountPaise:5000, currency:'INR', status:'paid', createdAt:now, updatedAt:now });
  await DriverOffer.create({ order:delivered._id, driver:driver._id, status:'accepted', attempt:1, expiresAt:new Date(Date.now()+60000), createdAt:now, updatedAt:now });
  await DriverOffer.create({ order:delivered._id, driver:driver._id, status:'declined', attempt:2, expiresAt:new Date(Date.now()+60000), createdAt:now, updatedAt:now });

  const summary = await api().get('/api/v1/admin/analytics/summary').set(bearer(adminTok));
  expect(summary.status).toBe(200);
  expect(summary.body.data.ordersPerDay.reduce((s,r)=>s+r.count,0)).toBe(3);
  expect(summary.body.data.revenuePerDay.reduce((s,r)=>s+r.amountPaise,0)).toBe(5000);
  expect(summary.body.data.averageDeliveryMinutes).toBe(30);
  expect(summary.body.data.acceptanceRate).toBe(50);
  expect(summary.body.data.cancellationRate).toBe(33.33);
  expect(summary.body.data.activeDriversNow).toBe(1);

  const live = await api().get('/api/v1/admin/live').set(bearer(adminTok));
  expect(live.status).toBe(200);
  expect(live.body.data.drivers.length).toBe(1);
  expect(live.body.data.orders.length).toBeGreaterThanOrEqual(1);
});


test('vehicle type override survives pricing module re-init (restart simulation)', async () => {
  const admin = await createUser({ name:'Admin', email:'a4@ex.com', role: ROLES.ADMIN });
  const customer = await createUser({ name:'Cust4', email:'cust4@ex.com', role: ROLES.CUSTOMER });
  const adminTok = await loginAs(admin.email);
  const custTok = await loginAs(customer.email);

  const patch = await api().patch('/api/v1/admin/vehicle-types/two_wheeler').set(bearer(adminTok)).send({ baseFare: 77 });
  expect(patch.status).toBe(200);

  // simulate restart: clear in-memory overrides, then force reload from DB
  const { clearVehicleTypeOverrides, loadVehicleTypeOverrides } = await import('../src/constants/pricingCatalog.js');
  clearVehicleTypeOverrides();
  await loadVehicleTypeOverrides({ force: true });

  const est = await api().post('/api/v1/pricing/quote').set(bearer(custTok)).send({ serviceType:'two_wheeler', pickup:{address:'Addr A, BLR',lat:12.9716,lng:77.5946}, dropoff:{address:'Addr B, BLR',lat:12.9756,lng:77.6036}, weightKg:1 });
  expect(est.status).toBe(201);
  expect(est.body.data.quote.pricing.baseFare).toBe(77);
});
