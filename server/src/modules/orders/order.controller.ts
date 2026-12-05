import type { NextFunction, Request, Response } from "express";
import { createOrder, OrderCreationError, previewOrder } from "./order.service";

async function respondToOrderRequest(
  req: Request,
  res: Response,
  next: NextFunction,
  processOrder: typeof createOrder | typeof previewOrder,
  statusCode: 200 | 201
) {
  try {
    const order = await processOrder({
      email: req.body?.email,
      items: req.body?.items,
      couponCode: req.body?.couponCode,
    });

    res.status(statusCode).json({ success: true, data: order });
  } catch (error) {
    if (error instanceof OrderCreationError) {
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

export function reviewOrder(req: Request, res: Response, next: NextFunction) {
  return respondToOrderRequest(req, res, next, previewOrder, 200);
}

export function placeOrder(req: Request, res: Response, next: NextFunction) {
  return respondToOrderRequest(req, res, next, createOrder, 201);
}
