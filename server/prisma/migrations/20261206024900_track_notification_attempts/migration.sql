BEGIN;

-- CreateEnum
CREATE TYPE "NotificationAttemptStatus" AS ENUM ('PROCESSING', 'SENT', 'FAILED', 'CLAIM_EXPIRED');

-- CreateTable
CREATE TABLE "NotificationAttempt" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "NotificationAttemptStatus" NOT NULL DEFAULT 'PROCESSING',
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "NotificationAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NotificationAttempt_notificationId_number_key" ON "NotificationAttempt"("notificationId", "number");

-- AddForeignKey
ALTER TABLE "NotificationAttempt" ADD CONSTRAINT "NotificationAttempt_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NotificationAttempt"
    ADD CONSTRAINT "NotificationAttempt_number_check" CHECK ("number" > 0),
    ADD CONSTRAINT "NotificationAttempt_finishedAt_check"
        CHECK (("status" = 'PROCESSING') = ("finishedAt" IS NULL));

COMMIT;
