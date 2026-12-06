import type { NextFunction, Request, Response } from "express";
import { createOrder, OrderCreationError, previewOrder } from "./order.service";
import { findOrderDetails, listOrders, OrderQueryError } from "./order-query.service";

export async function getOrders(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listOrders(req.query);
    res.json({ success: true, ...result });
  } catch (error) {
    if (error instanceof OrderQueryError) {
      res.status(400).json({ success: false, code: "invalid-order-filters", message: error.message });
      return;
    }
    next(error);
  }
}

export async function getOrderDetails(req: Request<{ id: string }>, res: Response, next: NextFunction) {
  try {
    const order = await findOrderDetails(req.params.id);
    if (!order) {
      res.status(404).json({
        success: false, code: "order-not-found", message: "That order was not found.",
      });
      return;
    }
    res.json({ success: true, data: order });
  } catch (error) {
    next(error);
  }
}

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
