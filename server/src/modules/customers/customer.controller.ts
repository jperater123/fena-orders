import type { Request, Response, NextFunction } from "express";
import { lookupCheckoutCustomer } from "./customer.service";

export async function findCheckoutCustomer(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await lookupCheckoutCustomer(req.body?.email);

    switch (result.status) {
      case "invalid-email":
        res.status(400).json({
          success: false,
          message: "Enter a valid email address.",
        });
        return;
      case "customer-not-found":
        res.status(404).json({
          success: false,
          message: "No customer found with that email address.",
        });
        return;
      case "ambiguous-email":
        res.status(409).json({
          success: false,
          message: "More than one customer matches that email address.",
        });
        return;
      case "found": {
        const { deliveryCountry, orderCurrency } = result.customer;
        res.status(200).json({
          success: true,
          data: { deliveryCountry, orderCurrency },
        });
      }
    }
  } catch (error) {
    next(error);
  }
}
