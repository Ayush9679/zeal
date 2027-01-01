import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { rateLimit } from 'express-rate-limit';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { env } from './config/env.js';
import { createApiRouter } from './routes.js';
import multer from 'multer';
import { ZodError } from 'zod';
import { compressJsonResponses } from './httpCompression.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  if (env.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
  app.use(
    pinoHttp({
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers.x-csrf-token',
        'req.headers.x-zeal-signature',
      ],
    }),
  );
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    }),
  );
  app.use(
    express.json({
      limit: '1mb',
      verify: (request, _response, body) => {
        (request as typeof request & { rawBody?: Buffer }).rawBody =
          Buffer.from(body);
      },
    }),
  );
  app.use(compressJsonResponses());
  const PgSession = connectPgSimple(session);
  app.use(
    session({
      name: 'zeal.sid',
      secret:
        env.SESSION_SECRET ?? 'development-only-session-secret-change-me-32',
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
        secure: env.NODE_ENV === 'production',
        maxAge: 8 * 60 * 60 * 1000,
      },
      store: env.DATABASE_URL
        ? new PgSession({ conString: env.DATABASE_URL, tableName: 'Session' })
        : undefined,
    }),
  );
  app.get('/api/health', (_request, response) =>
    response.json({ status: 'ok', application: 'mangalmay-zeal-portal' }),
  );
  app.use('/api', createApiRouter());
  app.use((_request, response) =>
    response.status(404).json({ error: 'Not found' }),
  );
  const errorHandler: ErrorRequestHandler = (
    error,
    _request,
    response,
    _next,
  ) => {
    const status =
      error instanceof ZodError
        ? 400
        : error instanceof multer.MulterError
          ? error.code === 'LIMIT_FILE_SIZE'
            ? 413
            : 400
          : Number(error?.status);
    const message =
      error instanceof ZodError
        ? error.issues
            .map(
              (issue) =>
                `${issue.path.join('.') || 'Request'}: ${issue.message}`,
            )
            .join('; ')
        : error instanceof multer.MulterError &&
            error.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded file exceeds the configured size limit'
          : error?.message;
    response
      .status(status >= 400 && status < 500 ? status : 500)
      .json({
        error:
          status >= 400 && status < 500 ? message : 'Internal server error',
      });
    if (env.NODE_ENV !== 'test') console.error(error);
  };
  app.use(errorHandler);
  return app;
}
