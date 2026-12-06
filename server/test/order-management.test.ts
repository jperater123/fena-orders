import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, test } from "node:test";
import app from "../src/app";
import { prisma } from "../src/lib/prisma";
import { createOrder } from "../src/modules/orders/order.service";
import { simulatePayment } from "../src/modules/payments/payment.service";

after(() => prisma.$disconnect());

test("order management APIs against PostgreSQL", async (context) => {
  const tag = randomUUID();
  const email = `orders_${tag}@example.com`;
  const productId = `orders-${tag}`;
  const customer = await prisma.customer.create({
    data: { email, name: "Original customer", deliveryCountry: "GB", orderCurrency: "GBP" },
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/orders`;
    await prisma.product.create({
      data: {
        id: productId, name: "Original chair", shortDescription: "Fixture", inStock: 12, gbpMinor: 125,
      },
    });
    const place = () => createOrder({ email, items: [{ productId, quantity: 1 }] });
    const stock = async () => (await prisma.product.findUniqueOrThrow({ where: { id: productId } })).inStock;
    async function refund(orderId: string, key?: string, input = {}) {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (key) headers["Idempotency-Key"] = key;
      const response = await fetch(`${base}/${orderId}/refunds/simulate`, {
        method: "POST", headers, body: JSON.stringify(input),
      });
      return { status: response.status, body: await response.json() };
    }

    const unpaid = await place();
    const expired = await place();
    await prisma.order.update({
      where: { id: expired.id },
      data: { status: "EXPIRED", expiredAt: new Date() },
    });
    await prisma.discountCoupon.create({
      data: { customerId: customer.id, code: "REFUND20", discountPercentage: 20 },
    });
    const paid = await createOrder({
      email, couponCode: "REFUND20", items: [{ productId, quantity: 1 }],
    });
    await simulatePayment(paid.id, "failure", "first-payment");
    const capture = await simulatePayment(paid.id, "success", "second-payment");

    await context.test("rejects unpaid, expired, unknown, and partial refunds", async () => {
      assert.equal((await refund(unpaid.id, "refund")).body.code, "order-not-refundable");
      assert.equal((await refund(expired.id, "refund")).body.code, "order-not-refundable");
      assert.equal((await refund(randomUUID(), "refund")).status, 404);
      assert.equal((await refund(paid.id)).status, 400);
      const partial = await refund(paid.id, "refund", { amountMinor: 1 });
      assert.equal(partial.status, 400);
      assert.equal(partial.body.code, "full-refund-only");
      assert.equal(await prisma.refund.count({ where: { orderId: paid.id } }), 0);
    });

    await context.test("refunds a paid order once and replays the same request", async () => {
      const before = await stock();
      const results = await Promise.all([refund(paid.id, "refund-1"), refund(paid.id, "refund-1")]);
      assert.deepEqual(results.map(({ status }) => status).sort(), [200, 201]);
      assert.equal(results[0].body.data.refund.id, results[1].body.data.refund.id);
      assert.equal(results[0].body.data.refund.amountMinor, capture.payment.amountMinor);
      assert.equal(results[0].body.data.refund.currency, "GBP");
      const duplicate = await refund(paid.id, "refund-2");
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.code, "already-refunded");
      const saved = await prisma.order.findUniqueOrThrow({
        where: { id: paid.id }, include: { payments: true, refunds: true },
      });
      assert.equal(saved.status, "REFUNDED");
      assert.ok(saved.refundedAt);
      assert.equal(saved.refunds.length, 1);
      assert.equal(saved.payments.find(({ id }) => id === capture.payment.id)?.status, "REFUNDED");
      assert.equal(await stock(), before);
    });

    await context.test("database enforces full amount, matching currency and order, and one refund", async () => {
      const now = new Date();
      const data = {
        orderId: paid.id, paymentId: capture.payment.id, amountMinor: capture.payment.amountMinor,
        currency: capture.payment.currency, status: "FAILED", idempotencyKey: "constraint-test",
        createdAt: now, processedAt: now,
      } as const;
      for (const wrong of [{ amountMinor: 1 }, { currency: "EUR" }, { orderId: unpaid.id }] as const) {
        await assert.rejects(prisma.refund.create({ data: { ...data, ...wrong } }), { code: "P2003" });
      }
      await assert.rejects(prisma.refund.create({
        data: { ...data, status: "SUCCEEDED" },
      }), { code: "P2002" });
    });

    await context.test("lists the correct orders with stable pagination and literal email filtering", async () => {
      await simulatePayment(unpaid.id, "failure", "unsuccessful");
      await prisma.order.updateMany({
        where: { customerId: customer.id },
        data: { createdAt: new Date(Date.now() - 5_000) },
      });
      const get = async (query: Record<string, string>) => {
        const response = await fetch(`${base}?${new URLSearchParams(query)}`);
        return { status: response.status, body: await response.json() };
      };
      const customerEmail = ` ${email.toUpperCase()} `;
      const first = await get({ customerEmail, limit: "2" });
      const second = await get({ customerEmail, page: "2", limit: "2" });
      assert.equal(first.status, 200);
      assert.deepEqual(first.body.pagination, { page: 1, limit: 2, total: 3, totalPages: 2 });
      const rows = [...first.body.data, ...second.body.data];
      assert.deepEqual(rows.map(({ id }) => id), [paid.id, unpaid.id, expired.id].sort().reverse());
      const statuses = new Map(rows.map(({ id, paymentStatus }) => [id, paymentStatus]));
      assert.equal(statuses.get(paid.id), "REFUNDED");
      assert.equal(statuses.get(unpaid.id), "FAILED");
      assert.equal(statuses.get(expired.id), "EXPIRED");
      for (const row of rows) {
        assert.equal(row.customer.email, email);
        assert.equal(row.currency, "GBP");
        assert.equal(row.totalMinor, row.id === paid.id ? 120 : 150);
      }

      const filtered = await get({ customerEmail, status: "REFUNDED" });
      assert.deepEqual(filtered.body.data.map(({ id }: { id: string }) => id), [paid.id]);
      const empty = await get({ customerEmail: email.replace("_", "%") });
      assert.equal(empty.status, 200);
      assert.deepEqual(empty.body.data, []);
      assert.equal(empty.body.pagination.total, 0);
      const invalidFilters: Array<Record<string, string>> = [
        { page: "0" }, { limit: "101" }, { status: "unknown" },
      ];
      for (const query of invalidFilters) {
        assert.equal((await get(query)).status, 400);
      }
    });

    await context.test("details use saved snapshots and include payment, refund, and delivery history", async () => {
      await prisma.customer.update({ where: { id: customer.id }, data: { name: "Updated customer" } });
      await prisma.product.update({
        where: { id: productId }, data: { name: "Updated chair", gbpMinor: 999 },
      });
      const sentAt = new Date();
      await prisma.$transaction(async (transaction) => {
        const notification = await transaction.notification.update({
          where: { orderId: paid.id },
          data: {
            status: "SENT", attemptCount: 1, sentAt, claimedAt: null,
            claimToken: null, nextAttemptAt: null,
          },
        });
        await transaction.notificationAttempt.createMany({
          data: {
            notificationId: notification.id, number: 1, status: "SENT",
            startedAt: sentAt, finishedAt: sentAt,
          },
          skipDuplicates: true,
        });
      });
      const response = await fetch(`${base}/${paid.id}`);
      assert.equal(response.status, 200);
      const { data } = await response.json();
      assert.equal(data.customer.name, "Original customer");
      assert.equal(data.items[0].productName, "Original chair");
      assert.equal(data.items[0].unitPriceMinor, 125);
      assert.equal(data.couponCode, "REFUND20");
      assert.equal(data.discountMinor, 25);
      assert.equal(data.vatMinor, 20);
      assert.equal(data.totalMinor, 120);
      assert.equal(data.paymentStatus, "REFUNDED");
      assert.deepEqual(
        data.payments.map(({ status }: { status: string }) => status).sort(),
        ["FAILED", "REFUNDED"]
      );
      assert.equal(data.refunds[0].amountMinor, 120);
      assert.equal(data.notification.status, "SENT");
      assert.equal(data.notification.attempts.length, 1);
      assert.equal(data.notification.claimToken, undefined);
      assert.equal(data.payments[0].idempotencyKey, undefined);
      assert.deepEqual(data.allowedActions, { canSimulatePayment: false, canRefund: false });
    });

    await context.test("reports actions by order state and returns 404 for an unknown reference", async () => {
      const detail = async (id: string) => (await (await fetch(`${base}/${id}`)).json()).data;
      assert.deepEqual((await detail(unpaid.id)).allowedActions, {
        canSimulatePayment: true, canRefund: false,
      });
      assert.deepEqual((await detail(expired.id)).allowedActions, {
        canSimulatePayment: false, canRefund: false,
      });
      const refundable = await place();
      await simulatePayment(refundable.id, "success", "payment-for-refund");
      assert.deepEqual((await detail(refundable.id)).allowedActions, {
        canSimulatePayment: false, canRefund: true,
      });
      const missing = await fetch(`${base}/${randomUUID()}`);
      assert.equal(missing.status, 404);
      assert.equal((await missing.json()).code, "order-not-found");
    });
  } finally {
    try {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => error ? reject(error) : resolve())
      );
    } finally {
      await prisma.$transaction([
        prisma.notification.deleteMany({ where: { order: { customerId: customer.id } } }),
        prisma.refund.deleteMany({ where: { order: { customerId: customer.id } } }),
        prisma.payment.deleteMany({ where: { order: { customerId: customer.id } } }),
        prisma.orderItem.deleteMany({ where: { order: { customerId: customer.id } } }),
        prisma.order.deleteMany({ where: { customerId: customer.id } }),
        prisma.discountCoupon.deleteMany({ where: { customerId: customer.id } }),
        prisma.product.deleteMany({ where: { id: productId } }),
        prisma.customer.delete({ where: { id: customer.id } }),
      ]);
    }
  }
});
