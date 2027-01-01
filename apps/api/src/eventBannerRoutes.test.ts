import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { UserRole } from './generated/prisma/client.js';
import { createApp } from './app.js';
import { getPrisma } from './config/database.js';
import { eventBannerStorage, storageKeyForArtworkReference } from './eventBannerStorage.js';

const db = getPrisma();
const app = createApp();
const suffix = randomBytes(5).toString('hex');
const password = 'banner-route-test-password';
let adminAgent: ReturnType<typeof request.agent>;
let hodAgent: ReturnType<typeof request.agent>;
let adminCsrf = '';
let hodCsrf = '';
let departmentId = '';
let adminId = '';
let hodId = '';
const eventIds: string[] = [];
const storageKeys = new Set<string>();

async function png() {
  return sharp({ create: { width: 64, height: 48, channels: 3, background: '#922078' } }).png().toBuffer();
}

async function upload(bytes?: Buffer, name = 'banner.png', type = 'image/png') {
  const imageBytes = bytes ?? await png();
  const response = await adminAgent.post('/api/admin/event-banners')
    .set('x-csrf-token', adminCsrf)
    .attach('banner', imageBytes, { filename: name, contentType: type });
  if (response.body.artworkKey) {
    const key = storageKeyForArtworkReference(response.body.artworkKey);
    if (key) storageKeys.add(key);
  }
  return response;
}

function eventPayload(name: string, artworkKey: string | null = null) {
  return {
    name,
    festivalName: `${name} Festival`,
    departmentId,
    category: 'technical',
    description: '',
    rules: [],
    feePaise: null,
    displayPrice: null,
    pricingMode: 'individual',
    participationType: 'individual',
    minTeamSize: 1,
    maxTeamSize: 1,
    eventDate: null,
    startTime: null,
    endTime: null,
    venue: '',
    artworkKey,
    registrationOpen: false,
    published: true,
    coordinatorIds: [],
  };
}

async function createEvent(name: string, artworkKey: string | null = null) {
  const response = await adminAgent.post('/api/events').set('x-csrf-token', adminCsrf).send(eventPayload(name, artworkKey));
  expect(response.status).toBe(201);
  eventIds.push(response.body.id);
  return response.body as { id: string; artworkKey: string | null };
}

async function replaceBanner(id: string, artworkKey: string | null) {
  return adminAgent.patch(`/api/events/${id}`).set('x-csrf-token', adminCsrf).send({ artworkKey });
}

beforeAll(async () => {
  const department = await db.department.findFirst({ select: { id: true } });
  if (!department) throw new Error('Banner tests require an isolated seeded department.');
  departmentId = department.id;
  const admin = await db.user.create({
    data: { fullName: 'Banner Test Administrator', email: `banner-admin-${suffix}@example.test`, passwordHash: await bcrypt.hash(password, 4), role: UserRole.ADMIN },
  });
  const hod = await db.user.create({
    data: { fullName: 'Banner Test HOD', email: `banner-hod-${suffix}@example.test`, passwordHash: await bcrypt.hash(password, 4), role: UserRole.HOD },
  });
  adminId = admin.id;
  hodId = hod.id;
  adminAgent = request.agent(app);
  hodAgent = request.agent(app);
  const [adminLogin, hodLogin] = await Promise.all([
    adminAgent.post('/api/auth/login').send({ email: admin.email, password }),
    hodAgent.post('/api/auth/login').send({ email: hod.email, password }),
  ]);
  expect(adminLogin.status).toBe(200);
  expect(hodLogin.status).toBe(200);
  adminCsrf = adminLogin.body.csrfToken;
  hodCsrf = hodLogin.body.csrfToken;
});

afterAll(async () => {
  if (eventIds.length) await db.registration.deleteMany({ where: { eventId: { in: eventIds } } });
  for (const id of eventIds) {
    const event = await db.event.findUnique({ where: { id }, select: { artworkKey: true } });
    await db.event.deleteMany({ where: { id } });
    const key = storageKeyForArtworkReference(event?.artworkKey);
    if (key) storageKeys.add(key);
  }
  for (const key of storageKeys) await eventBannerStorage.remove(key);
  if (adminId) await db.user.deleteMany({ where: { id: { in: [adminId, hodId] } } });
});

describe('event banner API authorization and image handling', () => {
  it('requires an administrator session and a CSRF token for uploads', async () => {
    expect((await request(app).post('/api/admin/event-banners')).status).toBe(401);
    expect((await adminAgent.post('/api/admin/event-banners')).status).toBe(403);
    expect((await hodAgent.post('/api/admin/event-banners').set('x-csrf-token', hodCsrf)).status).toBe(403);
  });

  it('accepts valid decoded image bytes independent of the claimed MIME and filename', async () => {
    const response = await upload(await png(), 'spoofed-image.exe', 'application/octet-stream');
    expect(response.status).toBe(201);
    expect(response.body.artworkKey).toMatch(/^\/api\/event-banners\/[a-f0-9]{32}\.webp$/);
  });

  it('rejects disguised, corrupted, and unsupported uploads', async () => {
    expect((await upload(Buffer.from('not an image'), 'image.png', 'image/png')).status).toBe(400);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
    expect((await upload(svg, 'image.png', 'image/png')).status).toBe(400);
  });

  it('creates an event with an uploaded banner and serves it only after publication', async () => {
    const stored = await upload();
    const event = await createEvent(`Banner create ${suffix}`, stored.body.artworkKey);
    const delivered = await request(app).get(event.artworkKey!);
    expect(delivered.status).toBe(200);
    expect(delivered.headers['content-type']).toContain('image/webp');
    expect(delivered.headers['cache-control']).toContain('immutable');
    expect((await sharp(delivered.body).metadata()).format).toBe('webp');
  });

  it('replaces bundled and dynamic artwork and cleans only the unreferenced prior object', async () => {
    const event = await createEvent(`Banner replace ${suffix}`, '/assets/coding.webp');
    const first = await upload();
    expect((await replaceBanner(event.id, first.body.artworkKey)).status).toBe(200);
    const second = await upload();
    expect((await replaceBanner(event.id, second.body.artworkKey)).status).toBe(200);
    expect((await request(app).get(first.body.artworkKey)).status).toBe(404);
    expect((await request(app).get(second.body.artworkKey)).status).toBe(200);
    expect(await eventBannerStorage.size(storageKeyForArtworkReference(second.body.artworkKey)!)).toBeGreaterThan(0);
  });

  it('preserves a shared dynamic banner until its final event reference is removed', async () => {
    const stored = await upload();
    const first = await createEvent(`Banner shared one ${suffix}`, stored.body.artworkKey);
    const second = await createEvent(`Banner shared two ${suffix}`, stored.body.artworkKey);
    expect((await replaceBanner(first.id, null)).status).toBe(200);
    expect(await eventBannerStorage.size(storageKeyForArtworkReference(stored.body.artworkKey)!)).toBeGreaterThan(0);
    expect((await request(app).get(second.artworkKey!)).status).toBe(200);
    expect((await replaceBanner(second.id, null)).status).toBe(200);
    expect(await eventBannerStorage.size(storageKeyForArtworkReference(stored.body.artworkKey)!)).toBeUndefined();
  });

  it('keeps unpublished banners private while allowing an administrator preview', async () => {
    const stored = await upload();
    const event = await createEvent(`Banner private preview ${suffix}`, stored.body.artworkKey);
    await db.event.update({ where: { id: event.id }, data: { published: false } });
    expect((await request(app).get(event.artworkKey!)).status).toBe(404);
    const adminPreview = await adminAgent.get(event.artworkKey!);
    expect(adminPreview.status).toBe(200);
    expect(adminPreview.headers['cache-control']).toContain('no-store');
  });

  it('does not change an existing event when a replacement is missing or storage fails', async () => {
    const stored = await upload();
    const event = await createEvent(`Banner failure ${suffix}`, stored.body.artworkKey);
    const missing = await replaceBanner(event.id, `/api/event-banners/${randomBytes(16).toString('hex')}.webp`);
    expect(missing.status).toBe(409);
    const spy = vi.spyOn(eventBannerStorage, 'upload').mockRejectedValueOnce(new Error('simulated storage failure'));
    try {
      expect((await upload()).status).toBe(500);
      expect((await db.event.findUnique({ where: { id: event.id }, select: { artworkKey: true } }))?.artworkKey).toBe(stored.body.artworkKey);
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects event artwork remote URLs and traversal references', async () => {
    const remote = await adminAgent.post('/api/events').set('x-csrf-token', adminCsrf).send(eventPayload(`Banner invalid ${suffix}`, 'https://remote.invalid/banner.webp'));
    expect(remote.status).toBe(400);
    const traversal = await adminAgent.post('/api/events').set('x-csrf-token', adminCsrf).send(eventPayload(`Banner traversal ${suffix}`, '/assets/../../private.webp'));
    expect(traversal.status).toBe(400);
  });

  it('handles concurrent replacements without losing the final referenced image', async () => {
    const event = await createEvent(`Banner concurrency ${suffix}`);
    const [first, second] = await Promise.all([upload(), upload()]);
    const results = await Promise.all([
      replaceBanner(event.id, first.body.artworkKey),
      replaceBanner(event.id, second.body.artworkKey),
    ]);
    expect(results.map((result) => result.status)).toEqual([200, 200]);
    const saved = await db.event.findUniqueOrThrow({ where: { id: event.id }, select: { artworkKey: true } });
    const key = storageKeyForArtworkReference(saved.artworkKey);
    expect(key).toBeTruthy();
    expect(await eventBannerStorage.size(key!)).toBeGreaterThan(0);
    expect((await request(app).get(saved.artworkKey!)).status).toBe(200);
  });

  it('keeps banner storage through archive and blocks destructive deletion with registration history', async () => {
    const stored = await upload();
    const event = await createEvent(`Banner archive ${suffix}`, stored.body.artworkKey);
    const college = await db.college.findFirstOrThrow({ select: { id: true } });
    await db.registration.create({
      data: {
        reference: `BANNER-${suffix}`,
        eventId: event.id,
        eventNameSnapshot: `Banner archive ${suffix}`,
        collegeId: college.id,
        applicantName: 'Isolated Banner Test',
        applicantEmail: `banner-registration-${suffix}@example.test`,
        phone: '9999999999',
        pricingMode: 'individual',
      },
    });
    expect((await adminAgent.delete(`/api/events/${event.id}`).set('x-csrf-token', adminCsrf)).status).toBe(409);
    const archived = await adminAgent.post(`/api/events/${event.id}/archive`).set('x-csrf-token', adminCsrf).send({});
    expect(archived.status).toBe(200);
    expect(await eventBannerStorage.size(storageKeyForArtworkReference(stored.body.artworkKey)!)).toBeGreaterThan(0);
  });

  it('removes an unreferenced dynamic banner only after a non-transactional event is deleted', async () => {
    const stored = await upload();
    const event = await createEvent(`Banner delete ${suffix}`, stored.body.artworkKey);
    expect((await adminAgent.delete(`/api/events/${event.id}`).set('x-csrf-token', adminCsrf)).status).toBe(204);
    expect(await eventBannerStorage.size(storageKeyForArtworkReference(stored.body.artworkKey)!)).toBeUndefined();
  });
});
