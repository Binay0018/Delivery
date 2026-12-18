import mongoose from 'mongoose';
import { geoPointSchema } from './geoPoint.schema.js';

/**
 * Latest known location per driver (one document per driver, upserted on each
 * ping). Keeps the admin live-map query cheap: one indexed lookup instead of
 * scanning all historical pings.
 */
const driverLocationSchema = new mongoose.Schema(
  {
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
    },
    location: {
      type: geoPointSchema,
      required: true,
    },
    accuracyMeters: {
      type: Number,
      min: 0,
      max: 5000,
      default: null,
    },
    heading: {
      type: Number,
      min: 0,
      max: 360,
      default: null,
    },
    speedKph: {
      type: Number,
      min: 0,
      max: 300,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        return ret;
      },
    },
  },
);

// Admin live map: drivers sorted by most recent update.
driverLocationSchema.index({ updatedAt: -1 });
driverLocationSchema.index({ order: 1 });

export const DriverLocation = mongoose.model('DriverLocation', driverLocationSchema);
