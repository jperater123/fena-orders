import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Client } from "pg";
import { env } from "../src/config/env";
import { startNotificationWorker } from "../src/workers/notification.worker";
import type { ConfirmationEmail } from "../src/workers/confirmation-email";

test("confirmation worker against isolated PostgreSQL", async (context) => {
  const schema = `fena_delivery_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: env.databaseUrl });
  await admin.connect();
  const databases: PrismaClient[] = [];
  const stops: Array<() => Promise<void>> = [];

  function connect() {
    const adapter = new PrismaPg(
      { connectionString: env.databaseUrl, options: `-c search_path=${schema}` },
      { schema }
    );
    const database = new PrismaClient({ adapter });
    databases.push(database);
    return database;
  }

  function start(database: PrismaClient, send: (message: ConfirmationEmail) => void | Promise<void>, retryDelayMs = 20) {
    const stop = startNotificationWorker(database, { send, pollIntervalMs: 15, retryDelayMs });
    stops.push(stop);
    return stop;
  }

  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.query(`SET search_path TO "${schema}"`);
    const migrations = join(__dirname, "../prisma/migrations");
    const folders = (await readdir(migrations, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory()).map(({ name }) => name).sort();
    for (const name of folders) {
      await admin.query(await readFile(join(migrations, name, "migration.sql"), "utf8"));
    }

    const database = connect();
    const customer = await database.customer.create({
      data: {
        name: "Confirmation test", email: "confirmation-fixture@example.com",
        orderCurrency: "GBP", deliveryCountry: "GB",
      },
    });
    const product = await database.product.create({
      data: { name: "Current catalog name", shortDescription: "Fixture" },
    });
    async function queue() {
      const paidAt = new Date();
      const order = await database.order.create({
        data: {
          customerId: customer.id, customerName: customer.name, customerEmail: customer.email,
          deliveryCountry: "GB", currency: "GBP", subtotalMinor: 1_000,
          discountMinor: 100, vatRateBasisPoints: 2_000, vatMinor: 180, totalMinor: 1_080,
          status: "PAID", paidAt, expiresAt: new Date(Date.now() + 600_000),
          items: { create: {
            productId: product.id, productName: "Original chair name", quantity: 2,
            unitPriceMinor: 500, discountMinor: 100, vatMinor: 180, totalMinor: 1_080,
          } },
          payments: { create: {
            currency: "GBP", amountMinor: 1_080, status: "SUCCEEDED",
            capturedAt: paidAt, attemptedAt: paidAt,
          } },
          notification: { create: { recipient: customer.email } },
        },
        include: { notification: true },
      });
      assert.ok(order.notification);
      return order.notification;
    }
    const read = (id: string) => database.notification.findUniqueOrThrow({
      where: { id },
      include: { attempts: { orderBy: { number: "asc" } }, order: { include: { payments: true } } },
    });
    async function waitFor(id: string, status: string, attempts: number) {
      const timeout = Date.now() + 4_000;
      while (Date.now() < timeout) {
        const job = await read(id);
        if (job.status === status && job.attemptCount === attempts) return job;
        await delay(15);
      }
      throw new Error(`Notification did not reach ${status} after ${attempts} attempts`);
    }

    await context.test("one worker delivers the paid snapshot while another can process other jobs", async () => {
      const first = await queue();
      const gate = Promise.withResolvers<void>();
      const messages: ConfirmationEmail[] = [];
      const stopFirst = start(database, async (message) => { messages.push(message); await gate.promise; });
      let stopSecond: (() => Promise<void>) | undefined;
      try {
        await waitFor(first.id, "PROCESSING", 1);
        const second = await queue();
        stopSecond = start(connect(), (message) => { messages.push(message); });
        await waitFor(second.id, "SENT", 1);
        assert.equal((await read(first.id)).status, "PROCESSING");
        gate.resolve();
        const sent = await waitFor(first.id, "SENT", 1);
        assert.equal(sent.attempts[0].status, "SENT");
        assert.ok(sent.sentAt);
        const deliveries = messages.filter(({ notificationId }) => notificationId === first.id);
        assert.equal(deliveries.length, 1);
        assert.equal(deliveries[0].to, customer.email);
        assert.match(deliveries[0].text, /2 × Original chair name/);
        assert.match(deliveries[0].text, /Total paid: £10\.80 GBP/);
        assert.equal(sent.order.status, "PAID");
        assert.equal(sent.order.payments[0].status, "SUCCEEDED");
      } finally {
        gate.resolve();
        await Promise.all([stopFirst(), stopSecond?.()]);
      }
    });

    await context.test("persists and retries a transient failure after worker restart", async () => {
      const job = await queue();
      const stopBefore = start(database, () => { throw new Error("Temporary delivery failure"); }, 30_000);
      try {
        const pending = await waitFor(job.id, "PENDING", 1);
        assert.equal(pending.attempts[0].status, "FAILED");
        assert.equal(pending.lastError, "Temporary delivery failure");
        assert.equal(Number(pending.nextAttemptAt) - Number(pending.attempts[0].finishedAt), 30_000);
      } finally {
        await stopBefore();
      }
      await database.notification.update({ where: { id: job.id }, data: { nextAttemptAt: new Date(0) } });
      const stopAfter = start(connect(), () => {});
      try {
        const sent = await waitFor(job.id, "SENT", 2);
        assert.deepEqual(sent.attempts.map(({ status }) => status), ["FAILED", "SENT"]);
        assert.equal(sent.lastError, null);
      } finally {
        await stopAfter();
      }
    });

    await context.test("caps retries, keeps the attempt history, and leaves payment successful", async () => {
      const job = await queue();
      const stop = start(database, () => { throw new Error("Repeated delivery failure"); });
      try {
        const failed = await waitFor(job.id, "FAILED", 3);
        assert.deepEqual(failed.attempts.map(({ status }) => status), ["FAILED", "FAILED", "FAILED"]);
        assert.ok(Number(failed.attempts[1].startedAt) - Number(failed.attempts[0].finishedAt) >= 20);
        assert.ok(Number(failed.attempts[2].startedAt) - Number(failed.attempts[1].finishedAt) >= 40);
        assert.equal(failed.nextAttemptAt, null);
        assert.equal(failed.lastError, "Repeated delivery failure");
        assert.equal(failed.order.status, "PAID");
        assert.equal(failed.order.payments[0].status, "SUCCEEDED");
      } finally {
        await stop();
      }
    });

    await context.test("reclaims a stale job and rejects the old worker's completion", async () => {
      const job = await queue();
      const gate = Promise.withResolvers<void>();
      const stopOld = start(database, async () => { await gate.promise; throw new Error("Stale worker result"); });
      let stopNew: (() => Promise<void>) | undefined;
      try {
        await waitFor(job.id, "PROCESSING", 1);
        await database.notification.update({ where: { id: job.id }, data: { claimedAt: new Date(0) } });
        stopNew = start(connect(), () => {});
        await waitFor(job.id, "SENT", 2);
        gate.resolve();
        await stopOld();
        const sent = await read(job.id);
        assert.equal(sent.status, "SENT");
        assert.deepEqual(sent.attempts.map(({ status }) => status), ["CLAIM_EXPIRED", "SENT"]);
        assert.equal(sent.lastError, null);
      } finally {
        gate.resolve();
        await Promise.all([stopOld(), stopNew?.()]);
      }
    });

    await context.test("recovers a job claimed by a process that was killed during delivery", async () => {
      const job = await queue();
      const child = fork(join(__dirname, "fixtures/interrupted-notification-worker.ts"), [schema], {
        execArgv: ["--import", "tsx"],
        env: { ...process.env, DATABASE_URL: env.databaseUrl },
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      const exited = once(child, "exit");
      const timeout = AbortSignal.timeout(5_000);

      try {
        const [claimedId] = await Promise.race([
          once(child, "message", { signal: timeout }),
          exited.then(() => { throw new Error("The worker exited before claiming the notification."); }),
        ]);
        assert.equal(claimedId, job.id);
        const abandoned = await read(job.id);
        assert.equal(abandoned.status, "PROCESSING");
        assert.equal(abandoned.attempts[0].status, "PROCESSING");
        assert.equal(abandoned.order.status, "PAID");
        child.kill("SIGKILL");
        assert.deepEqual(await exited, [null, "SIGKILL"]);

        const delivered: string[] = [];
        const stop = startNotificationWorker(connect(), {
          pollIntervalMs: 15, leaseMs: 100,
          send: ({ notificationId }) => { delivered.push(notificationId); },
        });
        stops.push(stop);
        try {
          const recovered = await waitFor(job.id, "SENT", 2);
          assert.deepEqual(delivered, [job.id]);
          assert.deepEqual(recovered.attempts.map(({ status }) => status), ["CLAIM_EXPIRED", "SENT"]);
          assert.equal(recovered.order.payments[0].status, "SUCCEEDED");
        } finally {
          await stop();
        }
      } finally {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        await exited;
      }
    });
  } finally {
    await Promise.all(stops.map((stop) => stop()));
    await Promise.all(databases.map((database) => database.$disconnect()));
    try {
      await admin.query("ROLLBACK");
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await admin.end();
    }
  }
});
