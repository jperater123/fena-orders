import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "pg";
import { env } from "../src/config/env";

const migrations = join(__dirname, "../prisma/migrations");

test("notification queue migration and lifecycle fields in PostgreSQL", async (context) => {
  const schema = `fena_notification_test_${randomUUID().replaceAll("-", "")}`;
  let database = new Client({ connectionString: env.databaseUrl });
  let schemaCreated = false;

  try {
    await database.connect();
    await database.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    await database.query(`SET search_path TO "${schema}"`);
    // The queue migrations need only the existing order foreign-key target.
    await database.query('CREATE TABLE "Order" ("id" TEXT PRIMARY KEY)');
    await database.query(await readFile(
      join(migrations, "20261205105500_queue_order_confirmation/migration.sql"), "utf8"
    ));
    await database.query(
      'INSERT INTO "Order" ("id") VALUES ($1), ($2), ($3)',
      ["order-1", "order-2", "order-3"]
    );
    const recipient = "confirmation-test@example.com";
    const { rows: [original] } = await database.query(
      'INSERT INTO "Notification" ("id", "orderId", "recipient", "createdAt") ' +
      'VALUES ($1, $2, $3, $4) RETURNING "createdAt"',
      ["job-1", "order-1", recipient, "2026-12-05 08:00:00"]
    );
    await database.query(await readFile(
      join(migrations, "20261205111600_extend_confirmation_queue/migration.sql"), "utf8"
    ));

    const restartedConnection = new Client({ connectionString: env.databaseUrl });
    await restartedConnection.connect();
    await database.end();
    database = restartedConnection;
    await database.query(`SET search_path TO "${schema}"`);

    await context.test("keeps an existing confirmation ready after migration and reconnect", async () => {
      const { rows: [job] } = await database.query('SELECT * FROM "Notification" WHERE "id" = $1', ["job-1"]);
      assert.equal(job.orderId, "order-1");
      assert.equal(job.recipient, recipient);
      assert.equal(job.type, "ORDER_CONFIRMATION");
      assert.equal(job.status, "PENDING");
      assert.equal(job.attemptCount, 0);
      assert.deepEqual(job.createdAt, original.createdAt);
      assert.deepEqual(job.nextAttemptAt, original.createdAt);
      assert.deepEqual(job.updatedAt, original.createdAt);
      assert.equal(job.claimedAt, null);
      assert.equal(job.sentAt, null);

      const { rows: [legacyInsert] } = await database.query(
        'INSERT INTO "Notification" ("id", "orderId", "recipient") VALUES ($1, $2, $3) RETURNING *',
        ["job-3", "order-3", recipient]
      );
      assert.equal(legacyInsert.status, "PENDING");
      assert.deepEqual(legacyInsert.nextAttemptAt, legacyInsert.createdAt);
      assert.deepEqual(legacyInsert.updatedAt, legacyInsert.createdAt);
    });

    await context.test("persists claims, errors, retry dates, and terminal outcomes", async () => {
      const { rows: [processing] } = await database.query(`
        UPDATE "Notification"
        SET "status" = 'PROCESSING', "claimToken" = 'worker-1', "claimedAt" = CURRENT_TIMESTAMP,
            "lastAttemptAt" = CURRENT_TIMESTAMP, "attemptCount" = 1
        WHERE "id" = 'job-1'
        RETURNING *
      `);
      assert.equal(processing.claimToken, "worker-1");
      assert.deepEqual(processing.claimedAt, processing.lastAttemptAt);
      assert.equal(processing.attemptCount, 1);

      const { rows: [retry] } = await database.query(`
        UPDATE "Notification"
        SET "status" = 'PENDING', "claimToken" = NULL, "claimedAt" = NULL,
            "nextAttemptAt" = CURRENT_TIMESTAMP + INTERVAL '1 minute', "lastError" = 'Temporary failure'
        WHERE "id" = 'job-1'
        RETURNING *
      `);
      assert.equal(retry.status, "PENDING");
      assert.equal(retry.lastError, "Temporary failure");
      assert.ok(retry.nextAttemptAt > retry.lastAttemptAt);
      assert.equal(retry.claimedAt, null);

      const { rows: [sent] } = await database.query(`
        UPDATE "Notification"
        SET "status" = 'SENT', "nextAttemptAt" = NULL, "sentAt" = CURRENT_TIMESTAMP
        WHERE "id" = 'job-1'
        RETURNING *
      `);
      assert.equal(sent.status, "SENT");
      assert.ok(sent.sentAt);

      const { rows: [failed] } = await database.query(`
        INSERT INTO "Notification" ("id", "orderId", "recipient", "status", "updatedAt",
                                    "nextAttemptAt", "attemptCount", "lastError")
        VALUES ('job-2', 'order-2', $1, 'FAILED', CURRENT_TIMESTAMP, NULL, 3, 'Retries exhausted')
        RETURNING *
      `, [recipient]);
      assert.equal(failed.status, "FAILED");
      assert.equal(failed.attemptCount, 3);
      assert.equal(failed.lastError, "Retries exhausted");
      assert.equal(failed.nextAttemptAt, null);
    });

    await context.test("enforces queue constraints and retains polling indexes", async () => {
      await assert.rejects(database.query(`
        UPDATE "Notification" SET "status" = 'PENDING', "sentAt" = NULL WHERE "id" = 'job-1'
      `), { code: "23514", constraint: "Notification_state_check" });
      await assert.rejects(database.query(`
        UPDATE "Notification" SET "status" = 'PROCESSING' WHERE "id" = 'job-2'
      `), { code: "23514", constraint: "Notification_state_check" });
      await assert.rejects(database.query(`
        UPDATE "Notification" SET "attemptCount" = -1 WHERE "id" = 'job-2'
      `), { code: "23514", constraint: "Notification_attemptCount_check" });
      await assert.rejects(database.query(`
        INSERT INTO "Notification" ("id", "orderId", "recipient", "updatedAt")
        VALUES ('duplicate-job', 'order-1', $1, CURRENT_TIMESTAMP)
      `, [recipient]), { code: "23505", constraint: "Notification_orderId_key" });

      const { rows } = await database.query(
        "SELECT indexname FROM pg_indexes WHERE schemaname = $1 AND tablename = 'Notification'",
        [schema]
      );
      const indexNames = rows.map(({ indexname }) => indexname);
      assert.ok(indexNames.includes("Notification_status_nextAttemptAt_idx"));
      assert.ok(indexNames.includes("Notification_status_claimedAt_idx"));
    });
  } finally {
    try {
      if (schemaCreated) {
        await database.query("ROLLBACK");
        await database.query(`DROP SCHEMA "${schema}" CASCADE`);
      }
    } finally {
      await database.end();
    }
  }
});
