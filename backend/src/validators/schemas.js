import { z } from 'zod';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID');
const paise = z.number().int().nonnegative().safe();
export const credentialsSchema = z.object({
  body: z.object({ email: z.string().email().transform((value) => value.toLowerCase()), password: z.string().min(1) }),
  params: z.object({}).passthrough(), query: z.object({}).passthrough(),
});
export const passwordSchema = z.object({
  body: z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(12).max(128) }),
  params: z.object({}).passthrough(), query: z.object({}).passthrough(),
});
export const idSchema = z.object({
  body: z.object({}).passthrough(), params: z.object({ id: objectId }).passthrough(), query: z.object({}).passthrough(),
});
export const pageSchema = z.object({
  body: z.object({}).passthrough(),
  params: z.object({}).passthrough(),
  query: z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25), q: z.string().optional(), status: z.string().optional() }).passthrough(),
});
export const settlementSchema = z.object({
  body: z.object({
    amountPaise: paise.refine((value) => value > 0),
    method: z.enum(['bank', 'upi']),
    reference: z.string().trim().min(3).max(120),
  }),
  params: z.object({ id: objectId }).passthrough(),
  query: z.object({}).passthrough(),
});
export const refundSchema = z.object({
  body: z.object({ paymentId: objectId, amountPaise: paise.refine((value) => value > 0), reason: z.string().trim().min(3).max(500) }),
  params: z.object({}).passthrough(), query: z.object({}).passthrough(),
});
