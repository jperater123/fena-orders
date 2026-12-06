import { once } from "node:events";
import app from "./app";
import { env } from "./config/env";
import { logFailure } from "./lib/log";
import { prisma } from "./lib/prisma";
import { startNotificationWorker } from "./workers/notification.worker";
import { startOrderExpiryWorker } from "./workers/order-expiry.worker";

async function startServer() {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;

    console.log("Database connected successfully");

    const server = app.listen(env.port, env.host);
    await once(server, "listening");
    const address = server.address();
    const port = address && typeof address === "object" ? address.port : env.port;
    console.log(`Server running on ${env.host}:${port}`);
    const stopExpiryWorker = startOrderExpiryWorker(prisma);
    const stopNotificationWorker = startNotificationWorker(prisma);

    async function shutdown() {
      process.removeListener("SIGINT", shutdown);
      process.removeListener("SIGTERM", shutdown);

      const deadline = setTimeout(() => {
        logFailure("shutdown_deadline_exceeded", new Error());
        process.exit(1);
      }, 15_000).unref();

      try {
        const results = await Promise.allSettled([
          stopExpiryWorker(),
          stopNotificationWorker(),
          new Promise<void>((resolve, reject) =>
            server.close((error) => error ? reject(error) : resolve())
          ),
        ]);
        await prisma.$disconnect();
        for (const result of results) {
          if (result.status === "rejected") throw result.reason;
        }
      } catch (error) {
        logFailure("shutdown_failed", error);
        process.exitCode = 1;
      } finally {
        clearTimeout(deadline);
      }
    }

    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch (error) {
    logFailure("startup_failed", error);
    process.exit(1);
  }
}

startServer();
