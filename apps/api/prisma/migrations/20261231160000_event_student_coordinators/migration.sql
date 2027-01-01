CREATE TABLE "EventStudentCoordinator" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneRaw" TEXT NOT NULL,
    "phoneNormalized" TEXT,
    "contactStatus" TEXT NOT NULL DEFAULT 'verified',
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EventStudentCoordinator_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EventStudentCoordinator_eventId_name_phoneRaw_key"
    ON "EventStudentCoordinator"("eventId", "name", "phoneRaw");
CREATE INDEX "EventStudentCoordinator_eventId_displayOrder_idx"
    ON "EventStudentCoordinator"("eventId", "displayOrder");
ALTER TABLE "EventStudentCoordinator"
    ADD CONSTRAINT "EventStudentCoordinator_eventId_fkey"
    FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
