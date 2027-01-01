ALTER TABLE "PortalSettings"
  ADD COLUMN "venue" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "registrationOpensAt" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "registrationClosesAt" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "paymentInstructions" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "globalRegistrationOpen" BOOLEAN NOT NULL DEFAULT true;
