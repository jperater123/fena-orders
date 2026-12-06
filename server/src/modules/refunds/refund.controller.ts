import type { NextFunction, Request, Response } from "express";
import { RefundError, refundOrder } from "./refund.service";

export async function simulateOrderRefund(
  req: Request<{ orderId: string }>,
  res: Response,
  next: NextFunction
) {
  try {
    if (req.body?.amountMinor !== undefined || req.body?.currency !== undefined) {
      throw new RefundError(
        400, "full-refund-only", "The refund uses the full amount and currency of the original payment."
      );
    }

    const result = await refundOrder(req.params.orderId, req.get("Idempotency-Key"));
    res.status(result.replayed ? 200 : 201).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof RefundError) {
      res.status(error.statusCode).json({ success: false, code: error.code, message: error.message });
      return;
    }

    next(error);
  }
}
