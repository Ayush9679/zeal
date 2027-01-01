ALTER TABLE "EmailWebhookEvent" ADD COLUMN "idempotencyKey" TEXT;
CREATE INDEX "EmailWebhookEvent_idempotencyKey_idx" ON "EmailWebhookEvent"("idempotencyKey");
