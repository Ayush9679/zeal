import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Resolve the API environment from this workspace so startup does not depend
// on the caller's current working directory.
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8001),
    FRONTEND_URL: z
      .url()
      .transform((value) => value.replace(/\/$/, ''))
      .default('http://localhost:5173'),
    REGISTRATION_ENABLED: z
      .preprocess((value) => value === true || value === 'true', z.boolean())
      .default(true),
    DATABASE_URL: z.string().min(1).optional(),
    SESSION_SECRET: z.string().min(32).optional(),
    STORAGE_DRIVER: z.enum(['local', 's3', 'r2']).default('local'),
    UPLOAD_DIR: z.string().default('./uploads'),
    MAX_UPLOAD_SIZE: z.coerce.number().int().positive().default(5242880),
    AWS_REGION: z.string().optional(),
    AWS_S3_BUCKET: z.string().optional(),
    R2_ACCOUNT_ID: z.string().optional(),
    R2_ACCESS_KEY_ID: z.string().optional(),
    R2_SECRET_ACCESS_KEY: z.string().optional(),
    R2_BUCKET_NAME: z.string().optional(),
    R2_ENDPOINT: z.string().optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_ENABLED: z
      .preprocess((value) => value === true || value === 'true', z.boolean())
      .default(false),
    SMTP_USE_TLS: z
      .preprocess((value) => value === true || value === 'true', z.boolean())
      .default(true),
    SMTP_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(120).default(20),
    EMAIL_FROM: z.string().optional(),
    EMAIL_ENABLED: z
      .preprocess((value) => value === true || value === 'true', z.boolean())
      .default(false),
    EMAIL_PRIMARY_PROVIDER: z.enum(['brevo', 'resend', 'ses', 'smtp']).default('brevo'),
    EMAIL_SECONDARY_PROVIDER: z
      .enum(['brevo', 'resend', 'ses', 'smtp'])
      .default('resend'),
    EMAIL_TERTIARY_PROVIDER: z.enum(['brevo', 'resend', 'ses', 'smtp']).default('ses'),
    BREVO_API_KEY: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    BREVO_ENABLED: z
      .preprocess((value) => value === true || value === 'true', z.boolean())
      .default(true),
    RESEND_ENABLED: z
      .preprocess((value) => value === true || value === 'true', z.boolean())
      .default(false),
    SES_ENABLED: z
      .preprocess((value) => value === true || value === 'true', z.boolean())
      .default(false),
    ZEAL_EMAIL_FROM: z.string().optional(),
    ZEAL_REPLY_TO: z.string().optional(),
    APP_PUBLIC_URL: z.string().optional(),
    EMAIL_WEBHOOK_SECRET: z.string().optional(),
    EMAIL_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(6),
    EMAIL_MAX_REDRIVES: z.coerce.number().int().min(0).max(20).default(3),
    UPI_ID: z.string().optional(),
  })
  .superRefine((config, context) => {
    if (config.NODE_ENV === 'production' && !config.DATABASE_URL)
      context.addIssue({
        code: 'custom',
        message: 'DATABASE_URL is required in production',
        path: ['DATABASE_URL'],
      });
    if (config.NODE_ENV === 'production' && !config.SESSION_SECRET)
      context.addIssue({
        code: 'custom',
        message: 'SESSION_SECRET is required in production',
        path: ['SESSION_SECRET'],
      });
    if (
      config.NODE_ENV === 'production' &&
      /localhost|127\.0\.0\.1/.test(config.FRONTEND_URL)
    )
      context.addIssue({
        code: 'custom',
        message:
          'FRONTEND_URL must be the deployed HTTPS frontend origin in production',
        path: ['FRONTEND_URL'],
      });
    if (
      config.NODE_ENV === 'production' &&
      !config.FRONTEND_URL.startsWith('https://')
    )
      context.addIssue({
        code: 'custom',
        message: 'FRONTEND_URL must use HTTPS in production',
        path: ['FRONTEND_URL'],
      });
    if (config.NODE_ENV === 'production' && config.STORAGE_DRIVER === 'local')
      context.addIssue({
        code: 'custom',
        message: 'Production requires private cloud object storage',
        path: ['STORAGE_DRIVER'],
      });
    if (
      config.NODE_ENV === 'production' &&
      config.STORAGE_DRIVER === 's3' &&
      (!config.AWS_REGION || !config.AWS_S3_BUCKET)
    )
      context.addIssue({
        code: 'custom',
        message:
          'AWS_REGION and AWS_S3_BUCKET are required when STORAGE_DRIVER=s3',
        path: ['AWS_S3_BUCKET'],
      });
    if (config.EMAIL_ENABLED && !config.ZEAL_EMAIL_FROM)
      context.addIssue({
        code: 'custom',
        message: 'ZEAL_EMAIL_FROM is required when EMAIL_ENABLED=true',
        path: ['ZEAL_EMAIL_FROM'],
      });
    if (
      config.EMAIL_ENABLED &&
      config.EMAIL_PRIMARY_PROVIDER === 'brevo' &&
      !config.BREVO_API_KEY
    )
      context.addIssue({
        code: 'custom',
        message:
          'BREVO_API_KEY is required when Brevo is the enabled primary provider',
        path: ['BREVO_API_KEY'],
      });
    if (
      config.EMAIL_ENABLED &&
      config.EMAIL_PRIMARY_PROVIDER === 'smtp' &&
      (!config.SMTP_ENABLED || !config.SMTP_HOST || !config.ZEAL_EMAIL_FROM)
    )
      context.addIssue({
        code: 'custom',
        message:
          'SMTP_ENABLED, SMTP_HOST and ZEAL_EMAIL_FROM are required when SMTP is primary',
        path: ['SMTP_HOST'],
      });
    if (
      config.STORAGE_DRIVER === 'r2' &&
      (!config.R2_ACCOUNT_ID ||
        !config.R2_ACCESS_KEY_ID ||
        !config.R2_SECRET_ACCESS_KEY ||
        !config.R2_BUCKET_NAME ||
        !config.R2_ENDPOINT?.startsWith('https://'))
    )
      context.addIssue({
        code: 'custom',
        message:
          'R2 account, credentials, bucket, and HTTPS endpoint are required when STORAGE_DRIVER=r2',
        path: ['R2_ENDPOINT'],
      });
  });

export const env = schema.parse(process.env);
