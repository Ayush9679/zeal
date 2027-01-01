import { createHash } from 'node:crypto';
import { getPrisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { createPaymentStorage, createR2Store } from '../src/paymentStorage.js';

const apply = process.argv.includes('--apply');
const db = getPrisma();
const r2 = createR2Store();
const local = createPaymentStorage({
  driver: 'local',
  uploadDir: env.UPLOAD_DIR,
  maxSize: env.MAX_UPLOAD_SIZE,
});
const digest = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');

async function main() {
  if (apply && (!r2 || env.STORAGE_DRIVER !== 'r2'))
    throw new Error(
      'Set STORAGE_DRIVER=r2 and all R2 variables before using --apply',
    );
  const proofs = await db.paymentProof.findMany({
    where: { storageKey: { startsWith: 'payment/' } },
    select: { id: true, storageKey: true, mimeType: true, sizeBytes: true },
  });
  const report = {
    mode: apply ? 'apply' : 'dry-run',
    found: proofs.length,
    verified: 0,
    migrated: 0,
    failed: [] as { id: string; error: string }[],
  };
  for (const proof of proofs) {
    try {
      const bytes = await local.read(proof.storageKey);
      if (bytes.length !== proof.sizeBytes)
        throw new Error('Local file size differs from database metadata');
      report.verified++;
      if (!apply || !r2) continue;
      const newKey = `r2/${proof.storageKey}`;
      let existing: Buffer | undefined;
      try {
        existing = await r2.get(newKey);
      } catch (error) {
        if (!['NoSuchKey', 'NotFound'].includes((error as Error).name))
          throw error;
      }
      if (!existing) await r2.put(newKey, bytes, proof.mimeType);
      const copied = await r2.get(newKey);
      if (copied.length !== bytes.length || digest(copied) !== digest(bytes))
        throw new Error('R2 verification failed');
      const changed = await db.paymentProof.updateMany({
        where: { id: proof.id, storageKey: proof.storageKey },
        data: { storageKey: newKey },
      });
      if (changed.count !== 1)
        throw new Error('Database key changed during migration');
      report.migrated++;
    } catch (error) {
      report.failed.push({
        id: proof.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.failed.length) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
