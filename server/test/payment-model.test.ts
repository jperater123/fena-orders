import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";

after(() => prisma.$disconnect());

test("payment model records attempts and enforces one capture per order", async (context) => {
  const tag = randomUUID();
  const orderIds = [`payment-test-${tag}-first`, `payment-test-${tag}-second`];
  const rollback = new Error("Roll back payment model fixtures");

  await assert.rejects(prisma.$transaction(async (transaction) => {
    const customer = await transaction.customer.create({
      data: {
        name: "Payment test customer",
        email: `payment-test-${tag}@example.com`,
        deliveryCountry: "GB",
        orderCurrency: "GBP",
      },
    });
    const product = await transaction.product.create({
      data: { name: "Payment test product", shortDescription: "Test fixture", gbpMinor: 100 },
    });
    for (const id of orderIds) {
      await transaction.order.create({
        data: {
          id,
          customerId: customer.id,
          customerName: customer.name,
          customerEmail: customer.email,
          deliveryCountry: customer.deliveryCountry,
          currency: customer.orderCurrency,
          subtotalMinor: 100,
          discountMinor: 0,
          vatRateBasisPoints: 2_000,
          vatMinor: 20,
          totalMinor: 120,
          expiresAt: new Date(Date.now() + 600_000),
          items: {
            create: {
              productId: product.id,
              productName: product.name,
              quantity: 1,
              unitPriceMinor: 100,
              discountMinor: 0,
              vatMinor: 20,
              totalMinor: 120,
            },
          },
        },
      });
    }

    const attemptedAt = new Date(Date.now() - 1000);
    const capturedAt = new Date();
    const payment = { orderId: orderIds[0], amountMinor: 120, currency: "GBP", attemptedAt } as const;

    async function expectDatabaseError(
      write: () => Promise<unknown>,
      expected: RegExp | { code: string }
    ) {
      await transaction.$executeRaw`SAVEPOINT rejected_payment`;
      try {
        await assert.rejects(write, expected);
      } finally {
        await transaction.$executeRaw`ROLLBACK TO SAVEPOINT rejected_payment`;
        await transaction.$executeRaw`RELEASE SAVEPOINT rejected_payment`;
      }
    }

    await context.test("links failed and successful attempts to the order", async () => {
      await transaction.payment.createMany({
        data: [
          { ...payment, status: "FAILED", idempotencyKey: "attempt-1" },
          { ...payment, status: "FAILED", idempotencyKey: "attempt-2" },
          { ...payment, status: "SUCCEEDED", idempotencyKey: "attempt-3", capturedAt },
        ],
      });

      const order = await transaction.order.findUniqueOrThrow({
        where: { id: orderIds[0] },
        include: { payments: { orderBy: { idempotencyKey: "asc" } } },
      });
      assert.deepEqual(order.payments.map(({ status }) => status), ["FAILED", "FAILED", "SUCCEEDED"]);
      assert.equal(order.payments[2].amountMinor, order.totalMinor);
      assert.equal(order.payments[2].currency, order.currency);
      assert.deepEqual(order.payments[2].attemptedAt, attemptedAt);
      assert.deepEqual(order.payments[2].capturedAt, capturedAt);
    });

    await context.test("rejects duplicate keys for one order and accepts the same key on a different order", async () => {
      await expectDatabaseError(
        () => transaction.payment.create({
          data: { ...payment, status: "FAILED", idempotencyKey: "attempt-1" },
        }),
        { code: "P2002" }
      );
      const expired = await transaction.payment.create({
        data: { ...payment, orderId: orderIds[1], status: "EXPIRED", idempotencyKey: "attempt-1" },
      });
      assert.equal(expired.status, "EXPIRED");
      assert.equal(expired.capturedAt, null);
    });

    await context.test("blocks a second capture both before and after refund", async () => {
      const duplicateCapture = () => transaction.payment.create({
        data: { ...payment, status: "SUCCEEDED", capturedAt },
      });
      await expectDatabaseError(duplicateCapture, { code: "P2002" });
      const refunded = await transaction.payment.update({
        where: { orderId_idempotencyKey: { orderId: orderIds[0], idempotencyKey: "attempt-3" } },
        data: { status: "REFUNDED" },
      });
      assert.deepEqual(refunded.capturedAt, capturedAt);
      await expectDatabaseError(duplicateCapture, { code: "P2002" });
    });

    await context.test("rejects invalid amounts, inconsistent capture timestamps, and missing orders", async () => {
      await expectDatabaseError(
        () => transaction.payment.create({ data: { ...payment, status: "FAILED", amountMinor: -1 } }),
        /Payment_amountMinor_check/
      );
      await expectDatabaseError(
        () => transaction.payment.create({ data: { ...payment, status: "SUCCEEDED" } }),
        /Payment_capture_check/
      );
      await expectDatabaseError(
        () => transaction.payment.create({ data: { ...payment, status: "FAILED", capturedAt } }),
        /Payment_capture_check/
      );
      await expectDatabaseError(
        () => transaction.payment.create({
          data: { ...payment, orderId: orderIds[1], status: "SUCCEEDED", capturedAt: new Date(0) },
        }),
        /Payment_capture_check/
      );
      await expectDatabaseError(
        () => transaction.payment.create({ data: { ...payment, orderId: randomUUID(), status: "FAILED" } }),
        { code: "P2003" }
      );
    });

    throw rollback;
  }), (error) => error === rollback);
  assert.equal(await prisma.payment.count({ where: { orderId: { in: orderIds } } }), 0);
});
