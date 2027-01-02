ALTER TABLE "Registration"
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "idempotencyRequestHash" TEXT;

CREATE UNIQUE INDEX "Registration_idempotencyKey_key"
  ON "Registration"("idempotencyKey");
