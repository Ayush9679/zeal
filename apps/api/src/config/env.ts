import 'dotenv/config';
import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8000),
    FRONTEND_URL: z.url().default('http://localhost:5173'),
    DATABASE_URL: z.string().min(1).optional(),
    SESSION_SECRET: z.string().min(32).optional(),
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    UPLOAD_DIR: z.string().default('./uploads'),
    MAX_UPLOAD_SIZE: z.coerce.number().int().positive().default(5242880),
    AWS_REGION: z.string().optional(),
    AWS_S3_BUCKET: z.string().optional(),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV === 'production' && !env.DATABASE_URL)
      context.addIssue({
        code: 'custom',
        message: 'DATABASE_URL is required in production',
        path: ['DATABASE_URL'],
      });
    if (env.NODE_ENV === 'production' && !env.SESSION_SECRET)
      context.addIssue({
        code: 'custom',
        message: 'SESSION_SECRET is required in production',
        path: ['SESSION_SECRET'],
      });
  });

export const env = schema.parse(process.env);
