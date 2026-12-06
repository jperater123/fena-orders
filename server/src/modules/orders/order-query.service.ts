import { OrderStatus, Prisma, type PaymentStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { paymentEligibility, refundEligibility } from "./order-lifecycle";

const paymentOrder = [
  { attemptedAt: "desc" },
  { id: "desc" },
] satisfies Prisma.PaymentOrderByWithRelationInput[];

function currentPaymentStatus(status: OrderStatus, latest?: PaymentStatus): PaymentStatus | "PENDING" {
  switch (status) {
    case "PAID": return "SUCCEEDED";
    case "REFUNDED": return "REFUNDED";
    case "EXPIRED": return "EXPIRED";
    default: return latest ?? "PENDING";
  }
}

function positiveInteger(value: unknown, fallback: number) {
  if (value === undefined) return fallback;
  return typeof value === "string" && /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
}

export class OrderQueryError extends Error {}

export async function listOrders(filters: {
  page?: unknown;
  limit?: unknown;
  status?: unknown;
  customerEmail?: unknown;
}) {
  const page = positiveInteger(filters.page, 1);
  const limit = positiveInteger(filters.limit, 20);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(page) || !Number.isInteger(limit) || limit > 100 || skip > 2_147_483_647) {
    throw new OrderQueryError("Use a positive page number and a limit from 1 to 100.");
  }

  const { status, customerEmail } = filters;
  if (status !== undefined && !Object.values(OrderStatus).some((value) => value === status)) {
    throw new OrderQueryError("Choose a valid order status.");
  }
  if (customerEmail !== undefined && typeof customerEmail !== "string") {
    throw new OrderQueryError("Provide one customer email to filter by.");
  }
  const email = customerEmail?.trim();
  // Prisma uses PostgreSQL ILIKE for insensitive comparisons. Escape its pattern characters.
  const emailPattern = email?.replace(/[\\%_]/g, "\\$&");
  const where: Prisma.OrderWhereInput = {
    status: status as OrderStatus | undefined,
    customerEmail: emailPattern ? { equals: emailPattern, mode: "insensitive" } : undefined,
  };

  const [orders, total] = await prisma.$transaction([
    prisma.order.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: limit,
      select: {
        id: true, status: true, createdAt: true, expiresAt: true,
        customerName: true, customerEmail: true, deliveryCountry: true,
        subtotalMinor: true, discountMinor: true, vatMinor: true, totalMinor: true, currency: true,
        payments: { orderBy: paymentOrder, take: 1, select: { status: true } },
      },
    }),
    prisma.order.count({ where }),
  ], { isolationLevel: "RepeatableRead" });

  return {
    data: orders.map(({ payments, customerName, customerEmail, deliveryCountry, ...order }) => ({
      ...order,
      customer: { name: customerName, email: customerEmail, deliveryCountry },
      paymentStatus: currentPaymentStatus(order.status, payments[0]?.status),
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function findOrderDetails(id: string) {
  return prisma.$transaction(async (transaction) => {
    const order = await transaction.order.findUnique({
      where: { id },
      select: {
        id: true, status: true, createdAt: true, expiresAt: true,
        paidAt: true, expiredAt: true, refundedAt: true,
        customerName: true, customerEmail: true, deliveryCountry: true, currency: true,
        couponCode: true, subtotalMinor: true, discountMinor: true,
        vatRateBasisPoints: true, vatMinor: true, totalMinor: true,
      },
    });
    if (!order) return null;

    const where = { orderId: id };
    const items = await transaction.orderItem.findMany({
      where,
      orderBy: [{ productId: "asc" }, { id: "asc" }],
      select: {
        id: true, productId: true, productName: true, quantity: true, reservedQuantity: true,
        unitPriceMinor: true, discountMinor: true, vatMinor: true, totalMinor: true,
      },
    });
    const payments = await transaction.payment.findMany({
      where,
      orderBy: paymentOrder,
      select: {
        id: true, amountMinor: true, currency: true, status: true,
        attemptedAt: true, capturedAt: true, updatedAt: true,
      },
    });
    const refunds = await transaction.refund.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true, paymentId: true, amountMinor: true, currency: true,
        status: true, createdAt: true, processedAt: true,
      },
    });
    const notification = await transaction.notification.findUnique({
      where,
      select: {
        id: true, type: true, recipient: true, status: true, attemptCount: true,
        createdAt: true, lastAttemptAt: true, nextAttemptAt: true, sentAt: true, lastError: true,
        attempts: {
          orderBy: { number: "asc" },
          select: { number: true, status: true, startedAt: true, finishedAt: true, error: true },
        },
      },
    });
    const [{ now }] = await transaction.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS "now"`;
    const { customerName, customerEmail, deliveryCountry, ...details } = order;
    return {
      ...details,
      customer: { name: customerName, email: customerEmail, deliveryCountry },
      paymentStatus: currentPaymentStatus(order.status, payments[0]?.status),
      allowedActions: {
        canSimulatePayment: paymentEligibility(order, now) === "payable",
        canRefund: refundEligibility(order.status, payments.some(({ status }) => status === "SUCCEEDED")) === "refundable",
      },
      items: items.map((item) => ({
        ...item,
        subtotalMinor: item.quantity * item.unitPriceMinor,
        backorderedQuantity: item.quantity - item.reservedQuantity,
      })),
      payments,
      refunds,
      notification,
    };
  }, { isolationLevel: "RepeatableRead" });
}
