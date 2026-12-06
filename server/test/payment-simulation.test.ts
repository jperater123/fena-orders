import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, test } from "node:test";
import app from "../src/app";
import { prisma } from "../src/lib/prisma";
import { settleOrderStock } from "../src/modules/orders/order-inventory.service";
import { createOrder } from "../src/modules/orders/order.service";
import { simulatePayment } from "../src/modules/payments/payment.service";

after(() => prisma.$disconnect());

test("POST /api/orders/:orderId/payments/simulate against PostgreSQL", async (context) => {
  const tag = randomUUID();
  const email = `payment-api-${tag}@example.com`;
  const productId = `payment-api-${tag}`;
  const customer = await prisma.customer.create({
    data: { email, name: "Payment API test", deliveryCountry: "GB", orderCurrency: "GBP" },
  });
  const server = app.listen(0, "127.0.0.1");

  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const baseUrl = `http://127.0.0.1:${address.port}/api/orders`;
    await prisma.product.create({
      data: {
        id: productId,
        name: "Test payment chair",
        shortDescription: "Test fixture",
        inStock: 10,
        gbpMinor: 125,
      },
    });

    const newOrder = () => createOrder({ email, items: [{ productId, quantity: 1 }] });
    const stock = async () => (await prisma.product.findUniqueOrThrow({
      where: { id: productId },
    })).inStock;
    const orderDetails = (id: string) => prisma.order.findUniqueOrThrow({
      where: { id },
      include: { payments: true, notification: true },
    });
    async function post(orderId: string, outcome: unknown, key?: string) {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (key !== undefined) headers["Idempotency-Key"] = key;
      const response = await fetch(`${baseUrl}/${orderId}/payments/simulate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ outcome, amountMinor: 1, currency: "EUR" }),
      });
      return { status: response.status, body: await response.json() };
    }

    await context.test("validates the outcome and request key and rejects unknown orders", async () => {
      const missing = randomUUID();
      const invalidOutcome = await post(missing, "unknown", "attempt-1");
      assert.equal(invalidOutcome.status, 400);
      assert.equal(invalidOutcome.body.code, "invalid-outcome");
      for (const key of [undefined, " ", "a".repeat(129)]) {
        const invalidKey = await post(missing, "success", key);
        assert.equal(invalidKey.status, 400);
        assert.equal(invalidKey.body.code, "invalid-idempotency-key");
      }
      const unknown = await post(missing, "success", "attempt-1");
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.code, "order-not-found");
    });

    await context.test("records a failure, replays it, and accepts a success with a fresh key", async () => {
      const order = await newOrder();
      const heldStock = await stock();

      const failures = await Promise.all([
        post(order.id, "failure", "attempt-1"),
        post(order.id, "failure", "attempt-1"),
      ]);
      assert.deepEqual(failures.map(({ status }) => status).sort(), [200, 201]);
      assert.equal(failures[0].body.data.payment.id, failures[1].body.data.payment.id);
      assert.equal(failures[0].body.data.payment.status, "FAILED");
      assert.equal(failures[0].body.data.orderStatus, "PENDING_PAYMENT");

      const unpaid = await orderDetails(order.id);
      assert.equal(unpaid.status, "PENDING_PAYMENT");
      assert.equal(unpaid.payments.length, 1);
      assert.equal(unpaid.notification, null);
      assert.equal(await stock(), heldStock);

      const mismatched = await post(order.id, "success", "attempt-1");
      assert.equal(mismatched.status, 409);
      assert.equal(mismatched.body.code, "idempotency-conflict");

      const successes = await Promise.all([
        post(order.id, "success", "attempt-2"),
        post(order.id, "success", "attempt-2"),
      ]);
      assert.deepEqual(successes.map(({ status }) => status).sort(), [200, 201]);
      assert.equal(successes[0].body.data.payment.id, successes[1].body.data.payment.id);
      assert.equal(successes[0].body.data.payment.status, "SUCCEEDED");
      assert.equal(successes[0].body.data.payment.amountMinor, 150);
      assert.equal(successes[0].body.data.payment.currency, "GBP");
      assert.equal(successes[0].body.data.orderStatus, "PAID");

      const paid = await orderDetails(order.id);
      assert.equal(paid.status, "PAID");
      assert.equal(paid.payments.length, 2);
      assert.equal(paid.notification?.recipient, email);
      assert.equal(paid.notification?.createdAt.toISOString(), paid.paidAt?.toISOString());
      assert.equal(paid.notification?.type, "ORDER_CONFIRMATION");
      // A running delivery worker can claim the job as soon as payment commits.
      if (paid.notification.attemptCount === 0) {
        assert.equal(paid.notification.status, "PENDING");
        assert.equal(paid.notification.nextAttemptAt?.toISOString(), paid.paidAt?.toISOString());
      }
      assert.equal(successes[0].body.data.payment.capturedAt, paid.paidAt?.toISOString());
      assert.equal(await stock(), heldStock);

      const replay = await post(order.id, "failure", "attempt-1");
      assert.equal(replay.status, 200);
      assert.equal(replay.body.data.orderStatus, "PAID");
      assert.equal(replay.body.data.payment.status, "FAILED");
      assert.equal(replay.body.data.payment.id, failures[0].body.data.payment.id);
    });

    await context.test("two different requests cannot both capture the same order", async () => {
      const order = await newOrder();
      const responses = await Promise.all([
        post(order.id, "success", "key-one"),
        post(order.id, "success", "key-two"),
      ]);
      assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
      assert.equal(responses.find(({ status }) => status === 409)?.body.code, "order-not-payable");
      assert.equal(await prisma.payment.count({ where: { orderId: order.id } }), 1);
      assert.equal(await prisma.notification.count({ where: { orderId: order.id } }), 1);
    });

    await context.test("rejects payment after the deadline before and after expiry is recorded", async () => {
      const order = await newOrder();
      const now = Date.now();
      await prisma.order.update({
        where: { id: order.id },
        data: { createdAt: new Date(now - 660_000), expiresAt: new Date(now - 60_000) },
      });

      const overdue = await post(order.id, "success", "late-attempt");
      assert.equal(overdue.status, 409);
      assert.equal(overdue.body.code, "order-expired");
      // The development worker may already be expiring this fixture. Wait for its
      // lock before ensuring the order has transitioned to EXPIRED.
      await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;
        await settleOrderStock(transaction, order.id, "EXPIRED");
      });
      const expired = await post(order.id, "failure", "expired-attempt");
      assert.equal(expired.status, 409);
      assert.equal(expired.body.code, "order-expired");
      const saved = await orderDetails(order.id);
      assert.equal(saved.status, "EXPIRED");
      assert.ok(saved.payments.length <= 1);
      assert.ok(saved.payments.every(({ status }) => status === "EXPIRED"));
      assert.equal(saved.notification, null);
    });

    await context.test("rolls back the capture if the confirmation job cannot be queued", async () => {
      const order = await newOrder();
      const heldStock = await stock();
      await prisma.notification.create({
        data: { orderId: order.id, recipient: email, nextAttemptAt: new Date(Date.now() + 60_000) },
      });

      await assert.rejects(simulatePayment(order.id, "success", "failed-write"), {
        code: "P2002",
      });
      const saved = await orderDetails(order.id);
      assert.equal(saved.status, "PENDING_PAYMENT");
      assert.equal(saved.paidAt, null);
      assert.equal(saved.payments.length, 0);
      assert.equal(await prisma.notification.count({ where: { orderId: order.id } }), 1);
      assert.equal(await stock(), heldStock);
    });
  } finally {
    try {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => error ? reject(error) : resolve())
      );
    } finally {
      await prisma.$transaction([
        prisma.notification.deleteMany({ where: { order: { customerId: customer.id } } }),
        prisma.payment.deleteMany({ where: { order: { customerId: customer.id } } }),
        prisma.orderItem.deleteMany({ where: { order: { customerId: customer.id } } }),
        prisma.order.deleteMany({ where: { customerId: customer.id } }),
        prisma.product.deleteMany({ where: { id: productId } }),
        prisma.customer.delete({ where: { id: customer.id } }),
      ]);
    }
  }
});
