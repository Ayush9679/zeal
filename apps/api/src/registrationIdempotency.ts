import { createHash } from 'node:crypto';

export function hashIdempotencyKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function hashRegistrationRequest(
  body: unknown,
  file?: { buffer: Buffer; mimetype: string },
): string {
  const fileFingerprint = file
    ? {
        mimeType: file.mimetype,
        sha256: createHash('sha256').update(file.buffer).digest('hex'),
      }
    : null;
  return createHash('sha256')
    .update(canonical({ body, file: fileFingerprint }))
    .digest('hex');
}

export async function findExistingRegistrationAttempt<T extends { idempotencyRequestHash: string | null }>(
  lock: () => Promise<unknown>,
  lookup: () => Promise<T | null>,
  requestHash?: string,
): Promise<T | null> {
  await lock();
  const registration = await lookup();
  if (registration && requestHash && registration.idempotencyRequestHash !== requestHash) {
    throw Object.assign(new Error('This idempotency key was already used for a different registration request.'), { status: 409 });
  }
  return registration;
}
