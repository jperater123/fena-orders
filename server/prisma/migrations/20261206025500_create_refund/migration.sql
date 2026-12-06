BEGIN;

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "Refund" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" "OrderCurrency" NOT NULL,
    "status" "RefundStatus" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Refund_paymentId_idx" ON "Refund"("paymentId");

-- CreateIndex
CREATE INDEX "Refund_orderId_createdAt_idx" ON "Refund"("orderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_orderId_idempotencyKey_key" ON "Refund"("orderId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_id_orderId_amountMinor_currency_key" ON "Payment"("id", "orderId", "amountMinor", "currency");

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_orderId_amountMinor_currency_fkey" FOREIGN KEY ("paymentId", "orderId", "amountMinor", "currency") REFERENCES "Payment"("id", "orderId", "amountMinor", "currency") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX "Refund_orderId_success_key"
    ON "Refund"("orderId") WHERE "status" = 'SUCCEEDED';

ALTER TABLE "Refund"
    ADD CONSTRAINT "Refund_processedAt_check" CHECK ("processedAt" >= "createdAt");

COMMIT;
