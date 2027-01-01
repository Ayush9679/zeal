CREATE TYPE "EmailDeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'RETRY_WAIT', 'SENT', 'UNKNOWN', 'DEAD_LETTER', 'SUPPRESSED');

ALTER TABLE "Event"
  ADD COLUMN "cancelled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "scheduleVersion" INTEGER NOT NULL DEFAULT 1;


ALTER TABLE "OutboxEmail"
  ADD COLUMN "templateId" TEXT NOT NULL DEFAULT 'registration_received',
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "registrationId" TEXT,
  ADD COLUMN "eventId" TEXT,
  ADD COLUMN "scheduleVersion" INTEGER,
  ADD COLUMN "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "deliveryStatus" TEXT NOT NULL DEFAULT 'queued',
  ADD COLUMN "selectedProvider" TEXT,
  ADD COLUMN "providerMessageId" TEXT,
  ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 6,
  ADD COLUMN "redriveCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "maxRedrives" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN "deliveredAt" TIMESTAMP(3),
  ADD COLUMN "failedAt" TIMESTAMP(3),
  ADD COLUMN "lastError" TEXT,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "OutboxEmail" SET
  "idempotencyKey" = 'legacy:' || "id",
  "templateId" = CASE WHEN "kind" = 'application.submitted' THEN 'registration_received' ELSE "kind" END;
ALTER TABLE "OutboxEmail" ALTER COLUMN "idempotencyKey" SET NOT NULL;

UPDATE "OutboxEmail" o SET
  "registrationId" = r.id,
  "eventId" = r."eventId",
  "payload" = o.payload || jsonb_build_object(
    'studentName', r."applicantName",
    'eventName', r."eventNameSnapshot",
    'registrationReference', r.reference,
    'registrationDate', r."submittedAt",
    'status', r.status
  ),
  "status" = CASE WHEN o."sentAt" IS NOT NULL THEN 'SENT'::"EmailDeliveryStatus" ELSE o."status" END
FROM "Registration" r
WHERE o.kind='application.submitted' AND o.payload->>'reference'=r.reference;
CREATE UNIQUE INDEX "OutboxEmail_idempotencyKey_key" ON "OutboxEmail"("idempotencyKey");
CREATE INDEX "OutboxEmail_status_nextAttempt_idx" ON "OutboxEmail"("status", "nextAttempt");
CREATE INDEX "OutboxEmail_registrationId_kind_idx" ON "OutboxEmail"("registrationId", "kind");
CREATE INDEX "OutboxEmail_eventId_scheduleVersion_kind_idx" ON "OutboxEmail"("eventId", "scheduleVersion", "kind");

ALTER TABLE "OutboxEmail" ADD CONSTRAINT "OutboxEmail_registrationId_fkey"
  FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OutboxEmail" ADD CONSTRAINT "OutboxEmail_eventId_fkey"
  FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "EmailDeliveryAttempt" (
  "id" TEXT NOT NULL,
  "outboxEmailId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "result" TEXT NOT NULL,
  "providerMessageId" TEXT,
  "errorCategory" TEXT,
  "sanitizedError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailDeliveryAttempt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EmailDeliveryAttempt_outboxEmailId_attemptNumber_key" ON "EmailDeliveryAttempt"("outboxEmailId", "attemptNumber");
CREATE INDEX "EmailDeliveryAttempt_outboxEmailId_createdAt_idx" ON "EmailDeliveryAttempt"("outboxEmailId", "createdAt");
ALTER TABLE "EmailDeliveryAttempt" ADD CONSTRAINT "EmailDeliveryAttempt_outboxEmailId_fkey"
  FOREIGN KEY ("outboxEmailId") REFERENCES "OutboxEmail"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SuppressedEmail" (
  "email" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "provider" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SuppressedEmail_pkey" PRIMARY KEY ("email")
);

CREATE TABLE "EmailWebhookEvent" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "providerMessageId" TEXT,
  "eventType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailWebhookEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EmailWebhookEvent_provider_providerEventId_key" ON "EmailWebhookEvent"("provider", "providerEventId");
CREATE INDEX "EmailWebhookEvent_providerMessageId_idx" ON "EmailWebhookEvent"("providerMessageId");

CREATE TABLE "EventScheduleChange" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "changeType" TEXT NOT NULL,
  "previous" JSONB NOT NULL,
  "current" JSONB NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EventScheduleChange_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EventScheduleChange_eventId_version_key" ON "EventScheduleChange"("eventId", "version");
ALTER TABLE "EventScheduleChange" ADD CONSTRAINT "EventScheduleChange_eventId_fkey"
  FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rollback: drop EventScheduleChange, EmailWebhookEvent, SuppressedEmail, EmailDeliveryAttempt; remove OutboxEmail FK/indexes/columns; drop Event schedule columns and EmailDeliveryStatus.
CREATE TABLE "EmailProviderHealth" (
  "provider" TEXT NOT NULL,
  "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
  "openUntil" TIMESTAMP(3),
  "lastErrorCategory" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailProviderHealth_pkey" PRIMARY KEY ("provider")
);
