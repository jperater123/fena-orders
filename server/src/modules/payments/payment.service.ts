import type { Order, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { settleOrderStock } from "../orders/order-inventory.service";

type PaymentOrder = Pick<
  Order,
  "id" | "status" | "expiresAt" | "totalMinor" | "currency" | "customerEmail"
>;

const paymentDetails = {
  id: true,
  amountMinor: true,
  currency: true,
  status: true,
  attemptedAt: true,
  capturedAt: true,
} satisfies Prisma.PaymentSelect;

export class PaymentSimulationError extends Error {
  constructor(
    readonly statusCode: 400 | 404 | 409,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export async function simulatePayment(
  orderId: string,
  outcome: unknown,
  requestKey: string | undefined
) {
  if (outcome !== "success" && outcome !== "failure") {
    throw new PaymentSimulationError(
      400, "invalid-outcome", 'Choose "success" or "failure" as the payment outcome.'
    );
  }

  const idempotencyKey = requestKey?.trim();
  if (!idempotencyKey || idempotencyKey.length > 128) {
    throw new PaymentSimulationError(
      400, "invalid-idempotency-key", "Provide an Idempotency-Key header of 1 to 128 characters."
    );
  }

  return prisma.$transaction(async (transaction) => {
    // Serialize attempts and expiry for the same order before checking the request key.
    const [order] = await transaction.$queryRaw<PaymentOrder[]>`
      SELECT "id", "status", "expiresAt", "totalMinor", "currency", "customerEmail"
      FROM "Order"
      WHERE "id" = ${orderId}
      FOR UPDATE
    `;
    if (!order) {
      throw new PaymentSimulationError(404, "order-not-found", "That order was not found.");
    }

    const previous = await transaction.payment.findUnique({
      where: { orderId_idempotencyKey: { orderId, idempotencyKey } },
      select: paymentDetails,
    });
    if (previous) {
      const sameOutcome = outcome === "failure"
        ? previous.status === "FAILED"
        : previous.status === "SUCCEEDED" || previous.status === "REFUNDED";

      if (!sameOutcome) {
        throw new PaymentSimulationError(
          409, "idempotency-conflict", "That request key was already used for a different outcome."
        );
      }

      return { orderId, orderStatus: order.status, payment: previous, replayed: true };
    }

    if (order.status === "EXPIRED") {
      throw new PaymentSimulationError(409, "order-expired", "The payment deadline has passed.");
    }
    if (order.status !== "PENDING_PAYMENT") {
      throw new PaymentSimulationError(409, "order-not-payable", "This order is no longer payable.");
    }

    const [{ attemptedAt }] = await transaction.$queryRaw<Array<{ attemptedAt: Date }>>`
      SELECT clock_timestamp() AS "attemptedAt"
    `;
    if (order.expiresAt <= attemptedAt) {
      throw new PaymentSimulationError(409, "order-expired", "The payment deadline has passed.");
    }

    const attempt = {
      orderId,
      amountMinor: order.totalMinor,
      currency: order.currency,
      idempotencyKey,
      attemptedAt,
    };

    if (outcome === "failure") {
      const payment = await transaction.payment.create({
        data: { ...attempt, status: "FAILED" },
        select: paymentDetails,
      });
      return { orderId, orderStatus: order.status, payment, replayed: false };
    }

    if (!await settleOrderStock(transaction, orderId, "PAID")) {
      throw new PaymentSimulationError(409, "order-expired", "The payment deadline has passed.");
    }

    const { paidAt } = await transaction.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { paidAt: true },
    });
    if (!paidAt) {
      throw new Error("Settled order is missing its capture timestamp.");
    }

    const payment = await transaction.payment.create({
      data: { ...attempt, status: "SUCCEEDED", capturedAt: paidAt },
      select: paymentDetails,
    });
    await transaction.notification.create({
      data: {
        orderId,
        recipient: order.customerEmail,
        type: "ORDER_CONFIRMATION",
        nextAttemptAt: paidAt,
        createdAt: paidAt,
      },
    });

    return { orderId, orderStatus: "PAID", payment, replayed: false } as const;
  });
}
