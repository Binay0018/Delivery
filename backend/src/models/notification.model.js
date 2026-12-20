import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { ALL_NOTIFICATION_TYPES } from '../constants/notification.js';

const SECONDS_PER_DAY = 24 * 60 * 60;

const notificationDataSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    orderNumber: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      default: null,
    },
    offerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DriverOffer',
      default: null,
    },
    driverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { _id: false },
);

/**
 * Persistent in-app notification for one user.
 *
 * Created by the notification service in response to order lifecycle events.
 * Pushed in real time via the `notification:new` socket event, and readable
 * through the REST notification endpoints.
 */
const notificationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: {
        values: ALL_NOTIFICATION_TYPES,
        message: 'Type must be one of: {VALUES}',
      },
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    data: {
      type: notificationDataSchema,
      required: true,
    },
    readAt: {
      type: Date,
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

// Inbox listing: newest first for one user.
notificationSchema.index({ user: 1, createdAt: -1, _id: -1 });

// Unread count / unread filter.
notificationSchema.index({ user: 1, readAt: 1 });

// TTL index: old notifications are removed in the background.
notificationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: env.NOTIFICATION_RETENTION_DAYS * SECONDS_PER_DAY },
);

export const Notification = mongoose.model('Notification', notificationSchema);
