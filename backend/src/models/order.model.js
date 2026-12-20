import mongoose from 'mongoose';
import {
  DEFAULT_SERVICE_TYPE,
  MAX_SERVICE_CAPACITY_KG,
  SERVICE_TYPE_IDS,
} from '../constants/pricingCatalog.js';
import {
  ALL_DISPATCH_STATUSES,
  DISPATCH_STATUS,
} from '../constants/driver.js';
import { ALL_ORDER_STATUSES, ORDER_STATUS } from '../constants/orderStatus.js';
import { ALL_PAYMENT_METHODS, ALL_PAYMENT_STATUSES, PAYMENT_METHOD, PAYMENT_STATUS } from '../constants/payment.js';
import { pricingSchema, routeSummarySchema } from './pricing.schema.js';

const locationSchema = new mongoose.Schema(
  {
    address: {
      type: String,
      required: [true, 'Address is required'],
      trim: true,
      minlength: [5, 'Address must be at least 5 characters'],
      maxlength: [200, 'Address must be at most 200 characters'],
    },
    lat: {
      type: Number,
      min: [-90, 'Latitude must be between -90 and 90'],
      max: [90, 'Latitude must be between -90 and 90'],
      default: null,
    },
    lng: {
      type: Number,
      min: [-180, 'Longitude must be between -180 and 180'],
      max: [180, 'Longitude must be between -180 and 180'],
      default: null,
    },
  },
  { _id: false },
);

const recipientSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Recipient name is required'],
      trim: true,
      minlength: [2, 'Recipient name must be at least 2 characters'],
      maxlength: [80, 'Recipient name must be at most 80 characters'],
    },
    phone: {
      type: String,
      required: [true, 'Recipient phone is required'],
      trim: true,
      minlength: [7, 'Recipient phone must be at least 7 characters'],
      maxlength: [20, 'Recipient phone must be at most 20 characters'],
    },
  },
  { _id: false },
);

const parcelSchema = new mongoose.Schema(
  {
    description: {
      type: String,
      required: [true, 'Parcel description is required'],
      trim: true,
      minlength: [2, 'Parcel description must be at least 2 characters'],
      maxlength: [300, 'Parcel description must be at most 300 characters'],
    },
    weightKg: {
      type: Number,
      min: [0.01, 'Weight must be greater than 0'],
      max: [MAX_SERVICE_CAPACITY_KG, `Weight must be at most ${MAX_SERVICE_CAPACITY_KG} kg`],
      default: null,
    },
  },
  { _id: false },
);

const statusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: {
        values: ALL_ORDER_STATUSES,
        message: 'Status must be one of: {VALUES}',
      },
      required: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    changedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    note: {
      type: String,
      trim: true,
      maxlength: [300, 'Note must be at most 300 characters'],
      default: null,
    },
  },
  { _id: false },
);

const paymentSchema = new mongoose.Schema(
  {
    method: { type: String, enum: { values: ALL_PAYMENT_METHODS, message: 'Payment method must be one of: {VALUES}' }, default: PAYMENT_METHOD.COD },
    status: { type: String, enum: { values: ALL_PAYMENT_STATUSES, message: 'Payment status must be one of: {VALUES}' }, default: PAYMENT_STATUS.PENDING },
    amountPaise: { type: Number, min: 0, required: true },
    currency: { type: String, default: 'INR' },
    paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    provider: { type: String, default: 'mock' },
    providerRef: { type: String, default: null },
    paidAt: { type: Date, default: null },
    refundPaise: { type: Number, min: 0, default: 0 },
    refundRef: { type: String, default: null },
  },
  { _id: false },
);

const otpEntrySchema = new mongoose.Schema(
  {
    // No plaintext/hashed code stored. The 4-digit code is derived as
    // HMAC-SHA256(OTP_SECRET, orderId + purpose + nonce) mod 10000 so the
    // customer can see it and the server can verify without storing it.
    nonce: { type: String, default: null },
    attemptCount: { type: Number, default: 0, min: 0 },
    lockedAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },
    createdAt: { type: Date, default: null },
  },
  { _id: false },
);

const otpSchema = new mongoose.Schema(
  {
    pickup: { type: otpEntrySchema, default: () => ({}) },
    delivery: { type: otpEntrySchema, default: () => ({}) },
  },
  { _id: false },
);

const dispatchSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: {
        values: ALL_DISPATCH_STATUSES,
        message: 'Dispatch status must be one of: {VALUES}',
      },
      default: DISPATCH_STATUS.SEARCHING,
      required: true,
    },
    attempt: {
      type: Number,
      min: 1,
      default: 1,
    },
    wave: {
      type: Number,
      min: 0,
      default: 0,
    },
    lastDispatchedAt: {
      type: Date,
      default: null,
    },
    nextAttemptAt: {
      type: Date,
      default: null,
    },
    exhaustedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    status: {
      type: String,
      enum: {
        values: ALL_ORDER_STATUSES,
        message: 'Status must be one of: {VALUES}',
      },
      default: ORDER_STATUS.PENDING,
      required: true,
    },
    pickup: {
      type: locationSchema,
      required: true,
    },
    dropoff: {
      type: locationSchema,
      required: true,
    },
    recipient: {
      type: recipientSchema,
      required: true,
    },
    parcel: {
      type: parcelSchema,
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
    route: {
      type: routeSummarySchema,
      required: true,
    },
    pricing: {
      type: pricingSchema,
      required: true,
    },
    quote: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quote',
      default: null,
    },
    acceptedOffer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DriverOffer',
      default: null,
    },
    dispatch: {
      type: dispatchSchema,
      default: () => ({}),
    },
    payment: {
      type: paymentSchema,
      default: null,
    },
    otp: {
      type: otpSchema,
      default: () => ({}),
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [500, 'Notes must be at most 500 characters'],
      default: null,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    assignedAt: {
      type: Date,
      default: null,
    },
    pickedUpAt: {
      type: Date,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationFeePaise: { type: Number, min: 0, default: 0 },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: [300, 'Cancellation reason must be at most 300 characters'],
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

// Customer order history: "my orders, newest first".
orderSchema.index({ customer: 1, createdAt: -1 });

// Driver job list: "my assigned orders, optionally filtered by status".
orderSchema.index({ driver: 1, status: 1, createdAt: -1 });

// Admin/ops board: all orders filtered by status.
orderSchema.index({ status: 1, createdAt: -1 });

// Dispatch/ops filtering by vehicle type.
orderSchema.index({ serviceType: 1, status: 1, createdAt: -1 });

// Dispatch sweeper / retry scanning: pending orders waiting for a wave.
orderSchema.index({ status: 1, 'dispatch.status': 1, 'dispatch.nextAttemptAt': 1 });

export const Order = mongoose.model('Order', orderSchema);
