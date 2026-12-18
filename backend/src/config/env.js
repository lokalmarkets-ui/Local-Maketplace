import 'dotenv/config';
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().regex(/^\d+[smhd]$/).default('15m'),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_REFRESH_TTL: z.string().regex(/^\d+[smhd]$/).default('7d'),
  ADMIN_APP_ORIGIN: z
    .string()
    .trim()
    .url()
    .refine((value) => new URL(value).origin === value.replace(/\/+$/, ''), {
      message: 'ADMIN_APP_ORIGIN must be an origin without a path',
    })
    .transform((value) => new URL(value).origin),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  PASSWORD_RESET_FROM_EMAIL: z.string().email().optional(),
  PLATFORM_MERCHANT_ACCOUNT_NAME: z.string().optional(),
  PLATFORM_MERCHANT_ACCOUNT_REFERENCE: z.string().optional(),
}).refine((value) => Boolean(value.RESEND_API_KEY) === Boolean(value.PASSWORD_RESET_FROM_EMAIL), {
  message: 'Resend API key and password reset sender email must be configured together',
}).refine((value) => value.NODE_ENV !== 'production' || (
  value.ADMIN_APP_ORIGIN.startsWith('https://')
), {
  message: 'Production requires an HTTPS admin origin',
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${issues}`);
}

export const env = parsed.data;
