import { randomUUID } from "node:crypto";
import type { Notification, PrismaClient } from "@prisma/client";
import { logFailure } from "../lib/log";
import {
  buildConfirmationEmail,
  simulateConfirmationDelivery,
  type ConfirmationEmail,
} from "./confirmation-email";

const MAX_ATTEMPTS = 3;
const BATCH_SIZE = 10;
const CLAIM_EXPIRED = "The previous worker did not finish before its claim expired.";

type Claim = { id: string; token: string; attempt: number };
type WorkerOptions = {
  pollIntervalMs?: number;
  leaseMs?: number;
  retryDelayMs?: number;
  send?: (message: ConfirmationEmail) => void | Promise<void>;
};

async function claimNext(database: PrismaClient, leaseMs: number) {
  return database.$transaction(async (transaction) => {
    const [job] = await transaction.$queryRaw<Array<
      Pick<Notification, "id" | "status" | "attemptCount"> & { now: Date }
    >>`
      SELECT "id", "status", "attemptCount", CURRENT_TIMESTAMP AS "now"
      FROM "Notification"
      WHERE "type" = 'ORDER_CONFIRMATION' AND (
        ("status" = 'PENDING' AND "nextAttemptAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))
        OR (
          "status" = 'PROCESSING'
          AND "claimedAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - (${leaseMs} * INTERVAL '1 millisecond')
        )
      )
      ORDER BY COALESCE("nextAttemptAt", "claimedAt"), "id"
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;
    if (!job) return { status: "empty" } as const;

    if (job.status === "PROCESSING") {
      await transaction.notificationAttempt.updateMany({
        where: { notificationId: job.id, number: job.attemptCount, status: "PROCESSING" },
        data: { status: "CLAIM_EXPIRED", finishedAt: job.now, error: CLAIM_EXPIRED },
      });
    }
    if (job.attemptCount >= MAX_ATTEMPTS) {
      await transaction.notification.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          claimedAt: null,
          claimToken: null,
          nextAttemptAt: null,
          lastError: job.status === "PROCESSING" ? CLAIM_EXPIRED : undefined,
        },
      });
      return { status: "exhausted" } as const;
    }

    const claim: Claim = { id: job.id, token: randomUUID(), attempt: job.attemptCount + 1 };
    await transaction.notification.update({
      where: { id: claim.id },
      data: {
        status: "PROCESSING",
        claimedAt: job.now,
        claimToken: claim.token,
        nextAttemptAt: null,
        lastAttemptAt: job.now,
        attemptCount: claim.attempt,
        attempts: { create: { number: claim.attempt, startedAt: job.now } },
      },
    });
    return { status: "claimed", claim } as const;
  });
}

async function finishAttempt(
  database: PrismaClient,
  claim: Claim,
  error: string | null,
  retryDelayMs: number
) {
  await database.$transaction(async (transaction) => {
    const [{ now }] = await transaction.$queryRaw<Array<{ now: Date }>>`
      SELECT clock_timestamp() AS "now"
    `;
    const retry = error !== null && claim.attempt < MAX_ATTEMPTS;
    const updated = await transaction.notification.updateMany({
      where: { id: claim.id, status: "PROCESSING", claimToken: claim.token },
      data: {
        status: error === null ? "SENT" : retry ? "PENDING" : "FAILED",
        claimedAt: null,
        claimToken: null,
        sentAt: error === null ? now : null,
        nextAttemptAt: retry
          ? new Date(now.getTime() + retryDelayMs * 2 ** (claim.attempt - 1))
          : null,
        lastError: error,
      },
    });
    if (!updated.count) return;

    await transaction.notificationAttempt.update({
      where: { notificationId_number: { notificationId: claim.id, number: claim.attempt } },
      data: { status: error === null ? "SENT" : "FAILED", finishedAt: now, error },
    });
  });
}

export function startNotificationWorker(
  database: PrismaClient,
  {
    pollIntervalMs = 2_000,
    leaseMs = 60_000,
    retryDelayMs = 5_000,
    send = simulateConfirmationDelivery,
  }: WorkerOptions = {}
) {
  let running: Promise<void> | undefined;
  let stopped = false;

  async function drainQueue() {
    for (let index = 0; index < BATCH_SIZE && !stopped; index++) {
      const result = await claimNext(database, leaseMs);
      if (result.status === "empty") return;
      if (result.status === "exhausted") continue;

      const { claim } = result;
      const job = await database.notification.findFirst({
        where: { id: claim.id, status: "PROCESSING", claimToken: claim.token },
        include: { order: { include: { items: { orderBy: { id: "asc" } } } } },
      });
      if (!job) continue;

      let error: string | null = null;
      try {
        await send(buildConfirmationEmail(job.id, job.recipient, job.order));
      } catch (cause) {
        const message = cause instanceof Error && cause.message
          ? cause.message
          : "Confirmation delivery failed.";
        error = message.slice(0, 500);
      }
      await finishAttempt(database, claim, error, retryDelayMs);
    }
  }

  function scan() {
    if (running || stopped) return;
    running = drainQueue()
      .catch((error) => logFailure("notification_scan_failed", error))
      .finally(() => { running = undefined; });
  }

  const timer = setInterval(scan, pollIntervalMs);
  scan();
  return async function stop() {
    stopped = true;
    clearInterval(timer);
    await running;
  };
}
