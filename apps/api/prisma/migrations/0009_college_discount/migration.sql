-- Additive only: existing pricing snapshots and event configuration are untouched.
CREATE TABLE "CollegeStudent" ("barcode" TEXT NOT NULL, CONSTRAINT "CollegeStudent_pkey" PRIMARY KEY ("barcode"));
ALTER TABLE "Registration" ADD COLUMN "verifiedParticipantCount" INTEGER;
CREATE TABLE "DiscountedRegistration" (
  "eventId" TEXT NOT NULL, "barcode" TEXT NOT NULL, "registrationId" TEXT NOT NULL,
  CONSTRAINT "DiscountedRegistration_pkey" PRIMARY KEY ("eventId", "barcode"),
  CONSTRAINT "DiscountedRegistration_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DiscountedRegistration_barcode_fkey" FOREIGN KEY ("barcode") REFERENCES "CollegeStudent"("barcode") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DiscountedRegistration_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "DiscountedRegistration_registrationId_idx" ON "DiscountedRegistration"("registrationId");
