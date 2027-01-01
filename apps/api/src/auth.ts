import type { NextFunction, Request, Response } from 'express';
import { UserRole } from './generated/prisma/client.js';

declare module 'express-session' {
  interface SessionData { userId?: string; csrfToken?: string; }
}

export type AuthUser = { id: string; role: UserRole; disabled: boolean };
export type AuthedRequest = Request & { user?: AuthUser };

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
    rawBody?: Buffer;
  }
}

export function requireAuth(request: AuthedRequest, response: Response, next: NextFunction) {
  if (!request.session.userId) return response.status(401).json({ error: 'Authentication required' });
  return next();
}

export function requireRole(...roles: UserRole[]) {
  return (request: AuthedRequest, response: Response, next: NextFunction) => {
    if (!request.user || request.user.disabled || !roles.includes(request.user.role)) return response.status(403).json({ error: 'Insufficient permissions' });
    return next();
  };
}

export function isAdmin(user: AuthUser | undefined) { return user?.role === UserRole.ADMIN; }
