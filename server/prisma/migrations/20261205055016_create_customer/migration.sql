-- CreateEnum
CREATE TYPE "DeliveryCountry" AS ENUM ('GB', 'IE');

-- CreateEnum
CREATE TYPE "OrderCurrency" AS ENUM ('GBP', 'EUR');

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "deliveryCountry" "DeliveryCountry" NOT NULL,
    "orderCurrency" "OrderCurrency" NOT NULL,
    "completedOrdersCount" INTEGER NOT NULL DEFAULT 0,
    "abandonedOrdersCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Customer_email_key" ON "Customer"("email");
