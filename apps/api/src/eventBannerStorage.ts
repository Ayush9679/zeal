import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { env } from './config/env.js';

const keyPattern = /^event-banners\/[a-f0-9]{32}\.webp$/;
const artworkReferencePattern = /^\/api\/event-banners\/[a-f0-9]{32}\.webp$/;
const publicPrefix = '/api/event-banners/';

export type EventBannerObjectStore = {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  size(key: string): Promise<number | undefined>;
  list(): Promise<Array<{ key: string; lastModified: Date }>>;
};

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function localPath(rootPath: string, key: string) {
  if (!keyPattern.test(key)) throw httpError(400, 'Invalid event banner key');
  const root = path.resolve(rootPath);
  const absolute = path.resolve(root, key);
  const relative = path.relative(root, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative))
    throw httpError(400, 'Invalid event banner key');
  return absolute;
}

function s3Store(client: S3Client, bucket: string, encrypt = true): EventBannerObjectStore {
  return {
    async put(key, bytes) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: bytes,
          ContentType: 'image/webp',
          CacheControl: 'public, max-age=31536000, immutable',
          ...(encrypt ? { ServerSideEncryption: 'AES256' as const } : {}),
        }),
      );
    },
    async get(key) {
      const object = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (!object.Body) throw new Error('Event banner object is empty');
      return Buffer.from(await object.Body.transformToByteArray());
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async size(key) {
      const object = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );
      return object.ContentLength;
    },
    async list() {
      const found: Array<{ key: string; lastModified: Date }> = [];
      let continuationToken: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: 'event-banners/',
            ContinuationToken: continuationToken,
          }),
        );
        for (const item of page.Contents ?? []) {
          if (item.Key && item.LastModified)
            found.push({ key: item.Key, lastModified: item.LastModified });
        }
        continuationToken = page.IsTruncated
          ? page.NextContinuationToken
          : undefined;
      } while (continuationToken);
      return found;
    },
  };
}

function localStore(root: string): EventBannerObjectStore {
  return {
    async put(key, bytes) {
      const absolute = localPath(root, key);
      await mkdir(path.dirname(absolute), { recursive: true });
      await writeFile(absolute, bytes, { flag: 'wx' });
    },
    async get(key) {
      return readFile(localPath(root, key));
    },
    async remove(key) {
      const { unlink } = await import('node:fs/promises');
      try {
        await unlink(localPath(root, key));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    },
    async size(key) {
      try {
        return (await stat(localPath(root, key))).size;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
      }
    },
    async list() {
      const found: Array<{ key: string; lastModified: Date }> = [];
      async function walk(directory: string) {
        let entries;
        try {
          entries = await readdir(directory, { withFileTypes: true });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
          throw error;
        }
        for (const entry of entries) {
          const absolute = path.join(directory, entry.name);
          if (entry.isSymbolicLink()) continue;
          if (entry.isDirectory()) {
            await walk(absolute);
          } else if (entry.isFile()) {
            const relative = path.relative(root, absolute).split(path.sep).join('/');
            if (!keyPattern.test(relative)) continue;
            const details = await stat(absolute);
            found.push({ key: relative, lastModified: details.mtime });
          }
        }
      }
      await walk(path.resolve(root));
      return found;
    },
  };
}

export function createLocalEventBannerStore(root: string): EventBannerObjectStore {
  return localStore(root);
}

export function artworkReferenceForKey(key: string) {
  if (!keyPattern.test(key)) throw httpError(400, 'Invalid event banner key');
  return `${publicPrefix}${key.slice('event-banners/'.length)}`;
}

export function storageKeyForArtworkReference(reference: string | null | undefined) {
  if (!reference || !artworkReferencePattern.test(reference)) return undefined;
  return `event-banners/${reference.slice(publicPrefix.length)}`;
}

export function isBundledArtworkReference(reference: string | null | undefined) {
  return (
    typeof reference === 'string' &&
    /^\/assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9][A-Za-z0-9._-]*$/.test(reference) &&
    !reference.includes('..')
  );
}

export function createEventBannerStorage(options: {
  store: EventBannerObjectStore;
  maxInputBytes: number;
  maxOutputBytes: number;
  maxInputDimension: number;
  maxDecodedPixels: number;
  maxOutputWidth: number;
  quality: number;
}) {
  return {
    async optimize(bytes: Buffer) {
      if (!bytes.length || bytes.length > options.maxInputBytes)
        throw httpError(413, 'Banner image exceeds the upload size limit');
      let metadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
      try {
        metadata = await sharp(bytes, {
          failOn: 'error',
          limitInputPixels: options.maxDecodedPixels,
        }).metadata();
      } catch {
        throw httpError(400, 'Banner file is not a valid supported image');
      }
      if (!['jpeg', 'png', 'webp'].includes(metadata.format ?? ''))
        throw httpError(400, 'Banner must be a JPEG, PNG, or WebP image');
      const width = metadata.width ?? 0;
      const height = metadata.height ?? 0;
      if (
        !width ||
        !height ||
        width > options.maxInputDimension ||
        height > options.maxInputDimension ||
        width * height > options.maxDecodedPixels
      )
        throw httpError(400, 'Banner dimensions exceed the safe image limits');
      let optimized: Buffer;
      try {
        optimized = await sharp(bytes, {
          failOn: 'error',
          limitInputPixels: options.maxDecodedPixels,
        })
          .rotate()
          .resize({ width: options.maxOutputWidth, withoutEnlargement: true })
          .webp({ quality: options.quality, effort: 4 })
          .toBuffer();
      } catch {
        throw httpError(400, 'Banner file could not be decoded');
      }
      if (optimized.length > options.maxOutputBytes)
        throw httpError(413, 'Optimized banner exceeds the storage size limit');
      return optimized;
    },
    async upload(bytes: Buffer) {
      const optimized = await this.optimize(bytes);
      const key = `event-banners/${randomBytes(16).toString('hex')}.webp`;
      await options.store.put(key, optimized);
      return { key, artworkKey: artworkReferenceForKey(key), bytes: optimized.length };
    },
    read(key: string) {
      if (!keyPattern.test(key)) throw httpError(404, 'Banner not found');
      return options.store.get(key);
    },
    size(key: string) {
      if (!keyPattern.test(key)) throw httpError(404, 'Banner not found');
      return options.store.size(key);
    },
    remove(key: string) {
      if (!keyPattern.test(key)) throw httpError(400, 'Invalid event banner key');
      return options.store.remove(key);
    },
    list() {
      return options.store.list();
    },
    async importExisting(key: string, bytes: Buffer) {
      if (!keyPattern.test(key)) throw httpError(400, 'Invalid event banner key');
      if (bytes.length > options.maxOutputBytes)
        throw httpError(413, 'Handover banner exceeds the optimized image size limit');
      let metadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
      try {
        metadata = await sharp(bytes, {
          failOn: 'error',
          limitInputPixels: options.maxDecodedPixels,
        }).metadata();
      } catch {
        throw httpError(400, 'Handover banner is not a valid optimized image');
      }
      if (metadata.format !== 'webp' || !metadata.width || !metadata.height ||
          metadata.width > options.maxOutputWidth || metadata.height > options.maxInputDimension ||
          metadata.width * metadata.height > options.maxDecodedPixels)
        throw httpError(400, 'Handover banner must be safe, optimized WebP');
      if (await options.store.size(key) !== undefined)
        throw httpError(409, 'Banner object already exists; verify it before importing');
      await options.store.put(key, bytes);
    },
  };
}

function createConfiguredStore(): EventBannerObjectStore {
  const driver = env.EVENT_BANNER_STORAGE_DRIVER ?? env.STORAGE_DRIVER ?? 'local';
  if (driver === 'local')
    return createLocalEventBannerStore(env.EVENT_BANNER_LOCAL_DIR);
  if (driver === 'r2') {
    if (!env.R2_ENDPOINT || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET_NAME)
      throw new Error('Event banner R2 storage is not configured');
    return s3Store(
      new S3Client({
        region: 'auto',
        endpoint: env.R2_ENDPOINT,
        forcePathStyle: true,
        credentials: {
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        },
      }),
      env.R2_BUCKET_NAME,
      false,
    );
  }
  if (!env.AWS_REGION || !env.AWS_S3_BUCKET)
    throw new Error('Event banner S3 storage is not configured');
  return s3Store(new S3Client({ region: env.AWS_REGION }), env.AWS_S3_BUCKET);
}

export const eventBannerStorage = createEventBannerStorage({
  store: createConfiguredStore(),
  maxInputBytes: env.EVENT_BANNER_MAX_SIZE,
  maxOutputBytes: env.EVENT_BANNER_MAX_OUTPUT_SIZE,
  maxInputDimension: env.EVENT_BANNER_MAX_INPUT_DIMENSION,
  maxDecodedPixels: env.EVENT_BANNER_MAX_DECODED_PIXELS,
  maxOutputWidth: env.EVENT_BANNER_MAX_OUTPUT_WIDTH,
  quality: env.EVENT_BANNER_WEBP_QUALITY,
});

