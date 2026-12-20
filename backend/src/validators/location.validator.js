import { z } from 'zod';

const objectIdSchema = (fieldLabel) =>
  z.string().regex(/^[0-9a-fA-F]{24}$/, `Invalid ${fieldLabel} id`);

const readingFields = {
  lat: z
    .number({ error: 'Latitude must be a number' })
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90, 'Latitude must be between -90 and 90'),
  lng: z
    .number({ error: 'Longitude must be a number' })
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180'),
  accuracyMeters: z
    .number({ error: 'Accuracy must be a number' })
    .min(0, 'Accuracy must be between 0 and 5000 meters')
    .max(5000, 'Accuracy must be between 0 and 5000 meters')
    .optional(),
  heading: z
    .number({ error: 'Heading must be a number' })
    .min(0, 'Heading must be between 0 and 360 degrees')
    .max(360, 'Heading must be between 0 and 360 degrees')
    .optional(),
  speedKph: z
    .number({ error: 'Speed must be a number' })
    .min(0, 'Speed must be between 0 and 300 kph')
    .max(300, 'Speed must be between 0 and 300 kph')
    .optional(),
};

export const recordLocationSchema = z.object(readingFields).strict();

export const socketLocationUpdateSchema = z
  .object({
    orderId: objectIdSchema('order'),
    ...readingFields,
  })
  .strict();

export const subscribeOrderSchema = z
  .object({
    orderId: objectIdSchema('order'),
  })
  .strict();

export const locationHistoryQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const driverLocationsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
