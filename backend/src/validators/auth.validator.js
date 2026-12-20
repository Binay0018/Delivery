import { z } from 'zod';
import { ROLES, SELF_REGISTER_ROLES } from '../constants/roles.js';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Please provide a valid email address')
  .max(254, 'Email must be at most 254 characters');

// bcrypt only uses the first 72 bytes of a password, so we cap it explicitly.
const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/\d/, 'Password must contain at least one number')
  .refine(
    (value) => Buffer.byteLength(value, 'utf8') <= 72,
    'Password must be at most 72 bytes',
  );

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(80, 'Name must be at most 80 characters'),
    email: emailSchema,
    password: passwordSchema,
    role: z.enum(SELF_REGISTER_ROLES).default(ROLES.CUSTOMER),
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Password is required').max(72, 'Password too long'),
  })
  .strict();

// Lat/lng must be provided together or omitted together.
const latSchema = z.number().min(-90).max(90).optional();
const lngSchema = z.number().min(-180).max(180).optional();

export const addressSchema = z
  .object({
    label: z.string().trim().max(40).optional(),
    address: z.string().trim().min(3).max(300),
    lat: latSchema,
    lng: lngSchema,
  })
  .strict()
  .refine(
    (data) => (data.lat !== undefined && data.lng !== undefined) || (data.lat === undefined && data.lng === undefined),
    'Both lat and lng must be provided together or omitted together'
  )
  .refine(
    (data) => !data.lat || (Number.isFinite(data.lat) && Number.isFinite(data.lng)),
    'Latitude and Longitude must be valid numbers'
  );