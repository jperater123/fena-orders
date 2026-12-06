import type { OrderStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { refundEligibility } from "../orders/order-lifecycle";

const refundDetails = {
  id: true,
  orderId: true,
  paymentId: true,
  amountMinor: true,
  currency: true,
  status: true,
  createdAt: true,
  processedAt: true,
} satisfies Prisma.RefundSelect;

export class RefundError extends Error {
  constructor(
    readonly statusCode: 400 | 404 | 409,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export async function refundOrder(orderId: string, requestKey: string | undefined) {
  const idempotencyKey = requestKey?.trim();
  if (!idempotencyKey || idempotencyKey.length > 128) {
    throw new RefundError(
      400, "invalid-idempotency-key", "Provide an Idempotency-Key header of 1 to 128 characters."
    );
  }

  return prisma.$transaction(async (transaction) => {
    const [order] = await transaction.$queryRaw<Array<{ status: OrderStatus }>>`
      SELECT "status" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE
    `;
    if (!order) throw new RefundError(404, "order-not-found", "That order was not found.");

    const previous = await transaction.refund.findUnique({
      where: { orderId_idempotencyKey: { orderId, idempotencyKey } },
      select: refundDetails,
    });
    if (previous) return { refund: previous, orderStatus: order.status, replayed: true };

    const payment = order.status === "PAID"
      ? await transaction.payment.findFirst({
        where: { orderId, status: "SUCCEEDED" },
        select: { id: true, amountMinor: true, currency: true },
      })
      : null;
    const eligibility = refundEligibility(order.status, payment !== null);
    if (eligibility === "order-not-refundable") {
      const code = order.status === "REFUNDED" ? "already-refunded" : "order-not-refundable";
      throw new RefundError(409, code, "Only paid orders can receive a full refund.");
    }

    if (!payment) {
      throw new RefundError(409, "payment-not-refundable", "This order has no successful payment to refund.");
    }

    const [{ now }] = await transaction.$queryRaw<Array<{ now: Date }>>`
      SELECT clock_timestamp() AS "now"
    `;
    const refund = await transaction.refund.create({
      data: {
        orderId,
        paymentId: payment.id,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        idempotencyKey,
        status: "SUCCEEDED",
        createdAt: now,
        processedAt: now,
      },
      select: refundDetails,
    });
    await transaction.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED" } });
    await transaction.order.update({
      where: { id: orderId },
      data: { status: "REFUNDED", refundedAt: now },
    });

    return { refund, orderStatus: "REFUNDED", replayed: false } as const;
  });
}
