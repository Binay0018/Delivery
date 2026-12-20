import { z } from 'zod';
import { MAX_SERVICE_CAPACITY_KG, SERVICE_TYPE_IDS } from '../constants/pricingCatalog.js';

const quotePlaceSchema = z
  .object({
    address: z
      .string()
      .trim()
      .min(1, 'Address must not be empty')
      .max(200, 'Address must be at most 200 characters')
      .optional(),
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

export const createQuoteSchema = z
  .object({
    pickup: quotePlaceSchema,
    dropoff: quotePlaceSchema,
    serviceType: z.enum(SERVICE_TYPE_IDS).optional(),
    weightKg: z
      .number({ error: 'Weight must be a number' })
      .positive('Weight must be greater than 0')
      .max(MAX_SERVICE_CAPACITY_KG, `Weight must be at most ${MAX_SERVICE_CAPACITY_KG} kg`)
      .optional(),
  })
  .strict();
