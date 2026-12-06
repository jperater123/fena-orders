import dotenv from "dotenv";

dotenv.config();

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

try {
  const { protocol, hostname } = new URL(databaseUrl);
  if (!["postgresql:", "postgres:"].includes(protocol) || !hostname) {
    throw new Error("Invalid PostgreSQL address");
  }
} catch {
  throw new Error("DATABASE_URL must be a PostgreSQL URL with a hostname.");
}

const port = process.env.PORT?.trim() || "5001";
if (!/^\d+$/.test(port) || Number(port) > 65535) {
  throw new Error("PORT must be an integer between 0 and 65535.");
}

export const env = {
  port: Number(port),
  host: process.env.SERVER_HOST?.trim() || "127.0.0.1",
  nodeEnv: process.env.NODE_ENV || "development",
  databaseUrl,
};
