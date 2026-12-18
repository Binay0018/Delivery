import { z } from 'zod';

const objectIdSchema = (fieldLabel) =>
  z.string().regex(/^[0-9a-fA-F]{24}$/, `Invalid ${fieldLabel} id`);

export const listNotificationsQuerySchema = z
  .object({
    unread: z
      .enum(['true', 'false'], { error: 'unread must be true or false' })
      .transform((value) => value === 'true')
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const notificationIdParamsSchema = z
  .object({
    notificationId: objectIdSchema('notification'),
  })
  .strict();
