import mongoose from 'mongoose';

const ledgerEntrySchema = new mongoose.Schema(
  {
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    type: { type: String, enum: ['earning', 'commission', 'cod_commission_due', 'cancellation_compensation', 'refund_adjustment', 'payout'], required: true },
    amountPaise: { type: Number, required: true }, // signed
    currency: { type: String, default: 'INR' },
    note: { type: String, default: null },
    meta: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true, versionKey: false, toJSON: { transform(_doc, ret) { ret.id = ret._id.toString(); delete ret._id; return ret; } } },
);

ledgerEntrySchema.index({ order: 1, type: 1 }, { unique: true, partialFilterExpression: { order: { $type: 'objectId' }, type: { $in: ['earning', 'commission', 'cod_commission_due', 'cancellation_compensation', 'refund_adjustment'] } } });
ledgerEntrySchema.index({ driver: 1, createdAt: -1 });

export const LedgerEntry = mongoose.model('LedgerEntry', ledgerEntrySchema);