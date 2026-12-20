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

const hash = await bcrypt.hash('Password123', 10);
await connectDb(env.MONGO_URI);

async function upsertUser(email, data) {
  return User.findOneAndUpdate({ email }, { $setOnInsert: { ...data, email, passwordHash: hash } }, { upsert: true, returnDocument: 'after' });
}

const admin = await upsertUser('admin@bhejodost.com', { name: 'Admin', role: 'admin' });
const customer = await upsertUser('customer@bhejodost.com', { name: 'Demo Customer', role: 'customer' });
const driverDefs = [
  { email:'driver1@bhejodost.com', name:'Ravi Driver', vehicleType:'two_wheeler', lat:12.9716, lng:77.5946 },
  { email:'driver2@bhejodost.com', name:'Sita Driver', vehicleType:'three_wheeler', lat:12.975, lng:77.59 },
  { email:'driver3@bhejodost.com', name:'Aman Driver', vehicleType:'mini_truck', lat:12.969, lng:77.6 },
  { email:'driver4@bhejodost.com', name:'Neha Driver', vehicleType:'two_wheeler', lat:12.98, lng:77.61 },
  { email:'driver5@bhejodost.com', name:'Kiran Driver', vehicleType:'truck', lat:12.96, lng:77.58 },
];
const drivers = [];
for (const d of driverDefs) {
  const u = await upsertUser(d.email, { name: d.name, role: 'driver' });
  drivers.push(u);
  await DriverProfile.findOneAndUpdate({ user: u._id }, { $set: { user: u._id, approvalStatus:'approved', vehicleType:d.vehicleType, vehicleNumber:`KA01${u._id.toString().slice(-4).toUpperCase()}`, isOnline:true, location:{type:'Point', coordinates:[d.lng,d.lat]}, locationUpdatedAt:new Date(), ratingAverage:4.5, ratingCount:1, ratingSum:5 } }, { upsert: true });
  await DriverLocation.findOneAndUpdate({ driver: u._id }, { $set: { driver: u._id, location:{type:'Point',coordinates:[d.lng,d.lat]}, updatedAt:new Date() } }, { upsert: true });
}

// seed a few past delivered orders for charts
const existing = await Order.countDocuments({ customer: customer._id, orderNumber: { $regex: '^LT-SEED' } });
if (existing === 0) {
  for (let i=0;i<5;i++) {
    const d = drivers[i % drivers.length];
    const createdAt = new Date(Date.now() - i*24*60*60*1000);
    const order = await new Order({
      orderNumber: `LT-SEED-${i+1}`,
      customer: customer._id,
      driver: d._id,
      status: 'delivered',
      pickup: { address:'MG Road', lat:12.9716, lng:77.5946 },
      dropoff: { address:'Church Street', lat:12.9756, lng:77.6036 },
      recipient: { name:'Demo Recipient', phone:'+919999999999' },
      serviceType: d.vehicleType === 'truck' ? 'truck' : d.vehicleType,
      pricing: { currency:'INR', total: 100 + i*10, totalPaise:(100+i*10)*100, distanceKm:2.5 },
      payment: { method:'online', status:'paid', amountPaise:(100+i*10)*100, currency:'INR', paidAt: createdAt },
      statusHistory: [{ status:'pending', changedBy: customer._id, changedAt: createdAt, note:'Seed' }, { status:'delivered', changedBy: d._id, changedAt: createdAt, note:'Seed delivered' }],
      deliveredAt: createdAt,
      createdAt,
      route: { distanceKm: 2.5, durationMinutes: 12, provider: 'seed' },
      parcel: { weightKg: 1 },
      updatedAt: createdAt,
    }).save({ validateBeforeSave:false });
    await Payment.create({ order: order._id, customer: customer._id, method:'online', provider:'mock', providerOrderId:`seed_${order._id}`, amountPaise:(100+i*10)*100, currency:'INR', status:'paid' });
    await LedgerEntry.create({ driver: d._id, order: order._id, type:'earning', amountPaise:(100+i*10)*80, currency:'INR', note:'Seed earning' });
    await Rating.create({ order: order._id, customer: customer._id, driver: d._id, stars: 5, comment: 'Seed rating' }).catch(()=>{});
  }
  await Issue.create({ order: (await Order.findOne({ orderNumber:'LT-SEED-1' }))._id, reporter: customer._id, reporterRole:'customer', type:'sos', message:'Seed open issue', status:'open' }).catch(()=>{});
}

console.log('Seed complete. Demo logins:');
console.log(' admin: admin@bhejodost.com / Password123');
console.log(' customer: customer@bhejodost.com / Password123');
console.log(' drivers: driver1@bhejodost.com .. driver5@bhejodost.com / Password123');
await disconnectDb();