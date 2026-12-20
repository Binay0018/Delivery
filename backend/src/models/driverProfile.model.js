import mongoose from 'mongoose';
import {
  ALL_DRIVER_APPROVAL_STATUSES,
  ALL_DRIVER_DOCUMENT_TYPES,
  DRIVER_APPROVAL_STATUS,
} from '../constants/driver.js';
import { SERVICE_TYPE_IDS } from '../constants/pricingCatalog.js';
import { geoPointSchema } from './geoPoint.schema.js';

const driverDocumentSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: {
        values: ALL_DRIVER_DOCUMENT_TYPES,
        message: 'Document kind must be one of: {VALUES}',
      },
      required: true,
    },
    storageKey: {
      type: String,
      required: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    storageProvider: {
      type: String,
      enum: ['local', 's3'],
      default: 'local',
    },
    fallbackUsed: {
      type: Boolean,
      default: false,
    },
    uploadedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  { _id: true },
);

/**
 * One driver profile per driver user. Holds onboarding/approval state,
 * required document metadata (bytes live behind the storage provider), and
 * the live availability/location snapshot used by nearest-driver dispatch.
 */
const driverProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    vehicleType: {
      type: String,
      enum: {
        values: SERVICE_TYPE_IDS,
        message: 'Vehicle type must be one of: {VALUES}',
      },
      default: null,
    },
    vehicleNumber: {
      type: String,
      uppercase: true,
      trim: true,
      maxlength: 20,
      default: null,
    },
    licenseNumber: {
      type: String,
      uppercase: true,
      trim: true,
      maxlength: 30,
      default: null,
    },
    approvalStatus: {
      type: String,
      enum: {
        values: ALL_DRIVER_APPROVAL_STATUSES,
        message: 'Approval status must be one of: {VALUES}',
      },
      default: DRIVER_APPROVAL_STATUS.PENDING,
      required: true,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: null,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    documents: {
      type: [driverDocumentSchema],
      default: [],
    },
    isOnline: {
      type: Boolean,
      default: false,
    },
    onlineSince: {
      type: Date,
      default: null,
    },
    location: {
      type: geoPointSchema,
      default: null,
    },
    locationUpdatedAt: {
      type: Date,
      default: null,
    },
    accuracyMeters: {
      type: Number,
      min: 0,
      max: 5000,
      default: null,
    },
    // Set when this driver accepts a dispatch offer. It acts as an atomic
    // per-driver lock so two concurrent offer accepts cannot both assign work.
    activeOrder: {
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

// Nearest online, approved driver lookup for a vehicle type.
driverProfileSchema.index({
  approvalStatus: 1,
  isOnline: 1,
  vehicleType: 1,
  locationUpdatedAt: -1,
});

// Geospatial candidate search around an order pickup point.
driverProfileSchema.index({ location: '2dsphere' });

// Admin approval queue: pending/rejected submissions, newest first.
driverProfileSchema.index({ approvalStatus: 1, submittedAt: -1, createdAt: -1 });

export const DriverProfile = mongoose.model('DriverProfile', driverProfileSchema);
