import { once } from "node:events";
import app from "./app";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { startOrderExpiryWorker } from "./workers/order-expiry.worker";

async function startServer() {
  try {
    await prisma.$connect();

    console.log("Database connected successfully");

    const server = app.listen(env.port);
    await once(server, "listening");
    console.log(`Server running on port ${env.port}`);
    const stopExpiryWorker = startOrderExpiryWorker(prisma);

    async function shutdown() {
      process.removeListener("SIGINT", shutdown);
      process.removeListener("SIGTERM", shutdown);

      try {
        await Promise.all([
          stopExpiryWorker(),
          new Promise<void>((resolve, reject) =>
            server.close((error) => error ? reject(error) : resolve())
          ),
        ]);
        await prisma.$disconnect();
      } catch (error) {
        console.error("Failed to shut down server:", error);
        process.exitCode = 1;
      }
    }

    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

startServer();
