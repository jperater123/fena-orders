import { randomUUID } from "node:crypto";
import express from "express";
import cors from "cors";
import { prisma } from "./lib/prisma";
import { logFailure } from "./lib/log";
import { errorHandler } from "./middlewares/error.middleware";
import productRoutes from "./modules/products/product.routes";
import customerRoutes from "./modules/customers/customer.routes";
import orderRoutes from "./modules/orders/order.routes";

const app = express();

app.use((_req, res, next) => {
  res.setHeader("X-Request-Id", randomUUID());
  next();
});
app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({
    message: "Fena Orders API is running!",
  });
});

app.get("/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    res.status(200).json({
      status: "healthy",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logFailure("database_health_check_failed", error, {
      requestId: String(res.getHeader("X-Request-Id")),
    });
    res.status(503).json({
      status: "unhealthy",
      database: "unavailable",
      timestamp: new Date().toISOString(),
    });
  }
});

app.use("/api/products", productRoutes);
app.use("/api/checkout", customerRoutes);
app.use("/api/orders", orderRoutes);

app.use(errorHandler);

export default app;
