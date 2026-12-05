BEGIN;

ALTER TABLE "OrderItem"
    ADD COLUMN "reservedQuantity" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "OrderItem"
    ADD CONSTRAINT "OrderItem_reservedQuantity_check"
    CHECK ("reservedQuantity" BETWEEN 0 AND "quantity");

COMMIT;
