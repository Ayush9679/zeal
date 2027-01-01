import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { compressJsonResponses } from './httpCompression.js';

describe('JSON response compression', () => {
  it('gzips larger JSON responses when the client accepts gzip', async () => {
    const app = express();
    app.use(compressJsonResponses());
    app.get('/large', (_request, response) => response.json({ description: 'ZEAL '.repeat(500) }));
    const response = await request(app).get('/large').set('Accept-Encoding', 'gzip').buffer().parse((res, callback) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(chunks)));
    });
    expect(response.headers['content-encoding']).toBe('gzip');
    expect(response.headers.vary).toContain('Accept-Encoding');
    expect(JSON.parse(response.body.toString('utf8'))).toEqual({ description: 'ZEAL '.repeat(500) });
  });

  it('keeps small JSON responses and non-JSON streams uncompressed', async () => {
    const app = express();
    app.use(compressJsonResponses());
    app.get('/small', (_request, response) => response.json({ ok: true }));
    app.get('/file', (_request, response) => response.type('application/pdf').send(Buffer.alloc(2048)));
    expect((await request(app).get('/small').set('Accept-Encoding', 'gzip')).headers['content-encoding']).toBeUndefined();
    expect((await request(app).get('/file').set('Accept-Encoding', 'gzip')).headers['content-encoding']).toBeUndefined();
  });
});
