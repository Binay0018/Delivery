import mongoose from 'mongoose';

/**
 * Immutable route summary stored on quotes and orders.
 *
 * The pricing code returns this shape from the active routing provider (or
 * the local haversine fallback). Keeping it as a sub-schema makes old orders
 * self-describing even if provider settings change later.
 */
export const routeSummarySchema = new mongoose.Schema(
  {
    distanceMeters: {
      type: Number,
      required: true,
      min: 0,
    },
    durationSeconds: {
      type: Number,
      required: true,
      min: 0,
    },
    provider: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    mode: {
      type: String,
      enum: ['mock', 'local', 'live'],
      default: 'local',
    },
    fallbackUsed: {
      type: Boolean,
      default: false,
    },
  },
  { _id: false },
);

/**
 * Server-computed fare snapshot. Rates are frozen alongside the amounts so a
 * later catalog change never rewrites the fare of an existing order.
 */
export const pricingSchema = new mongoose.Schema(
  {
    serviceType: {
      type: String,
      required: true,
      trim: true,
    },
    serviceName: {
      type: String,
      required: true,
      trim: true,
    },
    currency: {
      type: String,
      required: true,
      default: 'INR',
    },
    catalogVersion: {
      type: String,
      required: true,
      trim: true,
    },
    baseFare: { type: Number, required: true, min: 0 },
    includedKm: { type: Number, required: true, min: 0 },
    perKm: { type: Number, required: true, min: 0 },
    perMinute: { type: Number, required: true, min: 0 },
    minimumFare: { type: Number, required: true, min: 0 },
    billableDistanceKm: { type: Number, required: true, min: 0 },
    distanceCharge: { type: Number, required: true, min: 0 },
    timeCharge: { type: Number, required: true, min: 0 },
    minimumFareApplied: { type: Boolean, required: true },
    minimumFareAdjustment: { type: Number, required: true, min: 0 },
    fareSubtotal: { type: Number, required: true, min: 0 },
    platformFee: { type: Number, required: true, min: 0 },
    gstRate: { type: Number, required: true, min: 0, max: 1 },
    gstAmount: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);
