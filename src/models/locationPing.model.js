import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { geoPointSchema } from './geoPoint.schema.js';

const SECONDS_PER_DAY = 24 * 60 * 60;

/**
 * Append-only GPS ping history for an order.
 *
 * - GeoJSON location + 2dsphere index enables proximity/geospatial queries later.
 * - TTL index removes old pings after LOCATION_RETENTION_DAYS.
 * - `recordedAt` is always set by the server, never trusted from clients.
 */
const locationPingSchema = new mongoose.Schema(
  {
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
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
      min: [0, 'Accuracy must be between 0 and 5000 meters'],
      max: [5000, 'Accuracy must be between 0 and 5000 meters'],
      default: null,
    },
    heading: {
      type: Number,
      min: [0, 'Heading must be between 0 and 360 degrees'],
      max: [360, 'Heading must be between 0 and 360 degrees'],
      default: null,
    },
    speedKph: {
      type: Number,
      min: [0, 'Speed must be between 0 and 300 kph'],
      max: [300, 'Speed must be between 0 and 300 kph'],
      default: null,
    },
    recordedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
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

// Latest ping + history for one order.
locationPingSchema.index({ order: 1, recordedAt: -1, _id: -1 });

// Driver history (useful for auditing a driver's trail).
locationPingSchema.index({ driver: 1, recordedAt: -1 });

// Geospatial queries such as "pings near a point".
locationPingSchema.index({ location: '2dsphere' });

// TTL index: MongoDB removes expired pings in the background.
locationPingSchema.index(
  { recordedAt: 1 },
  { expireAfterSeconds: env.LOCATION_RETENTION_DAYS * SECONDS_PER_DAY },
);

export const LocationPing = mongoose.model('LocationPing', locationPingSchema);
