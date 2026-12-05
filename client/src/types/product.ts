export type ProductCategory = "furniture" | "electronics";

export type OrderCurrency = "GBP" | "EUR";

export interface PriceList {
  gbpMinor?: number;
  eurMinor?: number;
}

export interface Product {
  id: string;
  name: string;
  shortDescription: string;
  inStock: number;
  allowSellingWhenOutOfStock: boolean;
  category: ProductCategory | null;
  priceList: PriceList;
}

export interface ProductListResponse {
  success: boolean;
  data: Product[];
}