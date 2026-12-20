import { DriverWallet } from '../models/driverWallet.model.js';
import { LedgerEntry } from '../models/ledgerEntry.model.js';
import { ApiError } from '../utils/ApiError.js';
import mongoose from 'mongoose';

export async function applyWalletDelta({ driverId, amountPaise, currency = 'INR' }) {
  await DriverWallet.updateOne(
    { driver: driverId },
    { $inc: { balancePaise: amountPaise }, $setOnInsert: { currency } },
    { upsert: true },
  );
}

export async function getWalletBalancePaise(driverId) {
  const w = await DriverWallet.findOne({ driver: driverId }).lean();
  if (w) return w.balancePaise || 0;
  // fallback from ledger (legacy)
  const agg = await LedgerEntry.aggregate([{ $match: { driver: new mongoose.Types.ObjectId(String(driverId)) } }, { $group: { _id: null, total: { $sum: '$amountPaise' } } }]);
  return agg[0]?.total || 0;
}

export async function requestPayoutAtomic({ driverId, amountPaise, currency = 'INR', payoutRef }) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw ApiError.badRequest('INVALID_AMOUNT', 'amountPaise must be a positive integer');
  // Idempotent by payoutRef: if already exists, return it
  if (payoutRef) {
    const existing = await LedgerEntry.findOne({ driver: driverId, type: 'payout', 'meta.payoutRef': payoutRef });
    if (existing) {
      const balancePaise = await getWalletBalancePaise(driverId);
      return { payout: existing, balancePaise, replayed: true };
    }
  }

  // Ensure wallet exists (bootstrap from ledger for legacy data)
  const existingWallet = await DriverWallet.findOne({ driver: driverId });
  if (!existingWallet) {
    const balancePaise = await getWalletBalancePaise(driverId);
    await DriverWallet.updateOne({ driver: driverId }, { $setOnInsert: { balancePaise, currency } }, { upsert: true });
  } else {
    await DriverWallet.updateOne({ driver: driverId }, { $setOnInsert: { currency } }, { upsert: true });
  }

  // Atomic guarded decrement (prevents concurrent overdraw across different keys)
  const wallet = await DriverWallet.findOneAndUpdate(
    { driver: driverId, balancePaise: { $gte: amountPaise } },
    { $inc: { balancePaise: -amountPaise } },
    { returnDocument: 'after' },
  );
  if (!wallet) throw ApiError.badRequest('INSUFFICIENT_BALANCE', 'Payout cannot exceed wallet balance');

  try {
    const entry = await LedgerEntry.create({
      driver: driverId,
      order: null,
      type: 'payout',
      amountPaise: -Math.abs(amountPaise),
      currency,
      note: 'Payout request',
      meta: { status: 'requested', payoutRef: payoutRef || null },
    });
    return { payout: entry, balancePaise: wallet.balancePaise, replayed: false };
  } catch (err) {
    // compensate wallet if ledger insert failed
    await DriverWallet.updateOne({ driver: driverId }, { $inc: { balancePaise: amountPaise } }).catch(() => {});
    if (err?.code === 11000 && payoutRef) {
      const existing = await LedgerEntry.findOne({ driver: driverId, type: 'payout', 'meta.payoutRef': payoutRef });
      if (existing) {
        const balancePaise = await getWalletBalancePaise(driverId);
        return { payout: existing, balancePaise, replayed: true };
      }
    }
    throw err;
  }
}