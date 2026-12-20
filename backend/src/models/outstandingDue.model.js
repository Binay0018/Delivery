import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    amountPaise: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    reason: { type: String, default: 'Cancellation fee' },
    status: { type: String, enum: ['pending', 'settled'], default: 'pending' },
    settledAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const OutstandingDue = mongoose.model('OutstandingDue', schema);