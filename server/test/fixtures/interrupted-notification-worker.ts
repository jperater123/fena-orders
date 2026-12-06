import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { startNotificationWorker } from "../../src/workers/notification.worker";

const [schema] = process.argv.slice(2);
const connectionString = process.env.DATABASE_URL;
if (!connectionString || !/^fena_delivery_test_[a-f0-9]{32}$/.test(schema) || !process.send) {
  throw new Error("This worker fixture needs its isolated database schema and a parent process.");
}

const database = new PrismaClient({
  adapter: new PrismaPg({ connectionString, options: `-c search_path=${schema}` }, { schema }),
});

startNotificationWorker(database, {
  send(message) {
    process.send?.(message.notificationId);
    // The parent terminates this process before it can finish the attempt.
    return new Promise<void>(() => {});
  },
});
