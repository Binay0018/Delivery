import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    method: { type: String, enum: ['cod', 'online'], required: true },
    provider: { type: String, required: true },
    providerOrderId: { type: String, default: null },
    providerPaymentId: { type: String, default: null },
    amountPaise: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: ['created', 'pending', 'paid', 'failed', 'refunded', 'partially_refunded'], default: 'created' },
    refundedPaise: { type: Number, default: 0, min: 0 },
    attempt: { type: Number, default: 1, min: 1 },
    failureReason: { type: String, default: null },
    reason: { type: String, default: null },
  },
  { timestamps: true, versionKey: false, toJSON: { transform(_doc, ret) { ret.id = ret._id.toString(); delete ret._id; return ret; } } },
);

paymentSchema.index({ order: 1, createdAt: -1 });
paymentSchema.index(
  { order: 1 },
  { name: 'uniq_active_online_payment_per_order', unique: true, partialFilterExpression: { method: 'online', status: { $in: ['created', 'pending', 'paid'] } } },
);

export const Payment = mongoose.model('Payment', paymentSchema);