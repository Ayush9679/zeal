import { randomBytes } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from './config/env.js';

const keyPattern = /^(?:(?:r2|s3)\/)?payment\/\d{4}-\d{2}-\d{2}\/[a-f0-9]{32,64}\.(?:png|jpeg|webp)$/;

export interface PrivateObjectStore {
  put(key: string, bytes: Buffer, mimeType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  size(key: string): Promise<number | undefined>;
  delete?(key: string): Promise<void>;
}

function s3Store(client: S3Client, bucket: string, encrypt: boolean): PrivateObjectStore {
  return {
    async put(key, bytes, mimeType) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: mimeType, ...(encrypt ? { ServerSideEncryption: 'AES256' } : {}) }));
    },
    async get(key) {
      const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!object.Body) throw new Error('Payment proof object is empty');
      return Buffer.from(await object.Body.transformToByteArray());
    },
    async size(key) {
      const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return head.ContentLength;
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

export function createR2Store(): PrivateObjectStore | undefined {
  if (!env.R2_ENDPOINT || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET_NAME) return undefined;
  const client = new S3Client({
    region: 'auto', endpoint: env.R2_ENDPOINT, forcePathStyle: true,
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
  });
  return s3Store(client, env.R2_BUCKET_NAME, false);
}

const r2Store = createR2Store();
const awsStore = env.AWS_REGION && env.AWS_S3_BUCKET
  ? s3Store(new S3Client({ region: env.AWS_REGION }), env.AWS_S3_BUCKET, true)
  : undefined;

export function validatePaymentImage(bytes: Buffer, mimeType: string): 'png' | 'jpeg' | 'webp' {
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  const webp = bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (mimeType === 'image/png' && png) return 'png';
  if (mimeType === 'image/jpeg' && jpeg) return 'jpeg';
  if (mimeType === 'image/webp' && webp) return 'webp';
  throw Object.assign(new Error('Uploaded file content does not match its image type'), { status: 400 });
}

function localPath(uploadDir: string, key: string) {
  if (!keyPattern.test(key)) throw Object.assign(new Error('Invalid payment proof key'), { status: 400 });
  const root = path.resolve(uploadDir);
  const absolute = path.resolve(root, key);
  const relative = path.relative(root, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw Object.assign(new Error('Invalid payment proof key'), { status: 400 });
  return absolute;
}

export function createPaymentStorage(options: {
  driver: 'local' | 's3' | 'r2'; uploadDir: string; maxSize: number;
  r2?: PrivateObjectStore; s3?: PrivateObjectStore;
}) {
  return {
    async persist(bytes: Buffer, mimeType: string, stableToken?: string) {
      if (bytes.length > options.maxSize) throw Object.assign(new Error('Payment proof exceeds the upload size limit'), { status: 413 });
      const extension = validatePaymentImage(bytes, mimeType);
      if (stableToken && !/^[a-f0-9]{32,64}$/.test(stableToken)) throw Object.assign(new Error('Invalid payment proof idempotency token'), { status: 400 });
      const bareKey = `payment/${new Date().toISOString().slice(0, 10)}/${stableToken ?? randomBytes(16).toString('hex')}.${extension}`;
      const key = options.driver === 'local' ? bareKey : `${options.driver}/${bareKey}`;
      if (options.driver === 'local') {
        const absolute = localPath(options.uploadDir, key);
        await mkdir(path.dirname(absolute), { recursive: true });
        try { await writeFile(absolute, bytes, { flag: 'wx' }); }
        catch (error) {
          await unlink(absolute).catch(() => undefined);
          throw error;
        }
      } else {
        const store = options.driver === 'r2' ? options.r2 : options.s3;
        if (!store) throw Object.assign(new Error('Private object storage is not configured'), { status: 503 });
        try { await store.put(key, bytes, mimeType); }
        catch (error) {
          await store.delete?.(key).catch(() => console.error('registration-payment-proof-upload-cleanup-failed'));
          throw error;
        }
      }
      return key;
    },
    async remove(key: string): Promise<void> {
      if (!keyPattern.test(key)) throw Object.assign(new Error('Invalid payment proof key'), { status: 400 });
      if (key.startsWith('r2/')) {
        await options.r2?.delete?.(key);
        return;
      }
      if (key.startsWith('s3/')) {
        await options.s3?.delete?.(key);
        return;
      }
      try { await unlink(localPath(options.uploadDir, key)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    },
    async read(key: string): Promise<Buffer> {
      if (!keyPattern.test(key)) throw Object.assign(new Error('Invalid payment proof key'), { status: 400 });
      if (key.startsWith('r2/')) {
        if (!options.r2) throw Object.assign(new Error('R2 storage is not configured'), { status: 503 });
        return options.r2.get(key);
      }
      if (key.startsWith('s3/')) {
        if (!options.s3) throw Object.assign(new Error('S3 storage is not configured'), { status: 503 });
        return options.s3.get(key);
      }
      try { return await readFile(localPath(options.uploadDir, key)); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || !options.s3) throw error;
        return options.s3.get(key);
      }
    },
  };
}

export const paymentStorage = createPaymentStorage({ driver: env.STORAGE_DRIVER, uploadDir: env.UPLOAD_DIR, maxSize: env.MAX_UPLOAD_SIZE, r2: r2Store, s3: awsStore });
