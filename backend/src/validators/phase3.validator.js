import { z } from 'zod';

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

export const orderIdParamsSchema = z.object({ orderId: objectId }).strict();

export const otpOverrideSchema = z.object({
  purpose: z.enum(['pickup', 'delivery']),
  reason: z.string().trim().min(3, 'Reason is required').max(300, 'Reason must be at most 300 characters'),
}).strict();
