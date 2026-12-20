import { z } from 'zod';

export const geoSearchQuerySchema = z
  .object({
    q: z
      .string({ error: 'Search query is required' })
      .trim()
      .min(2, 'Search query must be at least 2 characters')
      .max(120, 'Search query must be at most 120 characters'),
    limit: z.coerce.number().int().min(1).max(10).default(5),
  })
  .strict();

export const geoReverseQuerySchema = z
  .object({
    lat: z.coerce
      .number({ error: 'Latitude must be a number' })
      .min(-90, 'Latitude must be between -90 and 90')
      .max(90, 'Latitude must be between -90 and 90'),
    lng: z.coerce
      .number({ error: 'Longitude must be a number' })
      .min(-180, 'Longitude must be between -180 and 180')
      .max(180, 'Longitude must be between -180 and 180'),
  })
  .strict();
