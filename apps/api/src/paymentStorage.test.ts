import { describe, expect, it, vi } from 'vitest';
import { createPaymentStorage, type PrivateObjectStore } from './paymentStorage.js';

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

describe('private payment storage', () => {
  it('sends a validated screenshot to R2 and reads it through its private key', async () => {
    const objects = new Map<string, Buffer>();
    const store: PrivateObjectStore = {
      put: vi.fn(async (key, bytes) => { objects.set(key, bytes); }),
      get: vi.fn(async (key) => { const bytes = objects.get(key); if (!bytes) throw new Error('Missing'); return bytes; }),
      size: vi.fn(async (key) => objects.get(key)?.length),
    };
    const storage = createPaymentStorage({ driver: 'r2', uploadDir: 'unused', maxSize: 1024, r2: store });
    const key = await storage.persist(png, 'image/png');
    expect(key).toMatch(/^r2\/payment\/\d{4}-\d{2}-\d{2}\/[a-f0-9]{32}\.png$/);
    expect(store.put).toHaveBeenCalledWith(key, png, 'image/png');
    expect(await storage.read(key)).toEqual(png);
  });

  it('uses one stable R2 object key per idempotent attempt and can clean up transaction rollback objects', async () => {
    const objects = new Map<string, Buffer>();
    const store: PrivateObjectStore = {
      put: vi.fn(async (key, bytes) => { objects.set(key, bytes); }),
      get: vi.fn(async (key) => objects.get(key) ?? Buffer.alloc(0)),
      size: vi.fn(async (key) => objects.get(key)?.length),
      delete: vi.fn(async (key) => { objects.delete(key); }),
    };
    const storage = createPaymentStorage({ driver: 'r2', uploadDir: 'unused', maxSize: 1024, r2: store });
    const token = 'a'.repeat(64);
    const first = await storage.persist(png, 'image/png', token);
    const retry = await storage.persist(png, 'image/png', token);
    expect(first).toBe(retry);
    expect(store.put).toHaveBeenNthCalledWith(1, first, png, 'image/png');
    expect(store.put).toHaveBeenNthCalledWith(2, first, png, 'image/png');
    await storage.remove(first);
    expect(store.delete).toHaveBeenCalledWith(first);
    expect(objects.size).toBe(0);
  });

  it('rejects mismatched content, oversize files and arbitrary paths', async () => {
    const storage = createPaymentStorage({ driver: 'r2', uploadDir: 'unused', maxSize: 10 });
    await expect(storage.persist(Buffer.from('not an image'), 'image/png')).rejects.toThrow('size limit');
    await expect(storage.persist(Buffer.from('bad'), 'image/png')).rejects.toThrow('does not match');
    await expect(storage.read('../private.png')).rejects.toThrow('Invalid payment proof key');
  });
  it('accepts the exact byte limit and rejects the next byte and unsupported content', async () => {
    const store: PrivateObjectStore = { put: vi.fn(async () => {}), get: vi.fn(async () => png), size: vi.fn(async () => png.length) };
    const storage = createPaymentStorage({ driver: 'r2', uploadDir: 'unused', maxSize: png.length, r2: store });
    await expect(storage.persist(png, 'image/png')).resolves.toMatch(/\.png$/);
    await expect(storage.persist(Buffer.concat([png, Buffer.from([0])]), 'image/png')).rejects.toThrow('size limit');
    await expect(storage.persist(png, 'application/pdf')).rejects.toThrow('does not match');
  });
  it('falls back to the previous S3 bucket for legacy keys when the local file is absent', async () => {
    const key = 'payment/2026-12-24/5380470649c9de603f2f1fd0c63058c0.png';
    const previousS3: PrivateObjectStore = {
      put: vi.fn(async () => {}),
      get: vi.fn(async () => png),
      size: vi.fn(async () => png.length),
    };
    const storage = createPaymentStorage({ driver: 'r2', uploadDir: 'missing-local-proofs', maxSize: 1024, s3: previousS3 });
    expect(await storage.read(key)).toEqual(png);
    expect(previousS3.get).toHaveBeenCalledWith(key);
  });
});
