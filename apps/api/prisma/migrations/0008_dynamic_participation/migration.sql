-- Additive migration: preserve existing event and registration rows and snapshots.
CREATE TYPE "ParticipationType" AS ENUM ('individual', 'group', 'individual_and_group');

ALTER TABLE "Event"
  ADD COLUMN "participationType" "ParticipationType" NOT NULL DEFAULT 'individual';

ALTER TABLE "Registration"
  ADD COLUMN "participationMode" "PricingMode",
  ADD COLUMN "participantCount" INTEGER,
  ADD COLUMN "participantDetails" JSONB;

-- Existing team priced events remain team priced; their participation remains group.
UPDATE "Event" SET "participationType" = 'group' WHERE "pricingMode" = 'team';
