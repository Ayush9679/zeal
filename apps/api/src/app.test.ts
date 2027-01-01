import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createApp, sessionCookieOptions } from './app.js';
import { requireRole, type AuthedRequest } from './auth.js';
import { UserRole } from './generated/prisma/client.js';
import { eventSchema, paymentDecisionSchema, paise, registrationPrice, registrationSchema } from './routes.js';

describe('GET /api/health', () => {
  it('returns application health', async () => {
    const response = await request(createApp()).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ok',
      application: 'mangalmay-zeal-portal',
    });
    expect(response.headers['cache-control']).toContain('no-store');
    expect(response.headers.vary).toContain('Cookie');
  });
});
describe('session cookie policy', () => {
  it('uses a host-only, secure, HttpOnly, same-site production cookie with the existing expiration', () => {
    expect(sessionCookieOptions('production')).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      maxAge: 8 * 60 * 60 * 1000,
    });
    expect(sessionCookieOptions('development').secure).toBe(false);
  });
});
describe('GET /api/payment-proof-policy', () => {
  it('publishes the active upload byte limit and accepted types', async () => {
    const response = await request(createApp()).get('/api/payment-proof-policy');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ maxBytes: expect.any(Number), acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] });
  });
});

describe('email webhook signature protection', () => {
  it('rejects an unsigned provider webhook without scheduling an email', async () => {
    const response = await request(createApp()).post('/api/email-webhooks/brevo').send({ eventId: 'event-1', eventType: 'delivered', messageId: 'provider-message-1' });
    expect(response.status).toBe(401);
  });
});

describe('protected admin routes', () => {
  it('rejects event writes without an authenticated session', async () => {
    const response = await request(createApp())
      .post('/api/events')
      .send({ name: 'Unauthorized event' });
    expect(response.status).toBe(401);
  });

  it('rejects registration listing without an authenticated session', async () => {
    const response = await request(createApp()).get('/api/registrations');
    expect(response.status).toBe(401);
  });
  it('protects the complete registration export and payment proofs', async () => {
    const app = createApp();
    expect((await request(app).get('/api/admin/registrations/export.xlsx')).status).toBe(401);
    expect((await request(app).get('/api/payment-proofs/private-id')).status).toBe(401);
    expect((await request(app).post('/api/payment-reviews/review-id/decision').send({ decision: 'approved' })).status).toBe(401);
    expect((await request(app).patch('/api/settings').send({ upiId: 'changed@example' })).status).toBe(401);
  });
  it('denies operators the Admin/HOD export role', async () => {
    const app = express();
    app.get('/export', (req: AuthedRequest, _res, next) => { req.user = { id: 'operator', role: UserRole.OPERATOR, disabled: false }; next(); }, requireRole(UserRole.ADMIN, UserRole.HOD), (_req, res) => res.sendStatus(200));
    expect((await request(app).get('/export')).status).toBe(403);
  });
  it('denies operators the payment decision role', async () => {
    const app = express();
    app.post('/payment-review', (req: AuthedRequest, _res, next) => { req.user = { id: 'operator', role: UserRole.OPERATOR, disabled: false }; next(); }, requireRole(UserRole.ADMIN), (_req, res) => res.sendStatus(200));
    expect((await request(app).post('/payment-review')).status).toBe(403);
  });
  it('rejects client supplied registration and review decision fields', () => {
    const student = { fullName: 'Sample Student', email: 'student@example.test', phone: '9999999999', collegeId: 'college-1', eventId: 'event-1', utr: 'TEST-123' };
    expect(registrationSchema.safeParse({ ...student, status: 'approved', payablePaise: 1, discountPaise: 1, idVerified: true }).success).toBe(false);
    expect(paymentDecisionSchema.safeParse({ decision: 'approved', reviewerId: 'student-1', paymentStatus: 'approved' }).success).toBe(false);
  });
  it('calculates payable amounts from the server event fee and verified roster state', () => {
    expect(paise(10_000, false)).toEqual({ originalFeePaise: 10_000, discountPaise: 0, payablePaise: 10_000 });
    expect(paise(10_000, true)).toEqual({ originalFeePaise: 10_000, discountPaise: 5_000, payablePaise: 5_000 });
    expect(paise(null, false)).toEqual({ originalFeePaise: null, discountPaise: null, payablePaise: null });
  });
  it('uses structured per-student, fixed-team, and free pricing', () => {
    expect(registrationPrice(5_000, false, 'individual', 1).payablePaise).toBe(5_000);
    expect(registrationPrice(5_000, false, 'individual', 2).payablePaise).toBe(10_000);
    expect(registrationPrice(5_000, false, 'individual', 5).payablePaise).toBe(25_000);
    expect(registrationPrice(10_000, false, 'individual', 4).payablePaise).toBe(40_000);
    expect(registrationPrice(10_000, false, 'team', 4).payablePaise).toBe(10_000);
    expect(registrationPrice(0, false, 'individual', 5).payablePaise).toBe(0);
  });
  it('calculates mixed group discounts per verified person', () => {
    for (const [count, verified, payable] of [[1, 0, 5000], [1, 1, 2500], [2, 0, 10000], [2, 2, 5000], [2, 1, 7500], [4, 2, 15000]]) {
      expect(registrationPrice(5000, verified, 'individual', count).payablePaise).toBe(payable);
    }
    expect(registrationPrice(5001, 2, 'individual', 2)).toEqual({ originalFeePaise: 10002, discountPaise: 5002, payablePaise: 5000 });
  });
  it('excludes only an original 5000-paise individual event fee', () => {
    expect(registrationPrice(5000, true, 'individual', 1, 'individual')).toEqual({ originalFeePaise: 5000, discountPaise: 0, payablePaise: 5000 });
    expect(registrationPrice(5000, 1, 'individual', 2, 'group')).toEqual({ originalFeePaise: 10000, discountPaise: 2500, payablePaise: 7500 });
    expect(registrationPrice(5000, true, 'individual', 1, 'individual_and_group').payablePaise).toBe(2500);
    expect(registrationPrice(10000, true, 'individual', 1, 'individual').payablePaise).toBe(5000);
    expect(registrationPrice(5000, true, 'team', 1, 'individual').payablePaise).toBe(2500);
  });
  it('validates optional group sizes and per-team registration participant records', () => {
    const event = { name: 'Demo Event', festivalName: 'Demo', departmentId: 'dept', category: 'technical', description: '', rules: [], feePaise: 5_000, pricingMode: 'individual', participationType: 'individual_and_group', minTeamSize: 2, maxTeamSize: 5, venue: '' };
    expect(eventSchema.safeParse(event).success).toBe(true);
    expect(eventSchema.safeParse({ ...event, minTeamSize: 1 }).success).toBe(false);
    expect(eventSchema.safeParse({ ...event, minTeamSize: 4, maxTeamSize: 3 }).success).toBe(false);
    const person = { fullName: 'Member Two', email: 'member@example.test', phone: '9999999998', collegeId: 'college-2' };
    expect(registrationSchema.safeParse({ fullName: 'Leader One', email: 'leader@example.test', phone: '9999999999', collegeId: 'college-1', eventId: 'event-1', participationMode: 'team', participantCount: 2, participantDetails: [person], teamName: 'Team One' }).success).toBe(true);
    expect(registrationSchema.safeParse({ fullName: 'Leader One', email: 'leader@example.test', phone: '9999999999', collegeId: 'college-1', eventId: 'event-1', participationMode: 'team', participantCount: 2, participantDetails: [person], teamName: 'Team One' }).success).toBe(true);
  });
  it('accepts a direct rejection without any reason', () => {
    expect(paymentDecisionSchema.parse({ decision: 'rejected' })).toEqual({ decision: 'rejected' });
  });

  it('protects department registration and PDF routes', async () => {
    const app = createApp();
    expect((await request(app).get('/api/admin/departments/department-id/registrations')).status).toBe(401);
    expect((await request(app).get('/api/admin/departments/department-id/student-list.pdf?eventId=event-id')).status).toBe(401);
  });
  it('protects overview aggregates', async () => {
    expect((await request(createApp()).get('/api/admin/overview')).status).toBe(401);
  });
});
