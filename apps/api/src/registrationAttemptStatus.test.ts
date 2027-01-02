import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const { findRegistration, queryRaw, transaction } = vi.hoisted(() => ({
  findRegistration: vi.fn(),
  queryRaw: vi.fn().mockResolvedValue([]),
  transaction: vi.fn(),
}));
vi.mock('./config/database.js', () => ({
  getPrisma: () => ({
    $transaction: transaction,
  }),
}));

import { createApp } from './app.js';

const key = '6ac4167c5fba4d129ff063810a871cbd';
const app = createApp();

afterEach(() => {
  vi.clearAllMocks();
  queryRaw.mockResolvedValue([]);
  transaction.mockImplementation((callback) => callback({ $queryRaw: queryRaw, registration: { findUnique: findRegistration } }));
});
transaction.mockImplementation((callback) => callback({ $queryRaw: queryRaw, registration: { findUnique: findRegistration } }));

describe('registration attempt status recovery', () => {
  it('returns only the application reference for a completed attempt and serializes behind its transaction', async () => {
    findRegistration.mockResolvedValue({ reference: 'Z25-TEST-42' });
    const response = await request(app).post('/api/registrations/attempt-status').set('Idempotency-Key', key).send({});
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'completed', reference: 'Z25-TEST-42' });
    expect(response.body).not.toHaveProperty('applicantEmail');
    expect(queryRaw).toHaveBeenCalledOnce();
  });

  it('returns a non-enumerating not-found result when no request committed', async () => {
    findRegistration.mockResolvedValue(null);
    const response = await request(app).post('/api/registrations/attempt-status').set('Idempotency-Key', key).send({});
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'not_found' });
  });

  it('rejects malformed attempt keys before querying the database', async () => {
    const response = await request(app).post('/api/registrations/attempt-status').set('Idempotency-Key', 'small').send({});
    expect(response.status).toBe(400);
    expect(findRegistration).not.toHaveBeenCalled();
  });
});
