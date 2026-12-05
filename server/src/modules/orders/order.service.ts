import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { lookupCheckoutCustomer } from "../customers/customer.service";
import { applyOrderCoupon } from "./order-coupon.service";
import { planOrderStock, reserveOrderStock } from "./order-inventory.service";
import { calculateOrderPricing } from "./order-pricing.service";

const ORDER_EXPIRY_MS = 10 * 60 * 1000;

type OrderInput = {
  email: unknown;
  items: unknown;
  couponCode?: unknown;
};

export class OrderCreationError extends Error {
  constructor(
    readonly statusCode: 400 | 404 | 409 | 422,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

async function prepareOrder(
  transaction: Prisma.TransactionClient,
  input: OrderInput,
  holdStock: boolean
) {
  const lookup = await lookupCheckoutCustomer(input.email, transaction);
  if (lookup.status === "invalid-email") {
    throw new OrderCreationError(400, lookup.status, "Enter a valid email address.");
  }
  if (lookup.status === "customer-not-found") {
    throw new OrderCreationError(404, lookup.status, "No customer found with that email address.");
  }
  if (lookup.status === "ambiguous-email") {
    throw new OrderCreationError(409, lookup.status, "More than one customer matches that email address.");
  }
  const { customer } = lookup;

  const reservation = holdStock
    ? await reserveOrderStock(transaction, input.items)
    : await planOrderStock(transaction, input.items);
  if (reservation.status === "invalid-items") {
    throw new OrderCreationError(400, reservation.status, reservation.message);
  }
  if (reservation.status === "product-not-found") {
    throw new OrderCreationError(404, reservation.status, "A requested product was not found.");
  }
  if (reservation.status === "insufficient-stock") {
    throw new OrderCreationError(409, reservation.status, "A requested product does not have enough available stock.");
  }

  const products = await transaction.product.findMany({
    where: { id: { in: reservation.items.map(({ productId }) => productId) } },
    select: { id: true, name: true, category: true, gbpMinor: true, eurMinor: true },
  });
  const productById = new Map(products.map((product) => [product.id, product]));
  const couponItems = reservation.items.map(({ productId, quantity }) => {
    const product = productById.get(productId);
    if (!product) {
      throw new OrderCreationError(404, "product-not-found", "A requested product was not found.");
    }
    return { product, quantity };
  });

  const coupon = await applyOrderCoupon(transaction, customer.id, input.couponCode, couponItems);
  if (coupon.status !== "ready") {
    const statusCode = coupon.status === "invalid-coupon-code" ? 400 : 422;
    throw new OrderCreationError(statusCode, coupon.status, coupon.message);
  }

  const pricing = calculateOrderPricing(customer, coupon.items);
  if (pricing.status === "missing-price" || pricing.status === "invalid-price") {
    throw new OrderCreationError(422, pricing.status, "A requested product has no valid price in your order currency.");
  }
  if (pricing.status === "amount-too-large") {
    throw new OrderCreationError(422, pricing.status, "The order total is too large.");
  }
  if (pricing.status !== "priced") {
    throw new Error(`Validated order could not be priced: ${pricing.status}`);
  }

  const reservedByProductId = new Map(
    reservation.items.map(({ productId, reservedQuantity }) => [productId, reservedQuantity])
  );

  return { customer, pricing, couponCode: coupon.couponCode, reservedByProductId };
}

export async function previewOrder(input: OrderInput) {
  const { customer, pricing, couponCode, reservedByProductId } = await prepareOrder(
    prisma, input, false
  );
  const { status: _status, items, ...totals } = pricing;
  return {
    ...totals,
    deliveryCountry: customer.deliveryCountry,
    couponCode,
    items: items.map((item) => ({
      ...item,
      backorderedQuantity: item.quantity - (reservedByProductId.get(item.productId) ?? 0),
    })),
  };
}

export async function createOrder(input: OrderInput) {
  return prisma.$transaction(async (transaction) => {
    const { customer, pricing, couponCode, reservedByProductId } = await prepareOrder(
      transaction, input, true
    );

    const [{ createdAt }] = await transaction.$queryRaw<Array<{ createdAt: Date }>>`
      SELECT clock_timestamp() AS "createdAt"
    `;
    const expiresAt = new Date(createdAt.getTime() + ORDER_EXPIRY_MS);
    const order = await transaction.order.create({
      data: {
        customerId: customer.id,
        customerName: customer.name,
        customerEmail: customer.email,
        deliveryCountry: customer.deliveryCountry,
        couponCode,
        currency: pricing.currency,
        vatRateBasisPoints: pricing.vatRateBasisPoints,
        subtotalMinor: pricing.subtotalMinor,
        discountMinor: pricing.discountMinor,
        vatMinor: pricing.vatMinor,
        totalMinor: pricing.totalMinor,
        createdAt,
        expiresAt,
        items: {
          create: pricing.items.map(({ subtotalMinor: _subtotalMinor, ...item }) => {
            const reservedQuantity = reservedByProductId.get(item.productId);
            if (reservedQuantity === undefined) {
              throw new Error("Priced order item has no matching stock reservation.");
            }
            return { ...item, reservedQuantity };
          }),
        },
      },
      select: {
        id: true,
        status: true,
        currency: true,
        deliveryCountry: true,
        couponCode: true,
        subtotalMinor: true,
        discountMinor: true,
        vatRateBasisPoints: true,
        vatMinor: true,
        totalMinor: true,
        createdAt: true,
        expiresAt: true,
        items: {
          orderBy: { productId: "asc" },
          select: {
            productId: true,
            productName: true,
            quantity: true,
            reservedQuantity: true,
            unitPriceMinor: true,
            discountMinor: true,
            vatMinor: true,
            totalMinor: true,
          },
        },
      },
    });

    return {
      ...order,
      items: order.items.map((item) => ({
        ...item,
        subtotalMinor: item.unitPriceMinor * item.quantity,
        backorderedQuantity: item.quantity - item.reservedQuantity,
      })),
    };
  });
}
