import { z } from 'zod';
import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';
import { Order } from '../models/order.model.js';
import { Payment } from '../models/payment.model.js';
import { User } from '../models/user.model.js';
import { DriverProfile } from '../models/driverProfile.model.js';
import { DriverOffer } from '../models/driverOffer.model.js';
import { Issue } from '../models/issue.model.js';
import { LedgerEntry } from '../models/ledgerEntry.model.js';
import { Rating } from '../models/rating.model.js';
import { MessageOutbox } from '../models/messageOutbox.model.js';
import { AdminAuditLog } from '../models/adminAuditLog.model.js';
import { VehicleTypeConfig } from '../models/vehicleTypeConfig.model.js';
import { DRIVER_APPROVAL_STATUS } from '../constants/driver.js';
import { ROLES } from '../constants/roles.js';
import { listServiceDefinitions, applyVehicleTypeOverride, findServiceDefinition, markVehicleTypeOverridesLoaded } from '../constants/pricingCatalog.js';
import { invalidateFareCache } from '../services/pricing.service.js';
import { deleteKey } from '../services/cache.service.js';
import { serializeDriverProfile } from '../services/driver.service.js';

function parsePagination(query) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  return { page, limit, skip: (page - 1) * limit };
}
function meta(total, page, limit) {
  return { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
function escapeRegex(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function dateRange(from, to) {
  const r = {};
  if (from) r.$gte = new Date(from);
  if (to) r.$lte = new Date(to);
  return Object.keys(r).length ? r : null;
}
function ensureAdmin(req) {
  if (req.user?.role !== ROLES.ADMIN) throw ApiError.forbidden('FORBIDDEN', 'Admin only');
}

export async function adminListOrders(req, res) {
  ensureAdmin(req);
  const query = req.validated?.query || req.query || {};
  const { page, limit, skip } = parsePagination(query);
  const { status, from, to, vehicleType, driverId, customerId, search } = query;
  const filter = {};
  if (status) filter.status = status;
  if (vehicleType) filter.serviceType = vehicleType;
  if (driverId) filter.driver = driverId;
  if (customerId) filter.customer = customerId;
  const dr = dateRange(from, to); if (dr) filter.createdAt = dr;
  if (search) {
    const q = escapeRegex(String(search).slice(0, 80));
    filter.$or = [
      { orderNumber: { $regex: q, $options: 'i' } },
      { 'recipient.phone': { $regex: q, $options: 'i' } },
    ];
  }
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate('customer', 'name email role').populate('driver', 'name email role').lean(),
    Order.countDocuments(filter),
  ]);
  res.status(200).json({ success: true, data: { orders }, meta: meta(total, page, limit) });
}

export async function adminGetOrder(req, res) {
  ensureAdmin(req);
  const order = await Order.findById(req.params.orderId)
    .populate('customer', 'name email role').populate('driver', 'name email role').lean();
  if (!order) throw ApiError.notFound('ORDER_NOT_FOUND', 'Order not found');
  const [payments, offers, issues, ledger, rating] = await Promise.all([
    Payment.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
    DriverOffer.find({ order: order._id }).sort({ attempt: 1, createdAt: 1 }).populate('driver', 'name email').lean(),
    Issue.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
    LedgerEntry.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
    Rating.findOne({ order: order._id }).lean(),
  ]);
  const offersByAttempt = offers.reduce((acc, o) => {
    const k = String(o.attempt || 1); (acc[k] ||= []).push(o); return acc;
  }, {});
  res.status(200).json({ success: true, data: { order, payments, offers, offersByAttempt, issues, ledger, rating } });
}

export async function adminListDrivers(req, res) {
  ensureAdmin(req);
  const query = req.validated?.query || req.query || {};
  const { page, limit, skip } = parsePagination(query);
  const { approvalStatus, online, vehicleType, search } = query;
  const filter = {};
  if (approvalStatus) filter.approvalStatus = approvalStatus;
  if (online === 'true' || online === 'false') filter.isOnline = online === 'true';
  if (vehicleType) filter.vehicleType = vehicleType;
  if (search) {
    const q = escapeRegex(String(search).slice(0, 80));
    const rx = { $regex: q, $options: 'i' };
    const users = await User.find({ role: 'driver', $or: [{ name: rx }, { email: rx }, { phone: rx }] }).select('_id');
    const or = [{ user: { $in: users.map(u => u._id) } }, { vehicleNumber: rx }, { licenseNumber: rx }];
    filter.$or = or;
  }
  const [profiles, total] = await Promise.all([
    DriverProfile.find(filter).sort({ updatedAt: -1, createdAt: -1 }).skip(skip).limit(limit).populate({ path:'user', select:'name email role' }),
    DriverProfile.countDocuments(filter),
  ]);
  res.status(200).json({ success: true, data: { drivers: profiles.map(serializeDriverProfile) }, meta: meta(total, page, limit) });
}

export async function adminGetDriver(req, res) {
  ensureAdmin(req);
  const driver = await DriverProfile.findOne({ user: req.params.driverId }).populate('user', 'name email role').lean();
  if (!driver) throw ApiError.notFound('DRIVER_NOT_FOUND', 'Driver profile not found');
  const { getWalletBalancePaise } = await import('../services/wallet.service.js');
  const walletBalancePaise = await getWalletBalancePaise(req.params.driverId);
  res.status(200).json({ success: true, data: { driver, rating: { average: driver.ratingAverage || 0, count: driver.ratingCount || 0 }, walletBalancePaise } });
}

export async function adminApproveDriver(req, res) {
  ensureAdmin(req);
  const body = req.body || {};
  const allowed = new Set(['status','reason']);
  for (const k of Object.keys(body)) { if (!allowed.has(k)) throw ApiError.badRequest('UNKNOWN_FIELD', `Unknown field: ${k}`); }
  const { status, reason } = body;
  if (!['approved', 'rejected'].includes(status)) throw ApiError.badRequest('INVALID_STATUS', 'status must be approved or rejected');
  if (status === 'rejected' && (!reason || String(reason).trim().length < 3)) throw ApiError.badRequest('REASON_REQUIRED', 'reason is required when rejecting');
  const before = await DriverProfile.findOne({ user: req.params.driverId }).populate({ path:'user', select:'name email role' });
  if (!before) throw ApiError.notFound('DRIVER_NOT_FOUND', 'Driver profile not found');
  const prev = before.toObject();
  // preserve completeness check for approval
  if (status === 'approved') {
    const serialized = serializeDriverProfile(before);
    if (!serialized.profileComplete || serialized.missingDocuments.length > 0) {
      throw ApiError.conflict('DRIVER_PROFILE_INCOMPLETE', 'Driver profile is missing required fields or documents', { missingFields: serialized.missingFields, missingDocuments: serialized.missingDocuments });
    }
  }
  before.approvalStatus = status === 'approved' ? DRIVER_APPROVAL_STATUS.APPROVED : DRIVER_APPROVAL_STATUS.REJECTED;
  before.rejectionReason = status === 'rejected' ? String(reason).trim() : null;
  before.reviewedAt = new Date();
  before.reviewedBy = req.user._id;
  before.reviewNote = reason ? String(reason).trim() : null;
  await before.save();
  await AdminAuditLog.create({ admin: req.user._id, action: 'driver.approval', entityType: 'driverProfile', entityId: String(before._id), before: { approvalStatus: prev.approvalStatus, rejectionReason: prev.rejectionReason }, after: { approvalStatus: before.approvalStatus, rejectionReason: before.rejectionReason }, reason: reason || null });
  try {
    const { Notification } = await import('../models/notification.model.js');
    await Notification.create({ user: before.user._id || before.user, type: status === 'approved' ? 'driver_approved' : 'driver_rejected', title: status === 'approved' ? 'Driver approved' : 'Driver rejected', message: status === 'approved' ? 'Your driver profile was approved.' : `Your driver profile was rejected: ${String(reason).slice(0,120)}`, data: {} });
  } catch (e) { console.error('[admin] driver notification failed', e); }
  const populated = await DriverProfile.findById(before._id).populate({ path:'user', select:'name email role' });
  res.status(200).json({ success: true, data: { driver: serializeDriverProfile(populated) } });
}

export async function adminListPayments(req, res) {
  ensureAdmin(req);
  const query = req.validated?.query || req.query || {};
  const { page, limit, skip } = parsePagination(query);
  const { status, from, to } = query;
  const filter = {};
  if (status) filter.status = status;
  const dr = dateRange(from, to); if (dr) filter.createdAt = dr;
  const [payments, total] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('customer', 'name email').populate('order', 'orderNumber status').lean(),
    Payment.countDocuments(filter),
  ]);
  res.status(200).json({ success: true, data: { payments }, meta: meta(total, page, limit) });
}

export async function adminListPayouts(req, res) {
  ensureAdmin(req);
  const query = req.validated?.query || req.query || {};
  const { page, limit, skip } = parsePagination(query);
  const { status } = query;
  const filter = { type: 'payout' };
  if (status) filter['meta.status'] = status;
  const [payouts, total] = await Promise.all([
    LedgerEntry.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('driver', 'name email').lean(),
    LedgerEntry.countDocuments(filter),
  ]);
  res.status(200).json({ success: true, data: { payouts }, meta: meta(total, page, limit) });
}

export async function adminListVehicleTypes(req, res) {
  ensureAdmin(req);
  const defs = listServiceDefinitions();
  const db = await VehicleTypeConfig.find().lean();
  const byKey = new Map(db.map((d) => [d.key, d]));
  const items = defs.map((d) => ({ ...(byKey.get(d.id) || {}), ...d, key: d.id }));
  res.status(200).json({ success: true, data: { vehicleTypes: items } });
}

export async function adminUpdateVehicleType(req, res) {
  ensureAdmin(req);
  const key = req.params.key;
  const base = findServiceDefinition(key);
  if (!base) throw ApiError.notFound('VEHICLE_TYPE_NOT_FOUND', 'Vehicle type not found');
  const body = req.body || {};
  const allowed = new Set(['name','description','baseFare','includedKm','perKm','perMinute','minimumFare','platformFee','gstRate','capacityKg','active']);
  for (const k of Object.keys(body)) { if (!allowed.has(k)) throw ApiError.badRequest('UNKNOWN_FIELD', `Unknown field: ${k}`); }
  const numericFields = ['baseFare','includedKm','perKm','perMinute','minimumFare','platformFee','gstRate','capacityKg'];
  for (const f of numericFields) {
    if (body[f] !== undefined) {
      const n = Number(body[f]);
      if (!Number.isFinite(n) || n < 0) throw ApiError.badRequest('INVALID_VALUE', `${f} must be a non-negative number`);
      if (f === 'capacityKg' && n <= 0) throw ApiError.badRequest('INVALID_VALUE', 'capacityKg must be > 0');
    }
  }
  const before = { ...base };
  const patch = {};
  for (const f of ['name','description', ...numericFields, 'active']) {
    if (body[f] !== undefined) patch[f] = body[f];
  }
  const updated = { ...base, ...patch, id: key };
  await VehicleTypeConfig.findOneAndUpdate({ key }, { $set: { key, ...updated } }, { upsert: true, returnDocument: 'after' });
  applyVehicleTypeOverride(key, updated);
  markVehicleTypeOverridesLoaded();
  await invalidateFareCache();
  await AdminAuditLog.create({ admin: req.user._id, action: 'vehicle_type.update', entityType: 'vehicleType', entityId: key, before, after: updated, reason: null });
  res.status(200).json({ success: true, data: { vehicleType: updated } });
}

export async function adminListAuditLogs(req, res) {
  ensureAdmin(req);
  const query = req.validated?.query || req.query || {};
  const { page, limit, skip } = parsePagination(query);
  const filter = {};
  if (query.entityType) filter.entityType = query.entityType;
  if (query.entityId) filter.entityId = query.entityId;
  if (query.action) filter.action = query.action;
  const [logs, total] = await Promise.all([
    AdminAuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('admin', 'name email').lean(),
    AdminAuditLog.countDocuments(filter),
  ]);
  res.status(200).json({ success: true, data: { logs }, meta: meta(total, page, limit) });
}

export async function adminAnalyticsSummary(req, res) {
  ensureAdmin(req);
  const q = req.validated?.query || req.query || {};
  const now = new Date();
  const to = q?.to ? new Date(q.to) : now;
  const from = q?.from ? new Date(q.from) : new Date(to.getTime() - 14 * 24 * 60 * 60 * 1000);
  const rangeMs = to.getTime() - from.getTime();
  if (rangeMs < 0) throw ApiError.badRequest('INVALID_RANGE', 'from must be before to');
  if (rangeMs > 90 * 24 * 60 * 60 * 1000) throw ApiError.badRequest('RANGE_TOO_LARGE', 'Range cannot exceed 90 days');

  const [ordersPerDay, revenuePerDay, deliveryAgg, offerAgg, cancelAgg, activeDriversNow, todayAgg, openIssues] = await Promise.all([
    Order.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate([
      { $match: { status: { $in: ['paid', 'partially_refunded', 'refunded'] }, createdAt: { $gte: from, $lte: to } } },
      { $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          grossPaise: { $sum: '$amountPaise' },
          refundedPaise: { $sum: { $ifNull: ['$refundedPaise', 0] } },
        } },
      { $project: { _id: 1, grossPaise: 1, refundedPaise: 1, amountPaise: { $subtract: ['$grossPaise', '$refundedPaise'] } } },
      { $sort: { _id: 1 } },
    ]),
    Order.aggregate([
      { $match: { status: 'delivered', assignedAt: { $ne: null }, deliveredAt: { $ne: null }, createdAt: { $gte: from, $lte: to } } },
      { $project: { minutes: { $divide: [{ $subtract: ['$deliveredAt', '$assignedAt'] }, 60000] } } },
      { $group: { _id: null, avgMinutes: { $avg: '$minutes' }, count: { $sum: 1 } } },
    ]),
    DriverOffer.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: null, total: { $sum: 1 }, accepted: { $sum: { $cond: [{ $eq: ['$status', 'accepted'] }, 1, 0] } } } },
    ]),
    Order.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: null, total: { $sum: 1 }, cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } } } },
    ]),
    DriverProfile.countDocuments({ isOnline: true, approvalStatus: 'approved' }),
    (async () => {
      const start = new Date(); start.setHours(0,0,0,0);
      const [ordersToday, revToday] = await Promise.all([
        Order.countDocuments({ createdAt: { $gte: start } }),
        Payment.aggregate([
          { $match: { status: { $in: ['paid','partially_refunded','refunded'] }, createdAt: { $gte: start } } },
          { $group: { _id:null, grossPaise: { $sum: '$amountPaise' }, refundedPaise: { $sum: { $ifNull: ['$refundedPaise', 0] } } } },
          { $project: { amountPaise: { $subtract: ['$grossPaise', '$refundedPaise'] } } },
        ]),
      ]);
      return { ordersToday, revenueTodayPaise: revToday[0]?.amountPaise || 0 };
    })(),
    Issue.countDocuments({ status: 'open' }),
  ]);

  const offerTotal = offerAgg[0]?.total || 0;
  const offerAccepted = offerAgg[0]?.accepted || 0;
  const cancelTotal = cancelAgg[0]?.total || 0;
  const cancelled = cancelAgg[0]?.cancelled || 0;
  res.status(200).json({
    success: true,
    data: {
      from, to,
      ordersPerDay: ordersPerDay.map((r) => ({ date: r._id, count: r.count })),
      revenuePerDay: revenuePerDay.map((r) => ({ date: r._id, amountPaise: r.amountPaise, amountRupees: r.amountPaise / 100 })),
      averageDeliveryMinutes: deliveryAgg[0]?.avgMinutes ? Number(deliveryAgg[0].avgMinutes.toFixed(2)) : null,
      acceptanceRate: offerTotal ? Number(((offerAccepted / offerTotal) * 100).toFixed(2)) : null,
      cancellationRate: cancelTotal ? Number(((cancelled / cancelTotal) * 100).toFixed(2)) : null,
      activeDriversNow,
      ordersToday: todayAgg.ordersToday,
      revenueTodayPaise: todayAgg.revenueTodayPaise,
      revenueToday: todayAgg.revenueTodayPaise / 100,
      openIssues,
    },
  });
}

export async function adminLive(req, res) {
  ensureAdmin(req);
  const [drivers, orders] = await Promise.all([
    DriverProfile.find({ isOnline: true, approvalStatus: 'approved' }).limit(200).populate('user', 'name email').lean(),
    Order.find({ status: { $in: ['pending','assigned','picked_up','in_transit'] } }).limit(200).populate('customer','name').populate('driver','name').lean(),
  ]);
  res.status(200).json({ success: true, data: { drivers, orders } });
}

export async function adminOutbox(req, res) {
  ensureAdmin(req);
  const query = req.validated?.query || req.query || {};
  const { page, limit, skip } = parsePagination(query);
  const { type } = query;
  const filter = {};
  if (type) filter.channel = type;
  const [messages, total] = await Promise.all([
    MessageOutbox.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    MessageOutbox.countDocuments(filter),
  ]);
  res.status(200).json({ success: true, data: { messages }, meta: meta(total, page, limit) });
}
