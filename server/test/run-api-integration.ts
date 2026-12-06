import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import "dotenv/config";
import { Client } from "pg";

const serverDirectory = resolve(__dirname, "..");
const suites = [
  "test/catalog-checkout.test.ts",
  "test/order-coupon.test.ts",
  "test/order-create.test.ts",
  "test/order-management.test.ts",
  "test/payment-simulation.test.ts",
];

function run(command: string, args: string[], databaseUrl: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: serverDirectory,
      env: { ...process.env, NODE_ENV: "test", DATABASE_URL: databaseUrl },
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`A test command exited with ${signal ?? code}.`));
    });
  });
}

async function main() {
  const name = `fena_api_test_${randomUUID().replaceAll("-", "")}`;
  const sourceUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!sourceUrl) {
    throw new Error("Set TEST_DATABASE_URL or DATABASE_URL to run the API integration tests.");
  }
  const databaseUrl = new URL(sourceUrl);
  databaseUrl.pathname = `/${name}`;
  databaseUrl.searchParams.delete("schema");
  const admin = new Client({ connectionString: sourceUrl });
  let created = false;

  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
    created = true;
    console.log(`Created isolated API test database ${name}.`);
    await run(process.execPath, [
      resolve(serverDirectory, "node_modules/prisma/build/index.js"), "migrate", "deploy",
    ], databaseUrl.href);
    await run(process.execPath, ["--import", "tsx", "--test", ...suites], databaseUrl.href);
  } finally {
    try {
      if (created) {
        await admin.query(`DROP DATABASE "${name}"`);
        console.log(`Removed isolated API test database ${name}.`);
      }
    } finally {
      await admin.end();
    }
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
