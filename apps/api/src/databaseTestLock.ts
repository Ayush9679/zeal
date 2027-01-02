import { Client } from 'pg';

/** Serializes database integration files that share singleton portal settings. */
export async function acquireDatabaseTestLock(): Promise<() => Promise<void>> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required for the database test lock.');
  const client = new Client({ connectionString });
  await client.connect();
  await client.query('SELECT pg_advisory_lock(170226, 25)');
  return async () => {
    try { await client.query('SELECT pg_advisory_unlock(170226, 25)'); }
    finally { await client.end(); }
  };
}
