import type { OrderCurrency } from "./product";

export interface CheckoutInput {
  email: string;
  couponCode?: string;
  items: Array<{ productId: string; quantity: number }>;
}

export interface OrderSummary {
  currency: OrderCurrency;
  deliveryCountry: "GB" | "IE";
  couponCode: string | null;
  subtotalMinor: number;
  discountMinor: number;
  vatRateBasisPoints: number;
  vatMinor: number;
  totalMinor: number;
  items: Array<{
    productId: string;
    productName: string;
    quantity: number;
    unitPriceMinor: number;
    discountMinor: number;
    vatMinor: number;
    totalMinor: number;
    backorderedQuantity: number;
  }>;
}

export interface CreatedOrder extends OrderSummary {
  id: string;
  status: "PENDING_PAYMENT";
  expiresAt: string;
}
