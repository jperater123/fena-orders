import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { getProducts } from "./product.service";

export async function listProducts(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const products = await getProducts();

    res.status(200).json({
      success: true,
      data: products,
    });
  } catch (error) {
    next(error);
  }
}