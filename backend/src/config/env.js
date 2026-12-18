import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().regex(/^\d+[smhd]$/).default('15m'),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_REFRESH_TTL: z.string().regex(/^\d+[smhd]$/).default('7d'),
  ADMIN_APP_ORIGIN: z.string().url().refine((value) => new URL(value).origin === value.replace(/\/$/, '')),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  PASSWORD_RESET_DELIVERY_URL: z.string().url().optional(),
  PASSWORD_RESET_DELIVERY_TOKEN: z.string().min(32).optional(),
  PLATFORM_MERCHANT_ACCOUNT_NAME: z.string().optional(),
  PLATFORM_MERCHANT_ACCOUNT_REFERENCE: z.string().optional(),
}).refine((value) => Boolean(value.PASSWORD_RESET_DELIVERY_URL) === Boolean(value.PASSWORD_RESET_DELIVERY_TOKEN), {
  message: 'Password reset delivery URL and token must be configured together',
}).refine((value) => value.NODE_ENV !== 'production' || (
  Boolean(value.PASSWORD_RESET_DELIVERY_URL)
  && Boolean(value.PLATFORM_MERCHANT_ACCOUNT_NAME)
  && Boolean(value.PLATFORM_MERCHANT_ACCOUNT_REFERENCE)
  && value.ADMIN_APP_ORIGIN.startsWith('https://')
  && value.PASSWORD_RESET_DELIVERY_URL.startsWith('https://')
), {
  message: 'Production requires HTTPS origins, password reset delivery, and platform merchant account configuration',
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${issues}`);
}

export const env = parsed.data;
