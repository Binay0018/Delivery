import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema(
  {
<<<<<<< HEAD
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
=======
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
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
<<<<<<< HEAD
    reason: { type: String, default: null },
=======
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
  },
  { timestamps: true, versionKey: false, toJSON: { transform(_doc, ret) { ret.id = ret._id.toString(); delete ret._id; return ret; } } },
);

<<<<<<< HEAD
paymentSchema.index({ order: 1, createdAt: -1 });
paymentSchema.index(
  { order: 1 },
  { name: 'uniq_active_online_payment_per_order', unique: true, partialFilterExpression: { method: 'online', status: { $in: ['created', 'pending', 'paid'] } } },
=======
paymentSchema.index(
  { order: 1 },
  { unique: true, partialFilterExpression: { method: 'online', status: { $in: ['created', 'pending', 'paid'] } } },
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
);

export const Payment = mongoose.model('Payment', paymentSchema);