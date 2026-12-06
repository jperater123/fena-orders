import type { PrismaClient } from "@prisma/client";
import { logFailure } from "../lib/log";
import { settleOrderStock } from "../modules/orders/order-inventory.service";

const POLL_INTERVAL_MS = 5_000;
const BATCH_SIZE = 50;

async function expireOverdueOrders(database: PrismaClient, shouldStop: () => boolean) {
  const overdue = await database.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "Order"
    WHERE "status" = 'PENDING_PAYMENT'
      AND "expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
    ORDER BY "expiresAt", "id"
    LIMIT ${BATCH_SIZE}
  `;

  for (const { id } of overdue) {
    if (shouldStop()) break;
    try {
      await database.$transaction(async (transaction) => {
        const expired = await settleOrderStock(transaction, id, "EXPIRED");
        if (!expired) return;

        const order = await transaction.order.findUniqueOrThrow({
          where: { id },
          select: { totalMinor: true, currency: true, expiredAt: true },
        });
        if (!order.expiredAt) {
          throw new Error("Expired order is missing its expiry timestamp.");
        }

        await transaction.payment.create({
          data: {
            orderId: id,
            status: "EXPIRED",
            amountMinor: order.totalMinor,
            currency: order.currency,
            attemptedAt: order.expiredAt,
          },
        });
      });
    } catch (error) {
      logFailure("order_expiry_failed", error, { orderId: id });
    }
  }
}

export function startOrderExpiryWorker(
  database: PrismaClient,
  intervalMs = POLL_INTERVAL_MS
) {
  let running: Promise<void> | undefined;
  let stopped = false;

  function scan() {
    if (running || stopped) return;

    running = expireOverdueOrders(database, () => stopped)
      .catch((error) => logFailure("order_expiry_scan_failed", error))
      .finally(() => { running = undefined; });
  }

  const timer = setInterval(scan, intervalMs);
  scan();

  return async function stop() {
    stopped = true;
    clearInterval(timer);
    await running;
  };
}
