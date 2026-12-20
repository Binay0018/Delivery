import mongoose from 'mongoose';
import { ALL_OFFER_STATUSES, OFFER_STATUS } from '../constants/driver.js';

/**
 * A time-boxed delivery offer sent to one nearby online driver for one order.
 * Unique `(order, driver)` prevents duplicate offers across concurrent sweepers.
 */
const driverOfferSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
    },
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: {
        values: ALL_OFFER_STATUSES,
        message: 'Offer status must be one of: {VALUES}',
      },
      default: OFFER_STATUS.PENDING,
      required: true,
    },
    distanceMeters: {
      type: Number,
      min: 0,
      default: null,
    },
    attempt: {
      type: Number,
      min: 1,
      default: 1,
    },
    wave: {
      type: Number,
      min: 1,
      default: 1,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    respondedAt: {
      type: Date,
      default: null,
    },
    declineReason: {
      type: String,
      trim: true,
      maxlength: 300,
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

// One offer per order/driver/attempt; allows retry attempts to re-offer drivers.
driverOfferSchema.index({ order: 1, driver: 1, attempt: 1 }, { unique: true });

// Driver inbox: pending offers for me, soonest expiry first.
driverOfferSchema.index({ driver: 1, status: 1, expiresAt: 1 });

// Order dispatch state: pending offers and history.
driverOfferSchema.index({ order: 1, status: 1, expiresAt: 1 });

// Timeout sweeper: due pending offers.
driverOfferSchema.index({ status: 1, expiresAt: 1 });

export const DriverOffer = mongoose.model('DriverOffer', driverOfferSchema);
