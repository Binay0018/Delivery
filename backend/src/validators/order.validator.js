import { z } from 'zod';
import { ALL_ORDER_STATUSES, ORDER_STATUS } from '../constants/orderStatus.js';
import { MAX_SERVICE_CAPACITY_KG, SERVICE_TYPE_IDS } from '../constants/pricingCatalog.js';

const objectIdSchema = (fieldLabel) =>
  z.string().regex(/^[0-9a-fA-F]{24}$/, `Invalid ${fieldLabel} id`);

const addressSchema = z
  .object({
    address: z
      .string()
      .trim()
      .min(5, 'Address must be at least 5 characters')
      .max(200, 'Address must be at most 200 characters'),
    lat: z
      .number({ error: 'Latitude must be a number' })
      .min(-90, 'Latitude must be between -90 and 90')
      .max(90, 'Latitude must be between -90 and 90'),
    lng: z
      .number({ error: 'Longitude must be a number' })
      .min(-180, 'Longitude must be between -180 and 180')
      .max(180, 'Longitude must be between -180 and 180'),
  })
  .strict();

export const createOrderSchema = z
  .object({
    pickup: addressSchema,
    dropoff: addressSchema,
    recipient: z
      .object({
        name: z
          .string()
          .trim()
          .min(2, 'Recipient name must be at least 2 characters')
          .max(80, 'Recipient name must be at most 80 characters'),
        phone: z
          .string()
          .trim()
          .min(7, 'Recipient phone must be at least 7 characters')
          .max(20, 'Recipient phone must be at most 20 characters')
          .regex(/^\+?[0-9\s-]+$/, 'Recipient phone may contain only digits, spaces, +, and -'),
      })
      .strict(),
    parcel: z
      .object({
        description: z
          .string()
          .trim()
          .min(2, 'Parcel description must be at least 2 characters')
          .max(300, 'Parcel description must be at most 300 characters'),
        weightKg: z
          .number({ error: 'Weight must be a number' })
          .positive('Weight must be greater than 0')
          .max(MAX_SERVICE_CAPACITY_KG, `Weight must be at most ${MAX_SERVICE_CAPACITY_KG} kg`)
          .optional(),
      })
      .strict(),
    serviceType: z.enum(SERVICE_TYPE_IDS).optional(),
    quoteId: objectIdSchema('quote').optional(),
    paymentMethod: z.enum(['cod', 'online', 'mock_upi']).optional(),
    notes: z
      .string()
      .trim()
      .max(500, 'Notes must be at most 500 characters')
      .optional(),
  })
  .strict();

export const listOrdersQuerySchema = z
  .object({
    status: z.enum(ALL_ORDER_STATUSES).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const orderIdParamsSchema = z
  .object({
    orderId: objectIdSchema('order'),
  })
  .strict();

export const assignOrderSchema = z
  .object({
    driverId: objectIdSchema('driver'),
  })
  .strict();

export const updateOrderStatusSchema = z
  .object({
    status: z.enum([ORDER_STATUS.PICKED_UP, ORDER_STATUS.IN_TRANSIT, ORDER_STATUS.DELIVERED], {
      error: 'Status must be one of: picked_up, in_transit, delivered',
    }),
    note: z
      .string()
      .trim()
      .min(1, 'Note must not be empty')
      .max(300, 'Note must be at most 300 characters')
      .optional(),
    otp: z
      .string()
      .trim()
      .regex(/^\d{4}$/, 'OTP must be a 4-digit code')
      .optional(),
    adminOverrideReason: z
      .string()
      .trim()
      .min(3, 'Override reason must be at least 3 characters')
      .max(300, 'Override reason must be at most 300 characters')
      .optional(),
    cashCollected: z.boolean().optional(),
  })
  .strict();

export const cancelOrderSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(2, 'Cancellation reason must be at least 2 characters')
      .max(300, 'Cancellation reason must be at most 300 characters')
      .optional(),
  })
  .strict();
