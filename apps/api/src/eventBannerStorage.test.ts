import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  artworkReferenceForKey,
  createEventBannerStorage,
  createLocalEventBannerStore,
  isBundledArtworkReference,
  storageKeyForArtworkReference,
  type EventBannerObjectStore,
} from './eventBannerStorage.js';

function memoryStore(): EventBannerObjectStore {
  const files = new Map<string, Buffer>();
  const created = new Map<string, Date>();
  return {
    async put(key, bytes) { if (files.has(key)) throw new Error('collision'); files.set(key, Buffer.from(bytes)); created.set(key, new Date()); },
    async get(key) { const value = files.get(key); if (!value) throw new Error('missing'); return Buffer.from(value); },
    async remove(key) { files.delete(key); created.delete(key); },
    async size(key) { return files.get(key)?.length; },
    async list() { return [...files.keys()].map((key) => ({ key, lastModified: created.get(key)! })); },
  };
}

async function image(format: 'jpeg' | 'png' | 'webp', width = 120, height = 80) {
  return sharp({
    create: { width, height, channels: 3, background: { r: 120, g: 30, b: 90 } },
  })[format]().toBuffer();
}

function createStorage(overrides: Partial<Parameters<typeof createEventBannerStorage>[0]> = {}) {
  return createEventBannerStorage({
    store: memoryStore(),
    maxInputBytes: 5 * 1024 * 1024,
    maxOutputBytes: 20 * 1024 * 1024,
    maxInputDimension: 8000,
    maxDecodedPixels: 40_000_000,
    maxOutputWidth: 1600,
    quality: 82,
    ...overrides,
  });
}

describe('event banner image processing and storage', () => {
  it.each(['jpeg', 'png', 'webp'] as const)('decodes and converts valid %s input to optimized WebP', async (format) => {
    const storage = createStorage();
    const result = await storage.optimize(await image(format, 2200, 800));
    const metadata = await sharp(result).metadata();
    expect(metadata.format).toBe('webp');
    expect(metadata.width).toBe(1600);
    expect(metadata.height).toBeLessThan(800);
  });

  it('preserves small dimensions without upscaling', async () => {
    const metadata = await sharp(await createStorage().optimize(await image('png', 400, 200))).metadata();
    expect(metadata.width).toBe(400);
    expect(metadata.height).toBe(200);
  });

  it('applies EXIF orientation and drops source metadata from optimized output', async () => {
    const rotated = await sharp({
      create: { width: 120, height: 80, channels: 3, background: '#102030' },
    }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const optimized = await createStorage().optimize(rotated);
    const metadata = await sharp(optimized).metadata();
    expect(metadata.width).toBe(80);
    expect(metadata.height).toBe(120);
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
  });

  it('rejects corrupted and disguised image input', async () => {
    const storage = createStorage();
    await expect(storage.optimize(Buffer.from('not an image'))).rejects.toMatchObject({ status: 400 });
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1"/></svg>');
    await expect(storage.optimize(svg)).rejects.toMatchObject({ status: 400 });
  });

  it('rejects oversized inputs and dimensions before processing', async () => {
    const tooLarge = createStorage({ maxInputBytes: 16 });
    await expect(tooLarge.optimize(await image('png'))).rejects.toMatchObject({ status: 413 });
    const tooWide = createStorage({ maxInputDimension: 32 });
    await expect(tooWide.optimize(await image('jpeg', 40, 20))).rejects.toMatchObject({ status: 400 });
    const tooManyPixels = createStorage({ maxDecodedPixels: 100 });
    await expect(tooManyPixels.optimize(await image('webp', 20, 20))).rejects.toMatchObject({ status: 400 });
  });

  it('writes unique generated keys, reads and removes only the banner namespace', async () => {
    const storage = createStorage();
    const bytes = await image('png');
    const [first, second] = await Promise.all([storage.upload(bytes), storage.upload(bytes)]);
    expect(first.key).toMatch(/^event-banners\/[a-f0-9]{32}\.webp$/);
    expect(second.key).not.toBe(first.key);
    expect(first.artworkKey).toBe(artworkReferenceForKey(first.key));
    expect(await storage.read(first.key)).toEqual(await storage.read(second.key));
    await storage.remove(first.key);
    await expect(storage.read(first.key)).rejects.toThrow('missing');
    expect(await storage.size(second.key)).toBeGreaterThan(0);
  });

  it('keeps local banner bytes available across storage instances and application restarts', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'zeal-banner-persistence-'));
    const key = `event-banners/${'a'.repeat(32)}.webp`;
    const bytes = await image('webp');
    try {
      await createLocalEventBannerStore(directory).put(key, bytes);
      expect(await createLocalEventBannerStore(directory).get(key)).toEqual(bytes);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('restores a portable optimized banner using its stable key', async () => {
    const sourceStore = memoryStore();
    const source = createStorage({ store: sourceStore });
    const uploaded = await source.upload(await image('png'));
    const exportedBytes = await source.read(uploaded.key);
    const targetStore = memoryStore();
    const target = createStorage({ store: targetStore });
    await target.importExisting(uploaded.key, exportedBytes);
    expect(await target.read(uploaded.key)).toEqual(exportedBytes);
    expect(artworkReferenceForKey(uploaded.key)).toBe(uploaded.artworkKey);
  });

  it('rejects traversal keys and remote artwork references', () => {
    expect(storageKeyForArtworkReference('/api/event-banners/../payment/proof.webp')).toBeUndefined();
    expect(storageKeyForArtworkReference('https://images.invalid/banner.webp')).toBeUndefined();
    expect(isBundledArtworkReference('/assets/event-art.webp')).toBe(true);
    expect(isBundledArtworkReference('/assets/../../private.webp')).toBe(false);
  });
});
