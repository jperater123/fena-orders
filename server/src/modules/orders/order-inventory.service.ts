import { Prisma, type Product } from "@prisma/client";
import { normalizeOrderItems } from "./order-items";

type ProductStock = Pick<Product, "id" | "inStock" | "allowSellingWhenOutOfStock">;

// The caller must save the returned lines in this same transaction.
export async function reserveOrderStock(
  transaction: Prisma.TransactionClient,
  input: unknown
) {
  const request = normalizeOrderItems(input);
  if (request.status === "invalid-items") {
    return request;
  }

  const productIds = request.items.map(({ productId }) => productId);

  // Lock products in a consistent order so overlapping checkouts can wait safely.
  const products = await transaction.$queryRaw<ProductStock[]>`
    SELECT "id", "inStock", "allowSellingWhenOutOfStock"
    FROM "Product"
    WHERE "id" IN (${Prisma.join(productIds)})
    ORDER BY "id"
    FOR UPDATE
  `;
  const stockByProductId = new Map(products.map((product) => [product.id, product]));
  const reservations: Array<{
    productId: string;
    quantity: number;
    reservedQuantity: number;
  }> = [];

  for (const { productId, quantity } of request.items) {
    const product = stockByProductId.get(productId);
    if (!product) {
      return { status: "product-not-found", productId } as const;
    }

    const availableQuantity = Math.max(0, product.inStock);
    if (quantity > availableQuantity && !product.allowSellingWhenOutOfStock) {
      return { status: "insufficient-stock", productId, availableQuantity } as const;
    }

    reservations.push({
      productId,
      quantity,
      reservedQuantity: Math.min(quantity, availableQuantity),
    });
  }

  for (const { productId, reservedQuantity } of reservations) {
    if (reservedQuantity > 0) {
      await transaction.product.update({
        where: { id: productId },
        data: { inStock: { decrement: reservedQuantity } },
      });
    }
  }

  return { status: "reserved", items: reservations } as const;
}
