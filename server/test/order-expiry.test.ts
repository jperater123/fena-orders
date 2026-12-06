import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Client } from "pg";
import { env } from "../src/config/env";
import { reserveOrderStock, settleOrderStock } from "../src/modules/orders/order-inventory.service";
import { startOrderExpiryWorker } from "../src/workers/order-expiry.worker";

const schema = `fena_expiry_test_${randomUUID().replaceAll("-", "")}`;
const admin = new Client({ connectionString: env.databaseUrl });
const clients: PrismaClient[] = [];
const stops: Array<() => Promise<void>> = [];

function connectWorker() {
  const adapter = new PrismaPg(
    { connectionString: env.databaseUrl, options: `-c search_path=${schema}` },
    { schema }
  );
  const database = new PrismaClient({ adapter });
  clients.push(database);
  return database;
}

function startWorker(database: PrismaClient, intervalMs = 20) {
  const stop = startOrderExpiryWorker(database, intervalMs);
  stops.push(stop);
  return stop;
}

after(async () => {
  await Promise.all(stops.map((stop) => stop()));
  await Promise.all(clients.map((database) => database.$disconnect()));
  try {
    await admin.query("ROLLBACK");
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await admin.end();
  }
});

async function waitForExpired(database: PrismaClient, id: string) {
  const timeout = Date.now() + 4_000;
  while (Date.now() < timeout) {
    const order = await database.order.findUniqueOrThrow({ where: { id } });
    if (order.status === "EXPIRED") return order;
    await delay(20);
  }
  throw new Error(`Order ${id} did not expire.`);
}

test("background order expiry against an isolated PostgreSQL schema", async (context) => {
  await admin.connect();
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await admin.query(`SET search_path TO "${schema}"`);
  const migrationPath = join(__dirname, "../prisma/migrations");
  const migrations = await readdir(migrationPath, { withFileTypes: true });
  for (const migration of migrations.filter((entry) => entry.isDirectory()).sort(
    (left, right) => left.name.localeCompare(right.name)
  )) {
    await admin.query(await readFile(join(migrationPath, migration.name, "migration.sql"), "utf8"));
  }

  const database = connectWorker();
  const customer = await database.customer.create({
    data: {
      name: "Expiry test customer",
      email: "expiry-worker@example.com",
      deliveryCountry: "IE",
      orderCurrency: "EUR",
    },
  });

  const expiredDeadline = () => new Date(Date.now() - 1_000);
  function createOrder(expiresAt: Date) {
    return database.$transaction(async (transaction) => {
      const product = await transaction.product.create({
        data: {
          name: "Expiry test product",
          shortDescription: "Test fixture",
          inStock: 2,
          eurMinor: 100,
          allowSellingWhenOutOfStock: true,
        },
      });
      const reservation = await reserveOrderStock(transaction, [{ productId: product.id, quantity: 5 }]);
      assert.equal(reservation.status, "reserved");
      const order = await transaction.order.create({
        data: {
          customerId: customer.id,
          customerName: customer.name,
          customerEmail: customer.email,
          deliveryCountry: customer.deliveryCountry,
          currency: customer.orderCurrency,
          subtotalMinor: 500,
          discountMinor: 0,
          vatRateBasisPoints: 2_300,
          vatMinor: 115,
          totalMinor: 615,
          createdAt: new Date(Date.now() - 600_000),
          expiresAt,
          items: {
            create: {
              ...reservation.items[0],
              productName: product.name,
              unitPriceMinor: 100,
              discountMinor: 0,
              vatMinor: 115,
              totalMinor: 615,
            },
          },
        },
      });
      return { ...order, productId: product.id };
    });
  }

  const stock = async (id: string) => (await database.product.findUniqueOrThrow({ where: { id } })).inStock;
  const readOrder = (id: string) => database.order.findUniqueOrThrow({
    where: { id },
    include: { payments: { orderBy: { attemptedAt: "asc" } }, notification: true },
  });

  await context.test("expires unpaid orders at their deadline and keeps prior failed attempts", async () => {
    const future = await createOrder(new Date(Date.now() + 500));
    const paid = await createOrder(new Date(Date.now() + 60_000));
    await database.$transaction((transaction) => settleOrderStock(transaction, paid.id, "PAID"));
    await database.order.update({ where: { id: paid.id }, data: { expiresAt: expiredDeadline() } });
    await database.payment.create({
      data: {
        orderId: future.id,
        amountMinor: 615,
        currency: "EUR",
        status: "FAILED",
        attemptedAt: future.createdAt,
      },
    });

    const stop = startWorker(database);
    try {
      assert.equal((await readOrder(future.id)).status, "PENDING_PAYMENT");
      assert.equal(await stock(future.productId), 0);
      const expired = await waitForExpired(database, future.id);
      assert.ok(expired.expiredAt && expired.expiredAt >= future.expiresAt);
      const saved = await readOrder(future.id);
      assert.deepEqual(saved.payments.map(({ status }) => status), ["FAILED", "EXPIRED"]);
      assert.deepEqual(saved.payments[1].attemptedAt, expired.expiredAt);
      assert.equal(saved.payments[1].amountMinor, 615);
      assert.equal(saved.payments[1].currency, "EUR");
      assert.equal(saved.notification, null);
      assert.equal(await stock(future.productId), 2);
      assert.equal((await readOrder(paid.id)).status, "PAID");
      assert.equal(await stock(paid.productId), 0);
    } finally {
      await stop();
    }
  });

  await context.test("catches up on startup after a deadline passes with the worker stopped", async () => {
    const beforeRestart = connectWorker();
    const stopBeforeRestart = startWorker(beforeRestart);
    await stopBeforeRestart();
    await beforeRestart.$disconnect();
    const deadline = new Date(Date.now() + 200);
    const order = await createOrder(deadline);
    await delay(Math.max(0, Number(deadline) - Date.now()) + 25);
    assert.equal((await readOrder(order.id)).status, "PENDING_PAYMENT");

    const afterRestart = connectWorker();
    const stopAfterRestart = startWorker(afterRestart, 60_000);
    try {
      await waitForExpired(database, order.id);
      assert.equal(await stock(order.productId), 2);
    } finally {
      await stopAfterRestart();
    }
  });

  await context.test("multiple workers release stock and write the expired payment only once", async () => {
    const order = await createOrder(expiredDeadline());
    const stopFirst = startWorker(database);
    const stopSecond = startWorker(connectWorker());
    try {
      await waitForExpired(database, order.id);
      await delay(80);
      assert.equal((await readOrder(order.id)).payments.length, 1);
      assert.equal(await stock(order.productId), 2);
    } finally {
      await Promise.all([stopFirst(), stopSecond()]);
    }
  });

  await context.test("skips a locked order and retries it on a later scan", async () => {
    const lockedOrder = await createOrder(expiredDeadline());
    const nextOrder = await createOrder(expiredDeadline());
    const ready = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const holder = database.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${lockedOrder.id} FOR UPDATE`;
      ready.resolve();
      await release.promise;
    });
    await Promise.race([ready.promise, holder]);
    const stop = startWorker(connectWorker());
    try {
      await waitForExpired(database, nextOrder.id);
      assert.equal((await readOrder(lockedOrder.id)).status, "PENDING_PAYMENT");
      release.resolve();
      await holder;
      await waitForExpired(database, lockedOrder.id);
      assert.equal(await stock(lockedOrder.productId), 2);
    } finally {
      release.resolve();
      await holder;
      await stop();
    }
  });

  await context.test("rolls back an incomplete expiry and recovers on a later scan", async (subtest) => {
    const order = await createOrder(expiredDeadline());
    const failedWrite = Promise.withResolvers<void>();
    subtest.mock.method(console, "error", (message: string) => {
      const record = JSON.parse(message);
      if (record.event === "order_expiry_failed" && record.orderId === order.id) {
        failedWrite.resolve();
      }
    });
    await admin.query(`
      ALTER TABLE "Payment" ADD CONSTRAINT expiry_test_block_write
      CHECK ("status" <> 'EXPIRED') NOT VALID
    `);
    const stop = startWorker(connectWorker());
    try {
      await Promise.race([
        failedWrite.promise,
        delay(4_000, undefined, { ref: false }).then(() => { throw new Error("Expected a failed expiry write."); }),
      ]);
      assert.equal((await readOrder(order.id)).status, "PENDING_PAYMENT");
      assert.equal((await readOrder(order.id)).payments.length, 0);
      assert.equal(await stock(order.productId), 0);
      await admin.query('ALTER TABLE "Payment" DROP CONSTRAINT expiry_test_block_write');
      await waitForExpired(database, order.id);
      assert.equal((await readOrder(order.id)).payments.length, 1);
      assert.equal(await stock(order.productId), 2);
    } finally {
      await stop();
      await admin.query('ALTER TABLE "Payment" DROP CONSTRAINT IF EXISTS expiry_test_block_write');
    }
  });
});
