import { z } from 'zod';
import {
  ALL_DRIVER_APPROVAL_STATUSES,
  ALL_DRIVER_DOCUMENT_TYPES,
  ALL_OFFER_STATUSES,
  ALLOWED_DRIVER_DOCUMENT_MIME_TYPES,
  DRIVER_APPROVAL_STATUS,
  MAX_DRIVER_DOCUMENT_BYTES,
} from '../constants/driver.js';
import { SERVICE_TYPE_IDS } from '../constants/pricingCatalog.js';

const objectIdSchema = (fieldLabel) =>
  z.string().regex(/^[0-9a-fA-F]{24}$/, `Invalid ${fieldLabel} id`);

const MAX_DOCUMENT_BASE64_LENGTH = Math.ceil((MAX_DRIVER_DOCUMENT_BYTES * 4) / 3) + 256;

const queryBoolean = z.preprocess((value) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean());

export const driverProfileSchema = z
  .object({
    vehicleType: z.enum(SERVICE_TYPE_IDS, {
      error: `Vehicle type must be one of: ${SERVICE_TYPE_IDS.join(', ')}`,
    }),
    vehicleNumber: z
      .string()
      .trim()
      .min(5, 'Vehicle number must be at least 5 characters')
      .max(20, 'Vehicle number must be at most 20 characters')
      .regex(/^[A-Za-z0-9 -]+$/, 'Vehicle number can contain letters, numbers, spaces or hyphens'),
    licenseNumber: z
      .string()
      .trim()
      .min(5, 'Licence number must be at least 5 characters')
      .max(30, 'Licence number must be at most 30 characters')
      .regex(/^[A-Za-z0-9 -]+$/, 'Licence number can contain letters, numbers, spaces or hyphens'),
  })
  .strict();

export const driverDocumentUploadSchema = z
  .object({
    kind: z.enum(ALL_DRIVER_DOCUMENT_TYPES, {
      error: `Document kind must be one of: ${ALL_DRIVER_DOCUMENT_TYPES.join(', ')}`,
    }),
    fileName: z
      .string()
      .trim()
      .min(1, 'File name is required')
      .max(160, 'File name must be at most 160 characters'),
    mimeType: z.enum(ALLOWED_DRIVER_DOCUMENT_MIME_TYPES, {
      error: `Document type must be one of: ${ALLOWED_DRIVER_DOCUMENT_MIME_TYPES.join(', ')}`,
    }),
    contentBase64: z
      .string()
      .min(8, 'Document file is empty')
      .max(MAX_DOCUMENT_BASE64_LENGTH, 'Document file is too large')
      .regex(/^[A-Za-z0-9+/=\s]+$/, 'Document contents must be valid base64'),
  })
  .strict();

export const driverDocumentParamsSchema = z
  .object({
    documentId: objectIdSchema('document'),
  })
  .strict();

export const driverOfferParamsSchema = z
  .object({
    offerId: objectIdSchema('offer'),
  })
  .strict();

export const declineOfferSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(2, 'Decline reason must be at least 2 characters')
      .max(300, 'Decline reason must be at most 300 characters')
      .optional(),
  })
  .strict();

export const driverAvailabilitySchema = z
  .object({
    isOnline: z.boolean({ error: 'isOnline must be true or false' }),
    lat: z
      .number({ error: 'Latitude must be a number' })
      .min(-90, 'Latitude must be between -90 and 90')
      .max(90, 'Latitude must be between -90 and 90')
      .optional(),
    lng: z
      .number({ error: 'Longitude must be a number' })
      .min(-180, 'Longitude must be between -180 and 180')
      .max(180, 'Longitude must be between -180 and 180')
      .optional(),
    accuracyMeters: z
      .number({ error: 'Accuracy must be a number' })
      .min(0, 'Accuracy must be between 0 and 5000 meters')
      .max(5000, 'Accuracy must be between 0 and 5000 meters')
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.isOnline) return;
    if (value.lat === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['lat'],
        message: 'Latitude is required when going online',
      });
    }
    if (value.lng === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['lng'],
        message: 'Longitude is required when going online',
      });
    }
  });

export const listDriverOffersQuerySchema = z
  .object({
    status: z.enum(ALL_OFFER_STATUSES).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const driverIdParamsSchema = z
  .object({
    driverId: objectIdSchema('driver'),
  })
  .strict();

export const driverAdminDocumentParamsSchema = z
  .object({
    driverId: objectIdSchema('driver'),
    documentId: objectIdSchema('document'),
  })
  .strict();

export const driverApprovalSchema = z
  .object({
    status: z.enum(
      [DRIVER_APPROVAL_STATUS.APPROVED, DRIVER_APPROVAL_STATUS.REJECTED],
      { error: 'Status must be "approved" or "rejected"' },
    ),
    reason: z
      .string()
      .trim()
      .min(2, 'Rejection reason must be at least 2 characters')
      .max(300, 'Rejection reason must be at most 300 characters')
      .optional(),
  })
  .strict();

export const listDriversQuerySchema = z
  .object({
    approvalStatus: z.enum(ALL_DRIVER_APPROVAL_STATUSES).optional(),
    online: queryBoolean.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
