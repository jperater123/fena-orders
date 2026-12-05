import type { NextFunction, Request, Response } from "express";
import { PaymentSimulationError, simulatePayment } from "./payment.service";

export async function simulateOrderPayment(
  req: Request<{ orderId: string }>,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await simulatePayment(
      req.params.orderId,
      req.body?.outcome,
      req.get("Idempotency-Key")
    );
    res.status(result.replayed ? 200 : 201).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof PaymentSimulationError) {
      res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
      return;
    }

    next(error);
  }
}
