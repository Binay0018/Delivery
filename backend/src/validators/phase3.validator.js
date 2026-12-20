import { z } from 'zod';

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

export const orderIdParamsSchema = z.object({ orderId: objectId }).strict();

export const sendOtpSchema = z.object({
  purpose: z.enum(['pickup', 'delivery']),
}).strict();

export const verifyOtpSchema = z.object({
  purpose: z.enum(['pickup', 'delivery']),
  code: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
}).strict();
