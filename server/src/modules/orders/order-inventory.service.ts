import { Prisma, type Product } from "@prisma/client";
import { normalizeOrderItems } from "./order-items";
import { paymentDeadlinePassed } from "./order-lifecycle";

type ProductStock = Pick<Product, "id" | "inStock" | "allowSellingWhenOutOfStock">;

export function getStockHold(product: Omit<ProductStock, "id">, quantity: number) {
  const availableQuantity = Math.max(0, product.inStock);
  if (quantity > availableQuantity && !product.allowSellingWhenOutOfStock) {
    return { status: "insufficient-stock", availableQuantity } as const;
  }
  return { status: "available", reservedQuantity: Math.min(quantity, availableQuantity) } as const;
}

export async function planOrderStock(
  transaction: Prisma.TransactionClient,
  input: unknown,
  lockProducts = false
) {
  const request = normalizeOrderItems(input);
  if (request.status === "invalid-items") {
    return request;
  }

  const productIds = request.items.map(({ productId }) => productId);

  // When holding stock, lock products in a consistent order across checkouts.
  const products = await transaction.$queryRaw<ProductStock[]>`
    SELECT "id", "inStock", "allowSellingWhenOutOfStock"
    FROM "Product"
    WHERE "id" IN (${Prisma.join(productIds)})
    ORDER BY "id"
    ${lockProducts ? Prisma.sql`FOR UPDATE` : Prisma.empty}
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

    const hold = getStockHold(product, quantity);
    if (hold.status === "insufficient-stock") {
      return { ...hold, productId } as const;
    }

    reservations.push({
      productId,
      quantity,
      reservedQuantity: hold.reservedQuantity,
    });
  }

  return { status: "available", items: reservations } as const;
}

// The caller must save the returned lines in this same transaction.
export async function reserveOrderStock(
  transaction: Prisma.TransactionClient,
  input: unknown
) {
  const plan = await planOrderStock(transaction, input, true);
  if (plan.status !== "available") {
    return plan;
  }

  for (const { productId, reservedQuantity } of plan.items) {
    if (reservedQuantity > 0) {
      await transaction.product.update({
        where: { id: productId },
        data: { inStock: { decrement: reservedQuantity } },
      });
    }
  }

  return { status: "reserved", items: plan.items } as const;
}

// A successful payment keeps the deduction already made by reserveOrderStock.
export async function settleOrderStock(
  transaction: Prisma.TransactionClient,
  orderId: string,
  outcome: "PAID" | "EXPIRED"
) {
  const [order] = await transaction.$queryRaw<Array<{ expiresAt: Date }>>`
    SELECT "expiresAt"
    FROM "Order"
    WHERE "id" = ${orderId} AND "status" = 'PENDING_PAYMENT'
    FOR UPDATE
    ${outcome === "EXPIRED" ? Prisma.sql`SKIP LOCKED` : Prisma.empty}
  `;
  if (!order) {
    return false;
  }

  // Read the database clock after acquiring the lock, since another request can delay it.
  const [{ now }] = await transaction.$queryRaw<Array<{ now: Date }>>`
    SELECT clock_timestamp() AS "now"
  `;
  const isOverdue = paymentDeadlinePassed(order.expiresAt, now);

  if (outcome === "PAID") {
    if (isOverdue) return false;
    await transaction.order.update({
      where: { id: orderId },
      data: { status: "PAID", paidAt: now },
    });
    return true;
  }

  if (!isOverdue) return false;
  await transaction.order.update({
    where: { id: orderId },
    data: { status: "EXPIRED", expiredAt: now },
  });

  // Match the database's product lock ordering used by reservation.
  const reservations = await transaction.orderItem.groupBy({
    by: ["productId"],
    where: { orderId, reservedQuantity: { gt: 0 } },
    _sum: { reservedQuantity: true },
    orderBy: { productId: "asc" },
  });
  for (const reservation of reservations) {
    await transaction.product.update({
      where: { id: reservation.productId },
      data: { inStock: { increment: reservation._sum.reservedQuantity ?? 0 } },
    });
  }

  return true;
}
