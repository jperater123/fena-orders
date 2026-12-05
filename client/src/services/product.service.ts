import { apiRequest } from "./api";
import type {
  Product,
  ProductListResponse,
} from "../types/product";

export async function getProducts(): Promise<Product[]> {
  const response = await apiRequest<ProductListResponse>(
    "/api/products"
  );

  return response.data;
}