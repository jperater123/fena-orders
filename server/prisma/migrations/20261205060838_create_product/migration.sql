-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortDescription" TEXT NOT NULL,
    "inStock" INTEGER NOT NULL DEFAULT 0,
    "allowSellingWhenOutOfStock" BOOLEAN NOT NULL DEFAULT false,
    "category" "ProductCategory",
    "gbpMinor" INTEGER,
    "eurMinor" INTEGER,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);
