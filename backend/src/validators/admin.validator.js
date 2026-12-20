import { z } from 'zod';
import { ALL_ROLES } from '../constants/roles.js';

const userIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid user id');

export const listUsersQuerySchema = z
  .object({
    role: z.enum(ALL_ROLES).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const userIdParamsSchema = z
  .object({
    userId: userIdSchema,
  })
  .strict();

export const updateUserRoleSchema = z
  .object({
    role: z.enum(ALL_ROLES),
  })
  .strict();
