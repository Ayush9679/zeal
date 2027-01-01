ALTER TABLE "Event" ADD COLUMN "displayPrice" TEXT;

DO $$
DECLARE duplicate_report TEXT;
BEGIN
  SELECT string_agg(format('%s: %s', normalized_utr, refs), E'\n') INTO duplicate_report
  FROM (
    SELECT lower(btrim("utr")) AS normalized_utr,
           string_agg("reference", ', ' ORDER BY "reference") AS refs
    FROM "Registration"
    WHERE "utr" IS NOT NULL AND btrim("utr") <> ''
    GROUP BY lower(btrim("utr"))
    HAVING count(*) > 1
  ) duplicates;
  IF duplicate_report IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot add normalized UTR uniqueness: legacy duplicate groups require manual reconciliation (normalized UTR: references): %', duplicate_report;
  END IF;
END $$;

CREATE UNIQUE INDEX "Registration_utr_normalized_key"
  ON "Registration" (lower(btrim("utr")))
  WHERE "utr" IS NOT NULL AND btrim("utr") <> '';

-- Rollback: DROP INDEX "Registration_utr_normalized_key"; ALTER TABLE "Event" DROP COLUMN "displayPrice";
