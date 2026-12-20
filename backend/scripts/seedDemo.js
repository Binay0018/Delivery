import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/user.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { Order } from '../src/models/order.model.js';
import { Payment } from '../src/models/payment.model.js';
import { Rating } from '../src/models/rating.model.js';
import { Issue } from '../src/models/issue.model.js';
import { LedgerEntry } from '../src/models/ledgerEntry.model.js';
import { DriverOffer } from '../src/models/driverOffer.model.js';

const hash = await bcrypt.hash('Password123', 10);
await connectDb(env.MONGO_URI);

async function upsertUser(email, data) {
  return User.findOneAndUpdate({ email }, { $setOnInsert: { ...data, email, passwordHash: hash } }, { upsert: true, returnDocument: 'after' });
}

const admin = await upsertUser('admin@bhejodost.com', { name: 'Admin', role: 'admin' });
const customer = await upsertUser('customer@bhejodost.com', { name: 'Demo Customer', role: 'customer' });
// Keep drivers within 2km of demo pickup (MG Road) with fresh presence for dispatch checks.
const driverDefs = [
  { email:'driver1@bhejodost.com', name:'Ravi Driver', vehicleType:'two_wheeler', lat:12.9716, lng:77.5946 },
  { email:'driver2@bhejodost.com', name:'Sita Driver', vehicleType:'three_wheeler', lat:12.975, lng:77.592 },
  { email:'driver3@bhejodost.com', name:'Aman Driver', vehicleType:'mini_truck', lat:12.969, lng:77.598 },
  { email:'driver4@bhejodost.com', name:'Neha Driver', vehicleType:'two_wheeler', lat:12.974, lng:77.599 },
  { email:'driver5@bhejodost.com', name:'Kiran Driver', vehicleType:'truck', lat:12.968, lng:77.591 },
];
const drivers = [];
for (const d of driverDefs) {
  const u = await upsertUser(d.email, { name: d.name, role: 'driver' });
  drivers.push(u);
  await DriverProfile.findOneAndUpdate(
    { user: u._id },
    {
      $set: {
        user: u._id,
        approvalStatus: 'approved',
        vehicleType: d.vehicleType,
        vehicleNumber: `KA01${u._id.toString().slice(-4).toUpperCase()}`,
        isOnline: true,
        activeOrder: null,
        location: { type: 'Point', coordinates: [d.lng, d.lat] },
        locationUpdatedAt: new Date(),
        ratingAverage: 4.5,
        ratingCount: 1,
        ratingSum: 5,
      },
    },
    { upsert: true },
  );
  await DriverLocation.findOneAndUpdate(
    { driver: u._id },
    { $set: { driver: u._id, location: { type: 'Point', coordinates: [d.lng, d.lat] }, updatedAt: new Date() } },
    { upsert: true },
  );
}

// seed a few past delivered orders for charts
const existing = await Order.countDocuments({ customer: customer._id, orderNumber: { $regex: '^LT-SEED' } });
if (existing === 0) {
  const now = Date.now();
  for (let i=0;i<10;i++) {
    const d = drivers[i % drivers.length];
    const createdAt = new Date(now - (i + 1) * 24 * 60 * 60 * 1000 + (i * 37) * 60 * 1000); // spread across last 14 days
    const assignedAt = new Date(createdAt.getTime() + 5 * 60000);
    const pickedUpAt = new Date(createdAt.getTime() + 20 * 60000);
    const deliveredAt = new Date(createdAt.getTime() + (35 + (i % 5) * 7) * 60000);
    const amount = 120 + i * 15;
    const order = await new Order({
      orderNumber: `LT-SEED-${String(i+1).padStart(2,'0')}`,
      customer: customer._id,
      driver: d._id,
      status: 'delivered',
      pickup: { address:'MG Road, Bengaluru', lat:12.9716, lng:77.5946 },
      dropoff: { address:'Church Street, Bengaluru', lat:12.9756, lng:77.6036 },
      recipient: { name:'Demo Recipient', phone:'+919999999999' },
      serviceType: d.vehicleType === 'truck' ? 'truck' : d.vehicleType,
      pricing: { currency:'INR', total: amount, totalPaise: amount*100, distanceKm:2.5, baseFare:30, platformFee:5, gstAmount:2.5 },
      payment: { method:'online', status:'paid', amountPaise:amount*100, currency:'INR', paidAt: createdAt },
      statusHistory: [
        { status:'pending', changedBy: customer._id, changedAt: createdAt, note:'Seed' },
        { status:'assigned', changedBy: admin._id, changedAt: assignedAt, note:'Seed assigned' },
        { status:'picked_up', changedBy: d._id, changedAt: pickedUpAt, note:'Seed picked up' },
        { status:'delivered', changedBy: d._id, changedAt: deliveredAt, note:'Seed delivered' },
      ],
      assignedAt, pickedUpAt, deliveredAt, createdAt, updatedAt: deliveredAt,
      route: { distanceKm: 2.5, durationMinutes: 12, provider: 'seed' },
      parcel: { weightKg: 1 },
    }).save({ validateBeforeSave:false });
    await Payment.create({ order: order._id, customer: customer._id, method:'online', provider:'mock', providerOrderId:`seed_${order._id}`, amountPaise:amount*100, currency:'INR', status:'paid', createdAt, updatedAt: deliveredAt });
    await LedgerEntry.create({ driver: d._id, order: order._id, type:'earning', amountPaise: Math.round(amount*80), currency:'INR', note:'Seed earning' });
    await Rating.create({ order: order._id, customer: customer._id, driver: d._id, stars: 5, comment: 'Seed rating' }).catch(()=>{});

    // DriverOffer mix for acceptance rate (accepted + rejected/expired)
    await DriverOffer.create({ order: order._id, driver: d._id, status:'accepted', attempt:1, expiresAt: new Date(assignedAt.getTime()+5*60000), respondedAt: assignedAt, createdAt, updatedAt: assignedAt }).catch(()=>{});
    if (i % 2 === 0) {
      const other = drivers[(i + 1) % drivers.length];
      await DriverOffer.create({ order: order._id, driver: other._id, status: i % 4 === 0 ? 'expired' : 'declined', attempt:1, expiresAt: new Date(createdAt.getTime()+2*60000), respondedAt: new Date(createdAt.getTime()+2*60000), createdAt, updatedAt: createdAt }).catch(()=>{});
    }
  }
  // one cancelled order for cancellation rate
  const cancelAt = new Date(now - 2 * 24 * 60 * 60 * 1000);
  await new Order({
    orderNumber: 'LT-SEED-CANCEL-01', customer: customer._id, status:'cancelled',
    pickup:{address:'MG Road, Bengaluru',lat:12.9716,lng:77.5946}, dropoff:{address:'Indiranagar, Bengaluru',lat:12.9784,lng:77.6408},
    recipient:{name:'Demo Recipient',phone:'+919999999999'}, serviceType:'two_wheeler',
    pricing:{currency:'INR',total:90,totalPaise:9000,distanceKm:3,baseFare:30,platformFee:5,gstAmount:2.5},
    payment:{method:'cod',status:'pending',amountPaise:9000,currency:'INR'},
    statusHistory:[{status:'pending',changedBy:customer._id,changedAt:cancelAt,note:'Seed'},{status:'cancelled',changedBy:customer._id,changedAt:cancelAt,note:'Seed cancel'}],
    createdAt: cancelAt, updatedAt: cancelAt,
    route:{distanceKm:3,durationMinutes:10,provider:'seed'}, parcel:{weightKg:1},
  }).save({ validateBeforeSave:false });
  await Issue.create({ order: (await Order.findOne({ orderNumber:'LT-SEED-01' }))._id, reporter: customer._id, reporterRole:'customer', type:'sos', message:'Seed open issue', status:'open' }).catch(()=>{});
}

// pending drivers for approval demo (3 complete docs, 1 missing insurance)
const { mkdirSync, writeFileSync: wf } = await import('node:fs');
const pathMod = await import('node:path');
const uploadsRoot = pathMod.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads');
mkdirSync(pathMod.join(uploadsRoot, 'seed'), { recursive: true });
const pendingDefs = [
  { email:'pending1@bhejodost.com', name:'Pending Driver One', phone:'+919100000001', vehicleType:'two_wheeler', vehicleNumber:'KA11PD0001', licenseNumber:'DL-PEND-0001', docs:['driving_license','vehicle_rc','insurance'] },
  { email:'pending2@bhejodost.com', name:'Pending Driver Two', phone:'+919100000002', vehicleType:'three_wheeler', vehicleNumber:'KA11PD0002', licenseNumber:'DL-PEND-0002', docs:['driving_license','vehicle_rc','insurance'] },
  { email:'pending3@bhejodost.com', name:'Pending Driver Three', phone:'+919100000003', vehicleType:'mini_truck', vehicleNumber:'KA11PD0003', licenseNumber:'DL-PEND-0003', docs:['driving_license','vehicle_rc','insurance'] },
  { email:'pending4@bhejodost.com', name:'Pending Driver MissingDoc', phone:'+919100000004', vehicleType:'two_wheeler', vehicleNumber:'KA11PD0004', licenseNumber:'DL-PEND-0004', docs:['driving_license','vehicle_rc'] }, // missing insurance
];
for (const p of pendingDefs) {
  const u = await upsertUser(p.email, { name: p.name, role:'driver', phone: p.phone });
  const docs = p.docs.map((kind) => {
    const key = `seed/${p.email.replace(/[^a-z0-9]/gi,'_')}_${kind}.txt`;
    const full = pathMod.join(uploadsRoot, key);
    const content = `Demo document for ${p.name} - ${kind}\n`;
    wf(full, content);
    return { kind, storageKey: key, originalName: `${kind}.txt`, mimeType: 'text/plain', sizeBytes: Buffer.byteLength(content), storageProvider: 'local', uploadedAt: new Date() };
  });
  await DriverProfile.findOneAndUpdate(
    { user: u._id },
    { $set: { user: u._id, approvalStatus:'pending', vehicleType:p.vehicleType, vehicleNumber:p.vehicleNumber, licenseNumber:p.licenseNumber, documents: docs, isOnline:false } },
    { upsert: true, returnDocument: 'after' }
  );
}

// print dashboard numbers
try {
  const { default: mongooseConn } = await import('mongoose');
  const PaymentModel = (await import('../src/models/payment.model.js')).Payment;
  const OrderModel = (await import('../src/models/order.model.js')).Order;
  const OfferModel = (await import('../src/models/driverOffer.model.js')).DriverOffer;
  const totalOrders = await OrderModel.countDocuments();
  const delivered = await OrderModel.countDocuments({ status: 'delivered' });
  const cancelled = await OrderModel.countDocuments({ status: 'cancelled' });
  const revenue = await PaymentModel.aggregate([{ $match: { status: { $in:['paid','partially_refunded','refunded'] } } }, { $group: { _id:null, gross:{$sum:'$amountPaise'}, refunded:{$sum:{$ifNull:['$refundedPaise',0]}} } }]);
  const net = ((revenue[0]?.gross||0) - (revenue[0]?.refunded||0)) / 100;
  const offers = await OfferModel.aggregate([{ $group: { _id:null, total:{$sum:1}, accepted:{$sum:{$cond:[{$eq:['$status','accepted']},1,0]}} } }]);
  const acceptanceRate = offers[0]?.total ? ((offers[0].accepted/offers[0].total)*100).toFixed(2) : null;
  const avg = await OrderModel.aggregate([{ $match: { status:'delivered', assignedAt:{$ne:null}, deliveredAt:{$ne:null} } }, { $project: { mins: { $divide:[{$subtract:['$deliveredAt','$assignedAt']},60000] } } }, { $group: { _id:null, avg:{$avg:'$mins'} } }]);
  const pendingDrivers = await DriverProfile.countDocuments({ approvalStatus: 'pending' });
  console.log('Dashboard numbers:', JSON.stringify({ totalOrders, delivered, cancelled, netRevenueRs: net, acceptanceRatePct: acceptanceRate, avgDeliveryMinutes: avg[0]?.avg ? Number(avg[0].avg.toFixed(2)) : null, pendingDrivers }));
} catch (e) { console.log('Dashboard numbers: (skipped)', e.message); }

console.log('Seed complete. Demo logins:');
console.log(' admin: admin@bhejodost.com / Password123');
console.log(' customer: customer@bhejodost.com / Password123');
console.log(' drivers: driver1@bhejodost.com .. driver5@bhejodost.com / Password123');
await disconnectDb();