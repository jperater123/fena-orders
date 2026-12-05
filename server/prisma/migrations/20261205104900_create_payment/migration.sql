BEGIN;

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('SUCCEEDED', 'FAILED', 'EXPIRED', 'REFUNDED');

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" "OrderCurrency" NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "idempotencyKey" TEXT,
    "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "capturedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Payment_orderId_attemptedAt_idx" ON "Payment"("orderId", "attemptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_orderId_idempotencyKey_key" ON "Payment"("orderId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A refunded payment still represents the order's original capture.
CREATE UNIQUE INDEX "Payment_orderId_capture_key"
    ON "Payment"("orderId")
    WHERE "status" IN ('SUCCEEDED', 'REFUNDED');

ALTER TABLE "Payment"
    ADD CONSTRAINT "Payment_amountMinor_check" CHECK ("amountMinor" >= 0),
    ADD CONSTRAINT "Payment_capture_check" CHECK (
        ("status" IN ('SUCCEEDED', 'REFUNDED')) = ("capturedAt" IS NOT NULL)
        AND ("capturedAt" IS NULL OR "capturedAt" >= "attemptedAt")
    );

COMMIT;
