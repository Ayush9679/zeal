import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { env } from './env.js';

let client: PrismaClient | undefined;

export function getPrisma() {
  if (!env.DATABASE_URL)
    throw new Error('DATABASE_URL is required for database access');
  client ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });
  return client;
}
