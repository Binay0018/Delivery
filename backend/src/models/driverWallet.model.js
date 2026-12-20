import mongoose from 'mongoose';

const driverWalletSchema = new mongoose.Schema(
  {
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    balancePaise: { type: Number, required: true, default: 0 },
    currency: { type: String, default: 'INR' },
  },
  { timestamps: true, versionKey: false },
);

export const DriverWallet = mongoose.model('DriverWallet', driverWalletSchema);