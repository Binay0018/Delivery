import mongoose from 'mongoose';

const earningSchema = new mongoose.Schema(
  {
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: ['pending', 'credited'], default: 'credited' },
    earnedAt: { type: Date, default: Date.now, required: true },
  },
  { timestamps: true, versionKey: false, toJSON: { transform(_doc, ret) { ret.id = ret._id.toString(); delete ret._id; return ret; } } },
);

earningSchema.index({ driver: 1, earnedAt: -1 });

export const Earning = mongoose.model('Earning', earningSchema);
