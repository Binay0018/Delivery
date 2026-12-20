import { z } from 'zod';

const page = z.coerce.number().int().min(1).default(1);
const limit = z.coerce.number().int().min(1).max(100).default(20);
const isoDate = z.string().datetime().optional();
const orderStatus = z.enum(['pending','assigned','picked_up','in_transit','delivered','cancelled','no_driver_found']);
const paymentStatus = z.enum(['created','pending','paid','failed','refunded','partially_refunded']);
const approvalStatus = z.enum(['pending','approved','rejected']);
const vehicleType = z.enum(['two_wheeler','three_wheeler','mini_truck','truck']).optional();
const boolStr = z.enum(['true','false']).optional();

export const adminOrdersQuerySchema = z.object({
  page, limit,
  status: orderStatus.optional(),
  from: isoDate, to: isoDate,
  vehicleType,
  driverId: z.string().regex(/^[a-fA-F0-9]{24}$/).optional(),
  customerId: z.string().regex(/^[a-fA-F0-9]{24}$/).optional(),
  search: z.string().trim().max(80).optional(),
}).strict();

export const adminDriversQuerySchema = z.object({
  page, limit,
  approvalStatus: approvalStatus.optional(),
  online: boolStr,
  vehicleType,
  search: z.string().trim().max(80).optional(),
}).strict();

export const adminPaymentsQuerySchema = z.object({
  page, limit,
  status: paymentStatus.optional(),
  from: isoDate, to: isoDate,
}).strict();

export const adminPayoutsQuerySchema = z.object({
  page, limit,
  status: z.enum(['pending','paid']).optional(),
}).strict();

export const adminAuditQuerySchema = z.object({ page, limit, entityType: z.string().trim().max(60).optional(), entityId: z.string().trim().max(80).optional(), action: z.string().trim().max(60).optional() }).strict();
export const adminOutboxQuerySchema = z.object({ page, limit, type: z.string().trim().max(30).optional() }).strict();
export const adminAnalyticsQuerySchema = z.object({ from: isoDate, to: isoDate }).strict();
export const adminLiveQuerySchema = z.object({}).strict();
export const adminVehicleTypesQuerySchema = z.object({}).strict();