import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { randomBytes } from 'node:crypto';
import { env } from './config/env.js';
import { getPrisma } from './config/database.js';
import { requireAuth, requireRole } from './auth.js';
import { UserRole } from './generated/prisma/client.js';
import { registrationAvailability, validRegistrationWindow } from './registrationAvailability.js';
import { streamStudentListPdf } from './studentListPdf.js';
import { registrationsByEvent } from './overviewCounts.js';
import { registrationExportScope, registrationWorkbook } from './registrationExport.js';
import { paymentStorage } from './paymentStorage.js';
import {
    artworkReferenceForKey,
    eventBannerStorage,
    isBundledArtworkReference,
    storageKeyForArtworkReference,
} from './eventBannerStorage.js';
import { DUPLICATE_UTR_MESSAGE, normalizeUtr } from './utr.js';
import { findExistingRegistrationAttempt, hashIdempotencyKey, hashRegistrationRequest } from './registrationIdempotency.js';
import { enqueueStudentEmail, enqueueStudentEmails, registrationStatusNotification, reminderAt, schedulePayload, type StudentEmail } from './emailOutbox.js';
/* The generated Prisma input unions are intentionally narrowed at runtime by Zod before these route payloads are passed to Prisma. */
const eventTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/, 'Use a valid Asia/Kolkata event time.').or(z.literal('')).nullable().optional().transform((value) => value === '' ? null : value);
function publicRegistration<T extends { idempotencyKey?: string | null; idempotencyRequestHash?: string | null }>(registration: T) {
    const publicFields = { ...registration };
    delete publicFields.idempotencyKey;
    delete publicFields.idempotencyRequestHash;
    return publicFields;
}
export const eventBaseSchema = z.object({
    name: z.string().trim().min(2), festivalName: z.string().trim().min(2), departmentId: z.string().min(1),
    category: z.enum(['technical', 'cultural', 'general']), description: z.string(),
    rules: z.array(z.string()), feePaise: z.number().int().nonnegative().nullable(), displayPrice: z.string().trim().max(120).nullable().optional(),
    pricingMode: z.enum(['individual', 'team']), participationType: z.enum(['individual', 'group', 'individual_and_group']), minTeamSize: z.number().int().min(1), maxTeamSize: z.number().int().min(1),
    eventDate: z.coerce.date().nullable().optional(), startTime: eventTimeSchema, endTime: eventTimeSchema, venue: z.string(), artworkKey: z.string().max(300).nullable().optional().refine((value) => value == null || isBundledArtworkReference(value) || storageKeyForArtworkReference(value) !== undefined, 'Choose a bundled artwork path or an uploaded event banner.'), registrationOpen: z.boolean(), published: z.boolean(), cancelled: z.boolean().optional(), coordinatorIds: z.array(z.string()),
});
export const eventSchema = eventBaseSchema.extend({
    description: eventBaseSchema.shape.description.default(''),
    rules: eventBaseSchema.shape.rules.default([]),
    pricingMode: eventBaseSchema.shape.pricingMode.default('individual'),
    participationType: eventBaseSchema.shape.participationType.default('individual'),
    minTeamSize: eventBaseSchema.shape.minTeamSize.default(1),
    maxTeamSize: eventBaseSchema.shape.maxTeamSize.default(1),
    venue: eventBaseSchema.shape.venue.default(''),
    registrationOpen: eventBaseSchema.shape.registrationOpen.default(true),
    published: eventBaseSchema.shape.published.default(false),
    coordinatorIds: eventBaseSchema.shape.coordinatorIds.default([]),
}).superRefine((value, context) => {
    if (value.participationType !== 'individual' && (value.minTeamSize < 2 || value.maxTeamSize < value.minTeamSize)) context.addIssue({ code: 'custom', path: ['minTeamSize'], message: 'Group size must start at 2 and maximum must be at least minimum.' });
    if (value.participationType === 'individual_and_group' && value.pricingMode === 'team') context.addIssue({ code: 'custom', path: ['pricingMode'], message: 'Individual + Group events must use per-student pricing so individual registration has a clear fee.' });
    if (value.startTime && value.endTime) {
        const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
        if (minutes(value.endTime) <= minutes(value.startTime)) context.addIssue({ code: 'custom', path: ['endTime'], message: 'Event end time must be after the start time.' });
    }
});
export const eventUpdateSchema = eventBaseSchema.partial().extend({ notifyRegistrants: z.boolean().optional(), criticalUpdateNote: z.string().trim().max(1000).optional() });
const participantSchema = z.object({ fullName: z.string().trim().min(2), email: z.email(), phone: z.string().regex(/^\+?[0-9]{10,15}$/), collegeId: z.string().min(1), otherCollegeName: z.string().trim().min(1).max(200).optional(), course: z.string().trim().optional(), branch: z.string().trim().optional(), year: z.string().trim().optional(), mangalmayId: z.string().trim().optional() }).strict();
export const registrationSchema = z.object({ fullName: z.string().trim().min(2), email: z.email(), phone: z.string().regex(/^\+?[0-9]{10,15}$/), collegeId: z.string().min(1), otherCollegeName: z.string().trim().min(1).max(200).optional(), eventId: z.string().min(1), participationMode: z.enum(['individual', 'team']).default('individual'), participantCount: z.coerce.number().int().min(1).default(1), participantDetails: z.array(participantSchema).default([]), teamName: z.string().trim().optional(), mangalmayId: z.string().trim().optional(), utr: z.string().optional().transform(normalizeUtr) }).strict();
const userSchema = z.object({ fullName: z.string().trim().min(2), email: z.email(), initialPassword: z.string().min(8), role: z.enum(['HOD', 'OPERATOR']), departmentIds: z.array(z.string()).default([]) });
export const paymentDecisionSchema = z.object({ decision: z.enum(['approved', 'rejected']), rejectionReason: z.string().trim().max(500).optional() }).strict();
const settingsSchema = z.object({ festivalName: z.string().trim().min(2).optional(), edition: z.string().trim().min(1).optional(), upiId: z.string().optional(), paymentInstructions: z.string().optional(), qrStorageKey: z.string().optional(), contactEmail: z.string().optional(), contactPhone: z.string().optional(), startsOn: z.string().optional(), endsOn: z.string().optional(), timezone: z.literal('Asia/Kolkata').optional(), venue: z.string().optional(), registrationOpensAt: z.string().optional(), registrationClosesAt: z.string().optional(), globalRegistrationOpen: z.boolean().optional(), heroAsset: z.string().optional(), logoAsset: z.string().optional(), adminName: z.string().optional(), adminEmail: z.string().optional() }).superRefine((value, context) => {
    const opens = value.registrationOpensAt ?? '';
    const closes = value.registrationClosesAt ?? '';
    if (!validRegistrationWindow(opens, closes))
        context.addIssue({ code: 'custom', path: ['registrationClosesAt'], message: 'Use valid Asia/Kolkata date and time values, and set closing after opening.' });
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.MAX_UPLOAD_SIZE }, fileFilter: (_req, file, callback) => ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype) ? callback(null, true) : callback(Object.assign(new Error('Payment proof must be a PNG, JPEG, or WebP image'), { status: 400 })) });
const eventBannerUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: env.EVENT_BANNER_MAX_SIZE, files: 1, fields: 0, parts: 1 },
});
const bannerUploadRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many banner uploads. Try again later.' },
});
const bannerFilenamePattern = /^[a-f0-9]{32}\.webp$/;

async function requireStoredBanner(artworkKey: string | null | undefined) {
    const key = storageKeyForArtworkReference(artworkKey);
    if (!key) return;
    if ((await eventBannerStorage.size(key)) === undefined)
        throw Object.assign(new Error('Uploaded event banner is no longer available'), { status: 409 });
}

async function removeBannerWhenUnused(artworkKey: string | null | undefined) {
    const key = storageKeyForArtworkReference(artworkKey);
    if (!key) return;
    const stillReferenced = await getPrisma().event.count({ where: { artworkKey } });
    if (stillReferenced === 0) await eventBannerStorage.remove(key);
}
function reference() { return `Z20-${randomBytes(9).toString('hex').toUpperCase()}`; }
function csrf(request: Request, response: Response, next: NextFunction) { if (['GET', 'HEAD', 'OPTIONS'].includes(request.method))
    return next(); const token = request.get('x-csrf-token'); if (!token || token !== request.session.csrfToken)
    return response.status(403).json({ error: 'CSRF token required' }); return next(); }
export function paise(eventFee: number | null, verified: boolean) { if (eventFee === null)
    return { originalFeePaise: null, discountPaise: null, payablePaise: null }; const discountPaise = verified ? Math.round(eventFee / 2) : 0; return { originalFeePaise: eventFee, discountPaise, payablePaise: eventFee - discountPaise }; }
export function registrationPrice(eventFee: number | null, verified: number | boolean, pricingMode: 'individual' | 'team', participantCount: number, participationType: 'individual' | 'group' | 'individual_and_group' = 'individual_and_group') {
    const verifiedCount = typeof verified === 'boolean' ? Number(verified) : verified;
    if (eventFee === null) return { originalFeePaise: null, discountPaise: null, payablePaise: null };
    const originalFeePaise = eventFee * (pricingMode === 'individual' ? participantCount : 1);
    const discountExcluded = participationType === 'individual' && pricingMode === 'individual' && eventFee === 5_000;
    const discountPaise = discountExcluded ? 0 : Math.round(eventFee / 2) * (pricingMode === 'individual' ? verifiedCount : Math.min(1, verifiedCount));
    return { originalFeePaise, discountPaise, payablePaise: originalFeePaise - discountPaise };
}
export function createApiRouter() {
    const router = Router();
    router.post('/email-webhooks/:provider', async (request, response, next) => {
        try {
            const secret = env.EMAIL_WEBHOOK_SECRET;
            const rawBody = request.rawBody;
            const supplied = request.get('x-zeal-signature') || '';
            if (!secret || !rawBody || !/^[a-f0-9]{64}$/i.test(supplied))
                return response.sendStatus(401);
            const expected = createHmac('sha256', secret).update(rawBody).digest();
            if (!timingSafeEqual(expected, Buffer.from(supplied, 'hex')))
                return response.sendStatus(401);
            const provider = z.enum(['brevo', 'resend', 'ses']).parse(request.params.provider);
            const body = z.object({ eventId: z.string().min(1), messageId: z.string().optional(), idempotencyKey: z.string().optional(), eventType: z.string().min(1) }).parse(request.body);
            const db = getPrisma();
            const saved = await db.$transaction(async (tx) => {
                const inserted = await tx.emailWebhookEvent.createMany({ data: [{ provider, providerEventId: body.eventId, providerMessageId: body.messageId, idempotencyKey: body.idempotencyKey, eventType: body.eventType, payload: { eventType: body.eventType } }], skipDuplicates: true });
                if (!inserted.count)
                    return 'duplicate';
                if (!body.messageId && !body.idempotencyKey)
                    return 'unmatched';
                const outbox = await tx.outboxEmail.findFirst({ where: { OR: [{ selectedProvider: provider, providerMessageId: body.messageId || '__none__' }, ...(body.idempotencyKey ? [{ idempotencyKey: body.idempotencyKey }] : [])] } });
                if (!outbox)
                    return 'unmatched';
                const deliveryEvent = body.eventType.toLowerCase();
                if (['accepted', 'sent', 'delivered', 'delivery'].includes(deliveryEvent)) {
                    await tx.outboxEmail.update({ where: { id: outbox.id }, data: { status: 'SENT', deliveryStatus: ['delivered', 'delivery'].includes(deliveryEvent) ? 'delivered' : 'accepted', ...(body.messageId ? { providerMessageId: body.messageId } : {}), ...(['delivered', 'delivery'].includes(deliveryEvent) ? { deliveredAt: new Date() } : {}), sentAt: outbox.sentAt || new Date() } });
                    await tx.emailDeliveryAttempt.updateMany({ where: { outboxEmailId: outbox.id, provider, result: 'unknown' }, data: { result: 'accepted', ...(body.messageId ? { providerMessageId: body.messageId } : {}) } });
                }
                else if (['hard_bounce', 'blocked', 'complaint', 'spam'].includes(deliveryEvent)) {
                    const reason = deliveryEvent === 'complaint' || deliveryEvent === 'spam' ? 'complaint' : 'hard_bounce';
                    await tx.suppressedEmail.upsert({ where: { email: outbox.recipient }, update: { reason, provider }, create: { email: outbox.recipient, reason, provider } });
                    await tx.outboxEmail.update({ where: { id: outbox.id }, data: { deliveryStatus: reason, status: 'SUPPRESSED', lastError: reason } });
                }
                else if (['invalid', 'rejected'].includes(deliveryEvent))
                    await tx.outboxEmail.update({ where: { id: outbox.id }, data: { deliveryStatus: 'rejected', status: 'DEAD_LETTER' } });
                return 'processed';
            });
            return response.json({ ok: true, result: saved });
        }
        catch (error) {
            return next(error);
        }
    });
    router.get('/payment-proof-policy', (_request, response) => response.json({ maxBytes: env.MAX_UPLOAD_SIZE, acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] }));
    router.get('/event-banner-policy', (_request, response) => response.json({
        maxBytes: env.EVENT_BANNER_MAX_SIZE,
        acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        maxInputDimension: env.EVENT_BANNER_MAX_INPUT_DIMENSION,
        maxOutputWidth: env.EVENT_BANNER_MAX_OUTPUT_WIDTH,
        webpQuality: env.EVENT_BANNER_WEBP_QUALITY,
    }));
    router.get('/public/student-coordinators', async (_request, response, next) => { try {
        const records = await getPrisma().eventStudentCoordinator.findMany({
            where: { event: { published: true, archived: false } },
            select: { name: true, phoneNormalized: true, contactStatus: true, displayOrder: true, event: { select: { name: true, festivalName: true, department: { select: { name: true } } } } },
            orderBy: [{ event: { department: { name: 'asc' } } }, { event: { name: 'asc' } }, { displayOrder: 'asc' }],
        });
        return response.json(records.map(({ event, ...contact }) => ({
            departmentName: event.department.name,
            eventName: event.name,
            uniqueName: event.festivalName,
            coordinatorName: contact.name,
            phoneNumber: contact.phoneNormalized,
            contactStatus: contact.contactStatus,
        })));
    } catch (error) { return next(error); } });
    router.post('/registrations', (_request, response, next) => env.REGISTRATION_ENABLED ? next() : response.status(503).json({ error: 'Registration is temporarily closed while the portal is being verified' }));
    router.get('/settings/public', async (_request, response, next) => { try {
        const settings = await getPrisma().portalSettings.findUnique({ where: { id: 'main' }, select: { festivalName: true, edition: true, startsOn: true, endsOn: true, timezone: true, venue: true, registrationOpensAt: true, registrationClosesAt: true, globalRegistrationOpen: true, heroAsset: true, logoAsset: true, upiId: true, paymentInstructions: true, qrStorageKey: true, contactEmail: true, contactPhone: true } });
        return response.json(settings ?? { festivalName: 'ZEAL', edition: '25.0', startsOn: '2027-02-18', endsOn: '2027-02-19', timezone: 'Asia/Kolkata', venue: '', registrationOpensAt: '', registrationClosesAt: '', globalRegistrationOpen: true, heroAsset: '/assets/hero-stage.png', logoAsset: '/assets/mangalmay-logo.webp', upiId: '', paymentInstructions: '', qrStorageKey: null, contactEmail: null, contactPhone: null });
    }
    catch (error) {
        return next(error);
    } });
    router.post('/auth/login', async (request, response, next) => { try {
        const body = z.object({ email: z.email(), password: z.string() }).parse(request.body);
        const db = getPrisma();
        const user = await db.user.findUnique({ where: { email: body.email.toLowerCase() } });
        if (!user || user.disabled || !(await bcrypt.compare(body.password, user.passwordHash)))
            return response.status(401).json({ error: 'Invalid credentials' });
        await new Promise<void>((resolve, reject) => request.session.regenerate(error => error ? reject(error) : resolve()));
        request.session.userId = user.id;
        request.session.csrfToken = randomBytes(32).toString('hex');
        return response.json({ user: { id: user.id, fullName: user.fullName, email: user.email, role: user.role }, csrfToken: request.session.csrfToken });
    }
    catch (error) {
        return next(error);
    } });
    router.post('/auth/logout', requireAuth, csrf, (request, response) => request.session.destroy(() => response.status(204).end()));
    router.get('/auth/me', requireAuth, async (request, response, next) => { try {
        const user = await getPrisma().user.findUnique({ where: { id: request.session.userId }, select: { id: true, fullName: true, email: true, role: true, disabled: true } });
        if (!user || user.disabled)
            return response.status(401).json({ error: 'Session is no longer valid' });
        request.user = user;
        return response.json({ user, csrfToken: request.session.csrfToken });
    }
    catch (error) {
        return next(error);
    } });
    router.use(async (request, _response, next) => { if (!request.session.userId)
        return next(); try {
        const user = await getPrisma().user.findUnique({ where: { id: request.session.userId }, select: { id: true, role: true, disabled: true } });
        request.user = user ?? undefined;
        return next();
    }
    catch (error) {
        return next(error);
    } });
    router.get('/events', async (_request, response, next) => { try {
        const db = getPrisma();
        const [events, settings] = await Promise.all([db.event.findMany({ where: { published: true, archived: false }, include: { department: true, coordinators: { include: { coordinator: true } } }, orderBy: { createdAt: 'desc' } }), db.portalSettings.findUnique({ where: { id: 'main' }, select: { registrationOpensAt: true, registrationClosesAt: true, globalRegistrationOpen: true } })]);
        return response.json(events.map((event) => { const availability = registrationAvailability({ environmentEnabled: env.REGISTRATION_ENABLED, globalEnabled: settings?.globalRegistrationOpen ?? true, eventEnabled: event.registrationOpen && !event.cancelled, opensAt: settings?.registrationOpensAt, closesAt: settings?.registrationClosesAt }); return { ...event, registrationOpen: availability.open, registrationAvailabilityMessage: availability.message, registrationAvailabilityStatus: availability.status }; }));
    }
    catch (error) {
        return next(error);
    } });
    router.get('/events/:slug', async (request, response, next) => { try {
        const db = getPrisma();
        const [event, settings] = await Promise.all([db.event.findFirst({ where: { slug: request.params.slug, published: true, archived: false }, include: { department: true, coordinators: { include: { coordinator: true } } } }), db.portalSettings.findUnique({ where: { id: 'main' }, select: { registrationOpensAt: true, registrationClosesAt: true, globalRegistrationOpen: true } })]);
        if (!event)
            return response.status(404).json({ error: 'Event not found' });
        const availability = registrationAvailability({ environmentEnabled: env.REGISTRATION_ENABLED, globalEnabled: settings?.globalRegistrationOpen ?? true, eventEnabled: event.registrationOpen && !event.cancelled, opensAt: settings?.registrationOpensAt, closesAt: settings?.registrationClosesAt });
        return response.json({ ...event, registrationOpen: availability.open, registrationAvailabilityMessage: availability.message, registrationAvailabilityStatus: availability.status });
    }
    catch (error) {
        return next(error);
    } });
    router.get('/departments', async (_request, response, next) => { try {
        return response.json(await getPrisma().department.findMany({ orderBy: { name: 'asc' } }));
    }
    catch (error) {
        return next(error);
    } });
    router.get('/colleges', async (_request, response, next) => { try {
        return response.json(await getPrisma().college.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }));
    }
    catch (error) {
        return next(error);
    } });
    router.post('/student-ids/verify', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }), async (request, response, next) => { try {
        const body = z.object({ studentId: z.string().trim().min(1).max(200), collegeId: z.string().optional() }).strict().parse(request.body);
        const verified = !!(await getPrisma().collegeStudent.findUnique({ where: { barcode: body.studentId }, select: { barcode: true } }));
        return response.json({ verified });
    }
    catch (error) {
        return next(error);
    } });
    router.post('/registrations', upload.single('paymentScreenshot'), async (request, response, next) => { let uploadedStorageKey: string | undefined; let registrationCommitted = false; let idempotencyHash = ''; let requestHash = ''; try {
        const body = registrationSchema.parse({ ...request.body, participantDetails: typeof request.body.participantDetails === 'string' ? JSON.parse(request.body.participantDetails) : request.body.participantDetails });
        requestHash = hashRegistrationRequest(body, request.file);
        const providedIdempotencyKey = request.get('Idempotency-Key');
        if (providedIdempotencyKey !== undefined) {
            const parsedKey = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/).safeParse(providedIdempotencyKey);
            if (!parsedKey.success) return response.status(400).json({ error: 'The Idempotency-Key header is invalid.' });
            idempotencyHash = hashIdempotencyKey(parsedKey.data);
        } else {
            // Legacy clients cannot safely distinguish independent identical requests; keep them one-shot instead of payload-deduplicating.
            idempotencyHash = randomBytes(32).toString('hex');
        }
        const db = getPrisma();
        const alreadyCompleted = await db.registration.findUnique({ where: { idempotencyKey: idempotencyHash }, include: { college: { select: { name: true } } } });
        if (alreadyCompleted) {
            if (alreadyCompleted.idempotencyRequestHash !== requestHash) return response.status(409).json({ error: 'This idempotency key was already used for a different registration request.' });
            return response.status(200).json(publicRegistration(alreadyCompleted));
        }
        // External object storage must not hold an interactive database transaction open.
        if (request.file) uploadedStorageKey = await paymentStorage.persist(request.file.buffer, request.file.mimetype);
        const result = await db.$transaction(async (tx) => { const previous = await findExistingRegistrationAttempt(() => tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyHash}, 0)) IS NULL`, () => tx.registration.findUnique({ where: { idempotencyKey: idempotencyHash }, include: { college: { select: { name: true } } } }), requestHash); if (previous) return { registration: previous, replayed: true }; const [event, settings] = await Promise.all([tx.event.findFirst({ where: { id: body.eventId, published: true, archived: false, cancelled: false } }), tx.portalSettings.findUnique({ where: { id: 'main' } })]); if (!event)
            throw Object.assign(new Error('Event unavailable'), { status: 409 }); const availability = registrationAvailability({ environmentEnabled: env.REGISTRATION_ENABLED, globalEnabled: settings?.globalRegistrationOpen ?? true, eventEnabled: event.registrationOpen, opensAt: settings?.registrationOpensAt, closesAt: settings?.registrationClosesAt }); if (!availability.open)
            throw Object.assign(new Error(availability.message), { status: 409 });
            const groupSelected = body.participationMode === 'team';
            if ((groupSelected && event.participationType === 'individual') || (!groupSelected && event.participationType === 'group')) throw Object.assign(new Error('Selected participation mode is not available for this event'), { status: 400 });
            if (!groupSelected && body.participantCount !== 1) throw Object.assign(new Error('Individual registration must contain exactly one participant'), { status: 400 });
            if (groupSelected && !body.teamName?.trim()) throw Object.assign(new Error('Team name is required for group registration'), { status: 400 });
            const expectedCount = groupSelected ? 1 + body.participantDetails.length : 1;
            if (body.participantCount !== expectedCount) throw Object.assign(new Error('Participant count does not match the roster'), { status: 400 });
            if (groupSelected && (expectedCount < Math.max(2, event.minTeamSize) || expectedCount > event.maxTeamSize)) throw Object.assign(new Error('Participant count is outside the event group size limits'), { status: 400 });
            if (body.participantDetails.length !== expectedCount - 1) throw Object.assign(new Error('Provide details for every additional participant'), { status: 400 });
            const duplicateEmails = new Set([body.email.toLowerCase(), ...body.participantDetails.map((member) => member.email.toLowerCase())]);
            if (duplicateEmails.size !== expectedCount) throw Object.assign(new Error('Each participant must have a unique email address'), { status: 400 });
            const participantNames = [body.fullName, ...body.participantDetails.map((member) => member.fullName)].map((name) => name.trim().toLocaleLowerCase());
            if (new Set(participantNames).size !== expectedCount) throw Object.assign(new Error('Each participant must have a unique name'), { status: 400 });
            if (body.participantDetails.length) { const collegesFound = await tx.college.count({ where: { id: { in: body.participantDetails.map((member) => member.collegeId) } } }); if (collegesFound !== new Set(body.participantDetails.map((member) => member.collegeId)).size) throw Object.assign(new Error('A participant college could not be found'), { status: 400 }); }
            const college = await tx.college.findUnique({ where: { id: body.collegeId } }); if (!college)
            throw Object.assign(new Error('College not found'), { status: 400 });
            async function resolveInstitution(collegeId: string, otherName?: string) {
                if (!otherName) return collegeId;
                const selectedCollege = await tx.college.findUnique({ where: { id: collegeId }, select: { name: true } });
                if (selectedCollege?.name !== 'Others') throw Object.assign(new Error('An institution name can only be supplied for Other College / Institution'), { status: 400 });
                if (otherName.trim().toLocaleLowerCase() === 'others') throw Object.assign(new Error('Enter the actual institution name'), { status: 400 });
                const existing = await tx.college.findFirst({ where: { name: { equals: otherName, mode: 'insensitive' } }, select: { id: true } });
                return existing?.id ?? (await tx.college.upsert({ where: { name: otherName }, create: { name: otherName }, update: {}, select: { id: true } })).id;
            }
            const leaderCollegeId = await resolveInstitution(college.id, body.otherCollegeName);
            const participantColleges: string[] = [];
            for (const member of body.participantDetails) participantColleges.push(await resolveInstitution(member.collegeId, member.otherCollegeName));
            const participantCollegeNames = participantColleges.length ? await tx.college.findMany({ where: { id: { in: participantColleges } }, select: { id: true, name: true } }) : [];
            const participantCollegeNameById = new Map(participantCollegeNames.map((item) => [item.id, item.name]));
        const mangalmayCollege = await tx.college.findFirst({ where: { name: { equals: 'Mangalmay Group of Institutions', mode: 'insensitive' } }, select: { id: true } });
        if (body.mangalmayId && college.id !== mangalmayCollege?.id) throw Object.assign(new Error('College barcode verification is only available for Mangalmay students'), { status: 400 });
        if (body.participantDetails.some(member => member.mangalmayId && member.collegeId !== mangalmayCollege?.id)) throw Object.assign(new Error('College barcode verification is only available for Mangalmay students'), { status: 400 });
        const barcodes = [body.mangalmayId, ...body.participantDetails.map(member => member.mangalmayId)].filter((value): value is string => !!value);
        if (new Set(barcodes).size !== barcodes.length) throw Object.assign(new Error('Each college barcode may only be used once in a group'), { status: 400 });
        if (event.pricingMode === 'team' && body.participantDetails.some(member => member.mangalmayId)) throw Object.assign(new Error('College discounts for additional members are not available for fixed-team pricing'), { status: 400 });
        const validBarcodes = barcodes.length ? await tx.collegeStudent.count({ where: { barcode: { in: barcodes } } }) : 0;
        if (validBarcodes !== barcodes.length) throw Object.assign(new Error('A college barcode could not be verified'), { status: 400 });
        if (event.feePaise !== null && event.feePaise > 0) {
            if (!settings?.upiId?.trim() || !settings.qrStorageKey?.trim())
                throw Object.assign(new Error('Payment setup is incomplete. Registration is unavailable until the approved UPI ID and QR code are configured.'), { status: 503 });
            if (!body.utr || !request.file)
                throw Object.assign(new Error('UTR and payment screenshot are required'), { status: 400 });
        }
        if (event.feePaise === null) throw Object.assign(new Error('Event fee is not configured'), { status: 409 });
        const discountExcluded = event.participationType === 'individual' && event.pricingMode === 'individual' && event.feePaise === 5_000;
        const discountBarcodes = discountExcluded ? [] : barcodes;
        const scaledSnapshot = registrationPrice(event.feePaise, discountBarcodes.length, event.pricingMode, expectedCount, event.participationType);
        if (body.utr) {
            const matches = await tx.$queryRaw<Array<{ exists: boolean }>>`SELECT EXISTS (SELECT 1 FROM "Registration" WHERE lower(btrim("utr")) = lower(${body.utr})) AS exists`;
            if (matches[0]?.exists)
                throw Object.assign(new Error(DUPLICATE_UTR_MESSAGE), { status: 409 });
        } const storageKey = uploadedStorageKey; const registration = await tx.registration.create({ data: { reference: reference(), idempotencyKey: idempotencyHash, idempotencyRequestHash: requestHash, eventId: event.id, eventNameSnapshot: event.name, collegeId: leaderCollegeId, applicantName: body.fullName, applicantEmail: body.email.toLowerCase(), phone: body.phone, teamName: groupSelected ? body.teamName : undefined, teamMembers: groupSelected ? body.participantDetails.map((member) => member.fullName) : undefined, participantDetails: body.participantDetails.map((member, index) => ({ fullName: member.fullName, email: member.email, phone: member.phone, collegeId: participantColleges[index]!, collegeName: participantCollegeNameById.get(participantColleges[index]!), ...(member.otherCollegeName ? { otherCollegeName: member.otherCollegeName } : {}) })), verifiedParticipantCount: discountBarcodes.length, participationMode: body.participationMode, participantCount: expectedCount, idVerified: discountBarcodes.includes(body.mangalmayId || ''), pricingMode: event.pricingMode, utr: body.utr, ...scaledSnapshot, paymentProof: storageKey && request.file ? { create: { storageKey, mimeType: request.file.mimetype, sizeBytes: request.file.size, review: { create: {} } } } : undefined }, include: { college: { select: { name: true } } } }); if (discountBarcodes.length && event.feePaise > 0) {
            try { await tx.discountedRegistration.createMany({ data: discountBarcodes.map(barcode => ({ barcode, eventId: event.id, registrationId: registration.id })) }); }
            catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') throw Object.assign(new Error('A college barcode has already received a discount for this event'), { status: 409 }); throw error; }
        } await tx.auditLog.create({ data: { action: 'registration.created', entity: 'Registration', entityId: registration.id, metadata: { status: 'pending', participantCount: expectedCount, participationMode: body.participationMode } } }); await enqueueStudentEmail(tx, { kind: 'registration_received', templateId: 'registration_received', idempotencyKey: `registration:${registration.id}:received:v1`, recipient: registration.applicantEmail, registrationId: registration.id, eventId: event.id, payload: { studentName: registration.applicantName, eventName: event.name, registrationReference: registration.reference, registrationDate: registration.submittedAt.toISOString(), eventDate: event.eventDate?.toISOString().slice(0, 10), startTime: event.startTime, endTime: event.endTime, venue: event.venue, status: registration.status, teamName: registration.teamName, participantCount: registration.participantCount } }); return { registration, replayed: false }; }, { maxWait: 5000, timeout: 15000 });
        registrationCommitted = !result.replayed;
        if (result.replayed && uploadedStorageKey && paymentStorage.remove) {
            await paymentStorage.remove(uploadedStorageKey).catch(() => console.error('registration-payment-proof-cleanup-failed'));
            uploadedStorageKey = undefined;
        }
        return response.status(result.replayed ? 200 : 201).json(publicRegistration(result.registration));
    }
    catch (error) {
        if (uploadedStorageKey && !registrationCommitted && paymentStorage.remove) {
            try {
                const committed = await getPrisma().registration.findUnique({ where: { idempotencyKey: idempotencyHash }, select: { idempotencyRequestHash: true } });
                if (!committed || committed.idempotencyRequestHash !== requestHash) await paymentStorage.remove(uploadedStorageKey);
            } catch { console.error('registration-payment-proof-cleanup-deferred'); }
        }
        if (error && typeof error === 'object' && 'status' in error && error.status === 409 && error instanceof Error && error.message.includes('idempotency key was already used')) return response.status(409).json({ error: error.message });
        if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002')
            return response.status(409).json({ error: DUPLICATE_UTR_MESSAGE });
        return next(error);
    } });
    router.post('/registrations/attempt-status', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }), async (request, response, next) => { try {
        const parsedKey = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/).safeParse(request.get('Idempotency-Key'));
        if (!parsedKey.success) return response.status(400).json({ error: 'A valid Idempotency-Key header is required.' });
        const idempotencyKey = hashIdempotencyKey(parsedKey.data);
        const registration = await getPrisma().$transaction(async (tx) => {
            return findExistingRegistrationAttempt(() => tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0)) IS NULL`, () => tx.registration.findUnique({ where: { idempotencyKey }, select: { reference: true, idempotencyRequestHash: true } }));
        });
        return response.json(registration ? { status: 'completed', reference: registration.reference } : { status: 'not_found' });
    } catch (error) { return next(error); } });
    router.get('/registrations/:reference', async (request, response, next) => { try {
        const email = z.string().trim().pipe(z.email()).transform(value => value.toLowerCase()).safeParse(request.query.email);
        if (!email.success)
            return response.status(400).json({ error: 'Email verification is required' });
        const row = await getPrisma().registration.findFirst({ where: { reference: String(request.params.reference), applicantEmail: email.data }, select: { reference: true, eventId: true, eventNameSnapshot: true, applicantName: true, applicantEmail: true, college: { select: { name: true } }, participantDetails: true, status: true, rejectionReason: true, submittedAt: true, payablePaise: true, originalFeePaise: true, discountPaise: true, pricingMode: true, participationMode: true, participantCount: true, verifiedParticipantCount: true, teamName: true, idVerified: true, paymentProof: { select: { review: { select: { decision: true } } } } } });
        if (!row) return response.status(404).json({ error: 'Application not found' });
        const paymentStatus = row.paymentProof?.review?.decision ?? (row.paymentProof ? 'pending' : row.payablePaise === 0 ? 'not required' : 'no proof');
        return response.json({ ...row, paymentStatus });
    }
    catch (error) {
        return next(error);
    } });
    router.get('/event-banners/:filename', async (request, response, next) => {
        try {
            const filename = String(request.params.filename);
            if (!bannerFilenamePattern.test(filename)) return response.sendStatus(404);
            const artworkKey = artworkReferenceForKey(`event-banners/${filename}`);
            const db = getPrisma();
            let event = await db.event.findFirst({
                where: { artworkKey, published: true, archived: false, cancelled: false },
                select: { id: true },
            });
            let adminOnly = false;
            if (!event && request.session.userId) {
                const user = await db.user.findUnique({
                    where: { id: request.session.userId },
                    select: { role: true, disabled: true },
                });
                if (user?.role === UserRole.ADMIN && !user.disabled) {
                    event = await db.event.findFirst({ where: { artworkKey }, select: { id: true } });
                    adminOnly = Boolean(event);
                }
            }
            if (!event) return response.sendStatus(404);
            const key = storageKeyForArtworkReference(artworkKey)!;
            const bytes = await eventBannerStorage.read(key);
            response.setHeader('Content-Type', 'image/webp');
            response.setHeader('Content-Length', String(bytes.length));
            response.setHeader('X-Content-Type-Options', 'nosniff');
            response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            response.setHeader(
                'Cache-Control',
                adminOnly ? 'private, no-store' : 'public, max-age=31536000, immutable',
            );
            return response.send(bytes);
        } catch (error) {
            return next(error);
        }
    });
    router.use(requireAuth, csrf);
    router.post('/admin/event-banners', requireRole(UserRole.ADMIN), bannerUploadRateLimit, eventBannerUpload.single('banner'), async (request, response, next) => {
        try {
            if (!request.file) return response.status(400).json({ error: 'Choose a banner image to upload' });
            const stored = await eventBannerStorage.upload(request.file.buffer);
            return response.status(201).json({ artworkKey: stored.artworkKey, bytes: stored.bytes });
        } catch (error) {
            return next(error);
        }
    });
    router.delete('/admin/event-banners/:filename', requireRole(UserRole.ADMIN), async (request, response, next) => {
        try {
            const filename = String(request.params.filename);
            if (!bannerFilenamePattern.test(filename)) return response.sendStatus(404);
            const artworkKey = artworkReferenceForKey(`event-banners/${filename}`);
            if (await getPrisma().event.count({ where: { artworkKey } }))
                return response.status(409).json({ error: 'Banner is still used by an event' });
            await eventBannerStorage.remove(`event-banners/${filename}`);
            return response.sendStatus(204);
        } catch (error) {
            return next(error);
        }
    });
    router.get('/admin/events', requireRole(UserRole.ADMIN, UserRole.HOD, UserRole.OPERATOR), async (req, res) => {
        const db = getPrisma();
        const [ids, settings] = await Promise.all([
            db.userDepartmentAssignment.findMany({ where: { userId: req.user!.id } }),
            db.portalSettings.findUnique({ where: { id: 'main' }, select: { globalRegistrationOpen: true, registrationOpensAt: true, registrationClosesAt: true } }),
        ]);
        const events = await db.event.findMany({ where: req.user!.role === 'ADMIN' ? {} : { departmentId: { in: ids.map(a => a.departmentId) } }, include: { department: true, coordinators: { include: { coordinator: true } } } });
        res.json(events.map(event => {
            const availability = registrationAvailability({
                environmentEnabled: env.REGISTRATION_ENABLED,
                globalEnabled: settings?.globalRegistrationOpen ?? true,
                eventEnabled: event.registrationOpen && event.published && !event.archived && !event.cancelled,
                opensAt: settings?.registrationOpensAt,
                closesAt: settings?.registrationClosesAt,
            });
            return { ...event, eventRegistrationOpen: event.registrationOpen, registrationOpen: availability.open, registrationAvailabilityMessage: availability.message, registrationAvailabilityStatus: availability.status };
        }));
    });
    router.get('/admin/departments', requireRole(UserRole.ADMIN, UserRole.HOD), async (req, res) => {
        const ids = await getPrisma().userDepartmentAssignment.findMany({ where: { userId: req.user!.id } });
        res.json(await getPrisma().department.findMany({ where: req.user!.role === 'ADMIN' ? {} : { id: { in: ids.map(a => a.departmentId) } } }));
    });
    router.get('/admin/departments/:id/registrations', requireRole(UserRole.ADMIN, UserRole.HOD), async (req, res, next) => {
        try {
            const departmentId = String(req.params.id);
            const db = getPrisma();
            if (req.user!.role === UserRole.HOD) {
                const assignment = await db.userDepartmentAssignment.findUnique({ where: { userId_departmentId: { userId: req.user!.id, departmentId } } });
                if (!assignment)
                    return res.status(403).json({ error: 'Department access denied' });
            }
            const department = await db.department.findUnique({ where: { id: departmentId }, select: { id: true, name: true } });
            if (!department)
                return res.status(404).json({ error: 'Department not found' });
            const eventId = typeof req.query.eventId === 'string' ? req.query.eventId : undefined;
            if (eventId && !(await db.event.findFirst({ where: { id: eventId, departmentId }, select: { id: true } })))
                return res.status(404).json({ error: 'Event not found in department' });
            const rows = await db.registration.findMany({ where: { event: { departmentId, ...(eventId ? { id: eventId } : {}) } }, select: { reference: true, applicantName: true, applicantEmail: true, phone: true, teamName: true, teamMembers: true, participantDetails: true, participantCount: true, verifiedParticipantCount: true, participationMode: true, originalFeePaise: true, discountPaise: true, payablePaise: true, pricingMode: true, utr: true, status: true, submittedAt: true, event: { select: { id: true, name: true } }, college: { select: { name: true } } }, orderBy: { submittedAt: 'desc' } });
            const rosterCollegeIds = rows.flatMap(row => Array.isArray(row.participantDetails) ? row.participantDetails.map(person => (person as { collegeId?: unknown }).collegeId).filter((id): id is string => typeof id === 'string') : []);
            const rosterColleges = rosterCollegeIds.length ? await db.college.findMany({ where: { id: { in: [...new Set(rosterCollegeIds)] } }, select: { id: true, name: true } }) : [];
            const collegeNames = new Map(rosterColleges.map(college => [college.id, college.name]));
            const resolvedRows = rows.map(row => ({ ...row, participantDetails: Array.isArray(row.participantDetails) ? row.participantDetails.map(person => { const detail = person as Record<string, unknown>; return { ...detail, collegeName: collegeNames.get(String(detail.collegeId)) ?? detail.otherCollegeName ?? 'Unknown institution' }; }) : row.participantDetails }));
            return res.json({ department, registrations: resolvedRows });
        }
        catch (error) {
            return next(error);
        }
    });
    router.get('/admin/departments/:id/student-list.pdf', requireRole(UserRole.ADMIN, UserRole.HOD), async (req, res, next) => {
        try {
            const departmentId = String(req.params.id);
            const eventId = typeof req.query.eventId === 'string' ? req.query.eventId : '';
            if (!eventId)
                return res.status(400).json({ error: 'Select an event for export' });
            const db = getPrisma();
            if (req.user!.role === UserRole.HOD && !(await db.userDepartmentAssignment.findUnique({ where: { userId_departmentId: { userId: req.user!.id, departmentId } } })))
                return res.status(403).json({ error: 'Department access denied' });
            const event = await db.event.findFirst({ where: { id: eventId, departmentId }, select: { name: true, department: { select: { name: true } } } });
            if (!event)
                return res.status(404).json({ error: 'Event not found in department' });
            const rows = await db.registration.findMany({ where: { eventId }, select: { reference: true, applicantName: true, applicantEmail: true, phone: true, teamName: true, teamMembers: true, participantDetails: true, participantCount: true, utr: true, status: true, college: { select: { name: true } } }, orderBy: { submittedAt: 'desc' } });
            const rosterCollegeIds = rows.flatMap(row => Array.isArray(row.participantDetails) ? row.participantDetails.map(person => (person as { collegeId?: unknown }).collegeId).filter((id): id is string => typeof id === 'string') : []);
            const rosterColleges = rosterCollegeIds.length ? await db.college.findMany({ where: { id: { in: [...new Set(rosterCollegeIds)] } }, select: { id: true, name: true } }) : [];
            const collegeNames = new Map(rosterColleges.map(college => [college.id, college.name]));
            const resolvedRows = rows.map(row => ({ ...row, participantDetails: Array.isArray(row.participantDetails) ? row.participantDetails.map(person => { const detail = person as Record<string, unknown>; return { ...detail, collegeName: collegeNames.get(String(detail.collegeId)) ?? detail.otherCollegeName ?? 'Unknown institution' }; }) : row.participantDetails }));
            streamStudentListPdf(res, event.department.name, event.name, resolvedRows);
        }
        catch (error) {
            next(error);
        }
    });
    router.post('/departments', requireRole(UserRole.ADMIN), async (req, res) => {
        const data = z.object({ name: z.string().trim().min(1), coordinator: z.string().default('') }).parse(req.body);
        res.status(201).json(await getPrisma().department.create({ data }));
    });
    router.patch('/departments/:id', requireRole(UserRole.ADMIN), async (req, res) => {
        const data = z.object({ name: z.string().trim().min(1), coordinator: z.string().default('') }).parse(req.body);
        res.json(await getPrisma().department.update({ where: { id: String(req.params.id) }, data }));
    });
    router.get('/settings', requireRole(UserRole.ADMIN, UserRole.HOD, UserRole.OPERATOR), async (_request, response, next) => { try {
        return response.json(await getPrisma().portalSettings.upsert({ where: { id: 'main' }, update: {}, create: { id: 'main' } }));
    }
    catch (error) {
        return next(error);
    } });
    router.patch('/settings', requireRole(UserRole.ADMIN), async (request, response, next) => { try {
        const body = settingsSchema.parse(request.body);
        const current = await getPrisma().portalSettings.findUnique({ where: { id: 'main' }, select: { registrationOpensAt: true, registrationClosesAt: true } });
        if (!validRegistrationWindow(body.registrationOpensAt ?? current?.registrationOpensAt ?? '', body.registrationClosesAt ?? current?.registrationClosesAt ?? ''))
            return response.status(400).json({ error: 'Registration closing date and time must be after the opening date and time. Use Asia/Kolkata local time.' });
        return response.json(await getPrisma().portalSettings.upsert({ where: { id: 'main' }, update: body, create: { id: 'main', ...body } }));
    }
    catch (error) {
        return next(error);
    } });
    router.get('/admin/registrations/export.xlsx', requireRole(UserRole.ADMIN, UserRole.HOD), async (request, response, next) => {
        try {
            const db = getPrisma();
            const departmentIds = request.user!.role === UserRole.HOD
                ? (await db.userDepartmentAssignment.findMany({ where: { userId: request.user!.id }, select: { departmentId: true } })).map((assignment) => assignment.departmentId)
                : [];
            const rows = await db.registration.findMany({
                where: registrationExportScope(request.user!.role as 'ADMIN' | 'HOD', departmentIds),
                select: {
                    reference: true, applicantName: true, applicantEmail: true, phone: true,
                    eventNameSnapshot: true, utr: true, idVerified: true, pricingMode: true, rejectionReason: true,
                    submittedAt: true, status: true, originalFeePaise: true, discountPaise: true,
                    payablePaise: true, teamName: true, teamMembers: true, participantDetails: true, participantCount: true, verifiedParticipantCount: true, participationMode: true,
                    event: { select: { department: { select: { name: true } } } },
                    college: { select: { name: true } },
                    paymentProof: { select: { review: { select: { decision: true } } } },
                },
                orderBy: { submittedAt: 'desc' },
            });
            response.setHeader('Cache-Control', 'no-store');
            response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            response.setHeader('Content-Disposition', `attachment; filename="zeal-20-registrations-${new Date().toISOString().slice(0, 10)}.xlsx"`);
            return response.send(await registrationWorkbook(rows));
        }
        catch (error) {
            return next(error);
        }
    });
    router.get('/registrations', requireRole(UserRole.ADMIN, UserRole.HOD), async (request, response, next) => { try {
        const where: { event?: { departmentId: { in: string[] } } } = {};
        if (request.user?.role === UserRole.HOD) {
            const assignments = await getPrisma().userDepartmentAssignment.findMany({ where: { userId: request.user!.id }, select: { departmentId: true } });
            where.event = { departmentId: { in: assignments.map((a) => a.departmentId) } };
        }
        const rows = await getPrisma().registration.findMany({ where, include: { event: true, college: true, paymentProof: { include: { review: true } } }, orderBy: { submittedAt: 'desc' } });
        return response.json(rows.map(publicRegistration));
    }
    catch (error) {
        return next(error);
    } });
    router.get('/admin/overview', requireRole(UserRole.ADMIN, UserRole.HOD), async (request, response, next) => {
        try {
            const db = getPrisma();
            const assignments = request.user!.role === UserRole.HOD
                ? await db.userDepartmentAssignment.findMany({ where: { userId: request.user!.id }, select: { departmentId: true } })
                : [];
            const eventWhere = request.user!.role === UserRole.HOD
                ? { departmentId: { in: assignments.map((assignment) => assignment.departmentId) } }
                : {};
            const [events, registrations] = await Promise.all([
                db.event.findMany({ where: eventWhere, select: { id: true, name: true, departmentId: true, department: { select: { name: true } } } }),
                db.registration.findMany({
                    where: { event: eventWhere },
                    select: {
                        reference: true, eventId: true, eventNameSnapshot: true, applicantName: true,
                        submittedAt: true, status: true, payablePaise: true,
                        paymentProof: { select: { id: true, review: { select: { decision: true } } } },
                    },
                    orderBy: { submittedAt: 'desc' },
                }),
            ]);
            const eventById = new Map(events.map((event) => [event.id, event]));
            const collection = new Map(events.map((event) => [event.id, 0]));
            const participation = new Map(events.map((event) => [event.departmentId, { departmentId: event.departmentId, departmentName: event.department.name, registrations: 0 }]));
            let pendingReviews = 0;
            let approvedPayments = 0;
            let rejectedPayments = 0;
            const pendingPayments = [];
            for (const registration of registrations) {
                const event = eventById.get(registration.eventId);
                if (!event)
                    continue;
                participation.get(event.departmentId)!.registrations++;
                const decision = registration.paymentProof?.review?.decision;
                if (decision === 'approved') {
                    approvedPayments++;
                    collection.set(event.id, (collection.get(event.id) ?? 0) + (registration.payablePaise ?? 0));
                }
                else if (decision === 'rejected') {
                    rejectedPayments++;
                }
                else if (registration.paymentProof) {
                    pendingReviews++;
                    if (pendingPayments.length < 5)
                        pendingPayments.push({
                            reference: registration.reference, eventName: registration.eventNameSnapshot,
                            applicantName: registration.applicantName, submittedAt: registration.submittedAt,
                            payablePaise: registration.payablePaise, proofId: registration.paymentProof.id,
                        });
                }
            }
            return response.json({
                summary: { totalEvents: events.length, registrations: registrations.length, pendingReviews, approvedPayments, rejectedPayments },
                collectionByEvent: events.map((event) => ({ eventId: event.id, eventName: event.name, approvedPaise: collection.get(event.id) ?? 0 })).filter((row) => row.approvedPaise > 0),
                registrationsByEvent: registrationsByEvent(events, registrations),
                registrationsByDepartment: [...participation.values()].filter((row) => row.registrations > 0),
                recentApplications: registrations.slice(0, 5).map(({ reference, eventNameSnapshot, applicantName, submittedAt, status }) => ({ reference, eventName: eventNameSnapshot, applicantName, submittedAt, status })),
                pendingPayments,
            });
        }
        catch (error) {
            return next(error);
        }
    });
    router.post('/events', requireRole(UserRole.ADMIN), async (request, response) => {
        const { coordinatorIds, ...data } = eventSchema.parse(request.body);
        await requireStoredBanner(data.artworkKey);
        const event = await getPrisma().event.create({ data: { ...data, slug: data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), coordinators: { create: coordinatorIds.map(name => ({ coordinator: { create: { name } } })) } }, include: { coordinators: { include: { coordinator: true } } } });
        response.status(201).json(event);
    });
    router.patch('/events/:id', requireRole(UserRole.ADMIN), async (request, response, next) => {
        try {
            const partial = eventUpdateSchema.safeParse(request.body);
            if (!partial.success) {
                const details = partial.error.issues.map((issue) => `${issue.path.join('.') || 'Request'}: ${issue.message}`).join('; ');
                return response.status(400).json({ error: details });
            }
            const { coordinatorIds, notifyRegistrants, criticalUpdateNote, ...data } = partial.data;
            const result = await getPrisma().$transaction(async (tx) => {
                const before = await tx.event.findUnique({ where: { id: String(request.params.id) }, include: { coordinators: { include: { coordinator: true } } } });
                if (!before) return { kind: 'not_found' as const };
                const complete = eventSchema.safeParse({
                    ...before,
                    ...data,
                    coordinatorIds: coordinatorIds ?? before.coordinators.map(({ coordinator }) => coordinator.name),
                });
                if (!complete.success) return { kind: 'invalid' as const, error: complete.error.issues.map((issue) => `${issue.path.join('.') || 'Event'}: ${issue.message}`).join('; ') };
                if (data.artworkKey !== undefined && data.artworkKey !== before.artworkKey) {
                    await requireStoredBanner(data.artworkKey);
                }
                const scheduleFields: Array<keyof typeof data> = ['eventDate', 'startTime', 'endTime', 'venue', 'cancelled'];
                const changedFields = scheduleFields.filter((field) => field in data && JSON.stringify(data[field] ?? null) !== JSON.stringify(before[field] ?? null));
                const meaningful = changedFields.length > 0 || notifyRegistrants === true;
                const version = before.scheduleVersion + (meaningful ? 1 : 0);
                const after = await tx.event.update({ where: { id: before.id }, data: { ...data, ...(meaningful ? { scheduleVersion: version } : {}), ...(coordinatorIds ? { coordinators: { deleteMany: {}, create: coordinatorIds.map((name) => ({ coordinator: { create: { name } } })) } } : {}) }, include: { coordinators: { include: { coordinator: true } } } });
                if (!meaningful)
                    return { kind: 'saved' as const, event: after, previousArtworkKey: before.artworkKey };
                const changeType = after.cancelled ? 'cancelled' : changedFields.some((field) => field === 'eventDate' || field === 'startTime' || field === 'endTime') ? 'rescheduled' : 'important_update';
                await tx.eventScheduleChange.create({ data: { eventId: before.id, version, changeType, previous: schedulePayload(before), current: schedulePayload(after), note: criticalUpdateNote || null } });
                await tx.outboxEmail.updateMany({ where: { eventId: before.id, kind: 'event_reminder', scheduleVersion: before.scheduleVersion, status: { in: ['PENDING', 'RETRY_WAIT', 'PROCESSING'] } }, data: { status: 'SUPPRESSED', lastError: 'Event schedule changed before this reminder was sent' } });
                const registrations = await tx.registration.findMany({ where: { eventId: before.id, status: 'approved' }, select: { id: true, reference: true, applicantName: true, applicantEmail: true } });
                const reminderTime = reminderAt(after.eventDate, after.startTime);
                const notifications: StudentEmail[] = [];
                for (const registration of registrations) {
                    const kind: StudentEmail['kind'] = changeType === 'cancelled' ? 'event_cancelled' : changeType === 'rescheduled' ? 'event_rescheduled' : 'event_updated';
                    notifications.push({ kind, templateId: 'event_schedule_update', idempotencyKey: `registration:${registration.id}:event:${after.id}:schedule:${version}:update`, recipient: registration.applicantEmail, registrationId: registration.id, eventId: after.id, scheduleVersion: version, payload: { studentName: registration.applicantName, eventName: after.name, registrationReference: registration.reference, changeType, previous: schedulePayload(before), current: schedulePayload(after), instructions: criticalUpdateNote || '' } });
                    if (!after.cancelled && reminderTime) {
                        const reminderAlreadyCovered = reminderTime <= new Date();
                        notifications.push({ kind: 'event_reminder', templateId: 'event_reminder', idempotencyKey: `registration:${registration.id}:event:${after.id}:schedule:${version}:reminder`, recipient: registration.applicantEmail, registrationId: registration.id, eventId: after.id, scheduleVersion: version, payload: { studentName: registration.applicantName, registrationReference: registration.reference, ...schedulePayload(after) }, nextAttempt: reminderAlreadyCovered ? new Date() : reminderTime, status: reminderAlreadyCovered ? 'SUPPRESSED' : 'PENDING', lastError: reminderAlreadyCovered ? 'Immediate schedule update includes current details; separate reminder suppressed' : undefined });
                    }
                }
                await enqueueStudentEmails(tx, notifications);
                return { kind: 'saved' as const, event: after, previousArtworkKey: before.artworkKey };
            });
            if (result.kind === 'not_found') return response.status(404).json({ error: 'Event not found' });
            if (result.kind === 'invalid') return response.status(400).json({ error: result.error });
            if (result.previousArtworkKey !== result.event.artworkKey) {
                try {
                    await removeBannerWhenUnused(result.previousArtworkKey);
                } catch (cleanupError) {
                    console.error('Unable to remove an unused previous event banner', cleanupError);
                }
            }
            return response.json(result.event);
        }
        catch (error) {
            return next(error);
        }
    });
    router.delete('/events/:id', requireRole(UserRole.ADMIN), async (request, response, next) => { try {
        const db = getPrisma();
        const id = String(request.params.id);
        const before = await db.event.findUnique({ where: { id }, select: { artworkKey: true } });
        if (!before) return response.sendStatus(404);
        const count = await db.registration.count({ where: { eventId: id } });
        if (count)
            return response.status(409).json({ error: 'Events with registration history must be archived' });
        await db.event.delete({ where: { id } });
        try {
            await removeBannerWhenUnused(before.artworkKey);
        } catch (cleanupError) {
            console.error('Unable to remove an unused event banner after event deletion', cleanupError);
        }
        return response.status(204).end();
    }
    catch (error) {
        return next(error);
    } });
    router.post('/events/:id/archive', requireRole(UserRole.ADMIN), async (request, response, next) => { try {
        return response.json(await getPrisma().event.update({ where: { id: String(request.params.id) }, data: { archived: true, registrationOpen: false, published: false } }));
    }
    catch (error) {
        return next(error);
    } });
    router.get('/payment-proofs/:id', requireRole(UserRole.ADMIN, UserRole.HOD, UserRole.OPERATOR), async (req, res, next) => {
        try {
            const scoped = req.user!.role !== UserRole.ADMIN;
            const proof = await getPrisma().paymentProof.findFirst({ where: {
                    id: String(req.params.id),
                    ...(scoped ? { registration: { ...(req.user!.role === UserRole.OPERATOR ? { status: 'pending' } : {}), event: { department: { assignments: { some: { userId: req.user!.id } } } } } } : {}),
                } });
            if (!proof)
                return res.sendStatus(404);
            const bytes = await paymentStorage.read(proof.storageKey);
            res.setHeader('Cache-Control', 'private, no-store');
            res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            res.type(proof.mimeType);
            return res.send(bytes);
        }
        catch (error) {
            const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
            const name = error && typeof error === 'object' && 'name' in error ? error.name : undefined;
            if (code === 'ENOENT' || ['NoSuchKey', 'NotFound'].includes(String(name)))
                return res.status(404).json({ error: 'Payment proof unavailable' });
            return next(error);
        }
    });
    router.get('/payment-reviews', requireRole(UserRole.ADMIN, UserRole.OPERATOR), async (request, response, next) => { try {
        return response.json(await getPrisma().paymentReview.findMany({ where: request.user!.role === 'ADMIN' ? {} : { decision: null, paymentProof: { registration: { event: { department: { assignments: { some: { userId: request.user!.id } } } } } } }, include: { paymentProof: { include: { registration: { select: { reference: true, eventId: true, eventNameSnapshot: true, applicantName: true, utr: true, status: true, payablePaise: true, submittedAt: true } } } } } }));
    }
    catch (error) {
        return next(error);
    } });
    router.post('/payment-reviews/:id/decision', requireRole(UserRole.ADMIN), async (request, response, next) => {
        try {
            const body = paymentDecisionSchema.parse(request.body);
            const result = await getPrisma().$transaction(async (tx) => {
                const key = String(request.params.id);
                const review = await tx.paymentReview.findFirst({ where: { OR: [{ id: key }, { paymentProof: { registration: { reference: key } } }] } });
                if (!review || review.decision)
                    throw Object.assign(new Error('Payment review already decided or missing'), { status: 409 });
                const proof = await tx.paymentProof.findUnique({ where: { id: review.paymentProofId } });
                if (!proof)
                    throw Object.assign(new Error('Payment proof is missing'), { status: 409 });
                const registration = await tx.registration.findUnique({ where: { id: proof.registrationId }, include: { event: true } });
                if (!registration)
                    throw Object.assign(new Error('Registration is missing'), { status: 409 });
                const changed = await tx.paymentReview.updateMany({ where: { id: review.id, decision: null }, data: { decision: body.decision, rejectionReason: body.decision === 'rejected' ? (body.rejectionReason || null) : null, reviewerId: request.user!.id, reviewedAt: new Date() } });
                if (!changed.count)
                    throw Object.assign(new Error('Already reviewed'), { status: 409 });
                const changedStatus = registration.status !== body.decision;
                const updated = await tx.registration.update({ where: { id: registration.id }, data: { status: body.decision, ...(changedStatus ? { statusVersion: { increment: 1 } } : {}), rejectionReason: body.decision === 'rejected' ? (body.rejectionReason || null) : null } });
                await tx.auditLog.create({ data: { actorId: request.user!.id, action: body.decision === 'approved' ? 'payment.approved' : 'payment.rejected', entity: 'Registration', entityId: registration.id, metadata: { paymentReviewId: review.id, previousStatus: registration.status, resultingStatus: body.decision, rejectionReason: body.decision === 'rejected' ? (body.rejectionReason || null) : null } } });
                const notification = registrationStatusNotification({ registrationId: registration.id, eventId: registration.eventId, transitionVersion: registration.statusVersion + Number(changedStatus), previousStatus: registration.status, status: body.decision, recipient: registration.applicantEmail, studentName: registration.applicantName, eventName: registration.eventNameSnapshot, reference: registration.reference, eventDate: registration.event.eventDate?.toISOString().slice(0, 10), startTime: registration.event.startTime, endTime: registration.event.endTime, venue: registration.event.venue, rejectionReason: body.rejectionReason });
                if (notification)
                    await enqueueStudentEmail(tx, notification);
                return updated;
            });
            return response.json(publicRegistration(result));
        }
        catch (error) {
            return next(error);
        }
    });
    router.post('/admin/users', requireRole(UserRole.ADMIN), async (request, response, next) => { try {
        const body = userSchema.parse(request.body);
        const user = await getPrisma().user.create({ data: { fullName: body.fullName, email: body.email.toLowerCase(), passwordHash: await bcrypt.hash(body.initialPassword, 12), role: body.role, assignments: { create: body.departmentIds.map((departmentId) => ({ departmentId })) } }, select: { id: true, fullName: true, email: true, role: true, disabled: true } });
        return response.status(201).json(user);
    }
    catch (error) {
        return next(error);
    } });
    router.post('/admin/users/:id/disable', requireRole(UserRole.ADMIN), async (request, response, next) => { try {
        return response.json(await getPrisma().user.update({ where: { id: String(request.params.id) }, data: { disabled: true }, select: { id: true, disabled: true } }));
    }
    catch (error) {
        return next(error);
    } });
    router.post('/admin/roster/import', requireRole(UserRole.ADMIN), upload.single('csv'), async (request, response, next) => { try {
        if (!request.file)
            return response.status(400).json({ error: 'CSV file is required' });
        const text = request.file.buffer.toString('utf8');
        const rows = text.split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
        const header = rows.shift()?.split(',').map((x) => x.trim().toLowerCase());
        if (!header?.includes('collegeid') || !header.includes('studentid'))
            return response.status(400).json({ error: 'CSV must contain collegeId and studentId columns' });
        const collegeIndex = header.indexOf('collegeid');
        const studentIndex = header.indexOf('studentid');
        const db = getPrisma();
        const imported = [];
        const duplicates = [];
        for (const row of rows) {
            const parts = row.split(',');
            const collegeId = parts[collegeIndex]?.trim();
            const studentId = parts[studentIndex]?.trim();
            if (!collegeId || !studentId)
                continue;
            try {
                await db.studentRoster.create({ data: { collegeId, studentId } });
                imported.push(studentId);
            }
            catch {
                duplicates.push(studentId);
            }
        }
        return response.json({ imported: imported.length, duplicates: duplicates.length, duplicateIds: duplicates });
    }
    catch (error) {
        return next(error);
    } });
    return router;
}
