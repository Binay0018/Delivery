import mongoose from 'mongoose';

const paymentEventSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true },
    eventId: { type: String, required: true },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    type: { type: String, default: null },
    payload: { type: mongoose.Schema.Types.Mixed, default: null },
    signatureValid: { type: Boolean, default: false },
    processedAt: { type: Date, default: null },
    status: { type: String, enum: ['received', 'processed', 'ignored', 'failed'], default: 'received' },
    error: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

paymentEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });

export const PaymentEvent = mongoose.model('PaymentEvent', paymentEventSchema);