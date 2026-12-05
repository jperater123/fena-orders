BEGIN;

CREATE TYPE "NotificationType" AS ENUM ('ORDER_CONFIRMATION');
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED');

ALTER TABLE "Notification"
    ADD COLUMN "type" "NotificationType" NOT NULL DEFAULT 'ORDER_CONFIRMATION',
    ADD COLUMN "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "lastAttemptAt" TIMESTAMP(3),
    ADD COLUMN "nextAttemptAt" TIMESTAMP(3),
    ADD COLUMN "lastError" TEXT,
    ADD COLUMN "claimedAt" TIMESTAMP(3),
    ADD COLUMN "claimToken" TEXT,
    ADD COLUMN "sentAt" TIMESTAMP(3),
    ADD COLUMN "updatedAt" TIMESTAMP(3);

-- Existing confirmation jobs are already waiting and can be picked up immediately.
UPDATE "Notification"
    SET "nextAttemptAt" = "createdAt", "updatedAt" = "createdAt";

ALTER TABLE "Notification"
    ALTER COLUMN "nextAttemptAt" SET DEFAULT CURRENT_TIMESTAMP,
    ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP,
    ALTER COLUMN "updatedAt" SET NOT NULL,
    ADD CONSTRAINT "Notification_attemptCount_check" CHECK ("attemptCount" >= 0),
    ADD CONSTRAINT "Notification_state_check" CHECK (
        ("status" = 'PROCESSING') = ("claimedAt" IS NOT NULL)
        AND ("claimedAt" IS NULL) = ("claimToken" IS NULL)
        AND ("status" <> 'PENDING' OR "nextAttemptAt" IS NOT NULL)
        AND ("status" = 'SENT') = ("sentAt" IS NOT NULL)
    );

CREATE INDEX "Notification_status_nextAttemptAt_idx"
    ON "Notification"("status", "nextAttemptAt");

CREATE INDEX "Notification_status_claimedAt_idx"
    ON "Notification"("status", "claimedAt");

COMMIT;
