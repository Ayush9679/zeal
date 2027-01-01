import { gzip } from 'node:zlib';
import type { RequestHandler } from 'express';

function acceptsGzip(header: string | undefined) {
  if (!header) return false;
  const encodings = new Map(header.split(',').map((entry) => {
    const [name, ...params] = entry.trim().toLowerCase().split(';');
    const quality = params.map((param) => param.trim()).find((param) => param.startsWith('q='));
    return [name, quality ? Number(quality.slice(2)) : 1] as const;
  }));
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

/** Gzip larger JSON API responses without buffering streams or file downloads. */
export function compressJsonResponses(threshold = 1024): RequestHandler {
  return (request, response, next) => {
    if (!acceptsGzip(request.get('accept-encoding')) || request.method === 'HEAD') return next();
    const originalEnd = response.end.bind(response);
    response.end = ((chunk?: string | Uint8Array, encoding?: BufferEncoding | (() => void), callback?: () => void) => {
      const done = typeof encoding === 'function' ? encoding : callback;
      const contentType = String(response.getHeader('content-type') ?? '');
      const statusCanHaveBody = response.statusCode !== 204 && response.statusCode !== 304;
      if (!statusCanHaveBody || !/^application\/json\b/i.test(contentType) || response.hasHeader('content-encoding') || chunk == null) {
        return typeof encoding === 'string'
          ? originalEnd(chunk as never, encoding, done)
          : originalEnd(chunk as never, done);
      }
      const body = typeof chunk === 'string' ? Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8') : Buffer.from(chunk);
      if (body.byteLength < threshold) return originalEnd(body, done);
      gzip(body, (error, compressed) => {
        if (error) {
          originalEnd(body, done);
          return;
        }
        response.removeHeader('content-length');
        response.removeHeader('etag');
        response.setHeader('content-encoding', 'gzip');
        response.vary('Accept-Encoding');
        originalEnd(compressed, done);
      });
      return response;
    }) as typeof response.end;
    next();
  };
}
