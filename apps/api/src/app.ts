import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { rateLimit } from 'express-rate-limit';
import { env } from './config/env.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
  app.use(pinoHttp());
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.get('/api/health', (_request, response) =>
    response.json({ status: 'ok', application: 'mangalmay-zeal-portal' }),
  );
  app.use((_request, response) =>
    response.status(404).json({ error: 'Not found' }),
  );
  const errorHandler: ErrorRequestHandler = (
    error,
    _request,
    response,
    _next,
  ) => {
    response.status(500).json({ error: 'Internal server error' });
    if (env.NODE_ENV !== 'test') console.error(error);
  };
  app.use(errorHandler);
  return app;
}
