import mongoose from 'mongoose';
import {
  DEFAULT_SERVICE_TYPE,
  SERVICE_TYPE_IDS,
} from '../constants/pricingCatalog.js';
import { pricingSchema, routeSummarySchema } from './pricing.schema.js';

// Quotes only need coordinates to price; the human-readable address is
// optional because the order itself carries the final display addresses.
const quotePlaceSchema = new mongoose.Schema(
  {
    address: {
      type: String,
      trim: true,
      maxlength: [200, 'Address must be at most 200 characters'],
      default: null,
    },
    lat: {
      type: Number,
      required: true,
      min: [-90, 'Latitude must be between -90 and 90'],
      max: [90, 'Latitude must be between -90 and 90'],
    },
    lng: {
      type: Number,
      required: true,
      min: [-180, 'Longitude must be between -180 and 180'],
      max: [180, 'Longitude must be between -180 and 180'],
    },
  },
  { _id: false },
);

const quoteSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    serviceType: {
      type: String,
      enum: {
        values: SERVICE_TYPE_IDS,
        message: 'Service type must be one of: {VALUES}',
      },
      default: DEFAULT_SERVICE_TYPE,
      required: true,
    },
    pickup: {
      type: quotePlaceSchema,
      required: true,
    },
    dropoff: {
      type: quotePlaceSchema,
      required: true,
    },
    parcelWeightKg: {
      type: Number,
      min: [0.01, 'Weight must be greater than 0'],
      max: [1500, 'Weight must be at most 1500 kg'],
      default: null,
    },
    route: {
      type: routeSummarySchema,
      required: true,
    },
    pricing: {
      type: pricingSchema,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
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

// Customer quote history / ownership lookups.
quoteSchema.index({ customer: 1, createdAt: -1 });

// Supports a future cleanup job for expired quotes.
quoteSchema.index({ expiresAt: 1 });

export const Quote = mongoose.model('Quote', quoteSchema);
