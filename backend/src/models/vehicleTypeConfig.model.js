import mongoose from 'mongoose';

const vehicleTypeConfigSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    capacityKg: { type: Number, required: true, min: 1 },
    baseFare: { type: Number, required: true, min: 0 },
    includedKm: { type: Number, required: true, min: 0 },
    perKm: { type: Number, required: true, min: 0 },
    perMinute: { type: Number, required: true, min: 0 },
    minimumFare: { type: Number, required: true, min: 0 },
    platformFee: { type: Number, required: true, min: 0 },
    gstRate: { type: Number, required: true, min: 0, max: 1 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);

export const VehicleTypeConfig = mongoose.model('VehicleTypeConfig', vehicleTypeConfigSchema);