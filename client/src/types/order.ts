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

export type OrderStatus = "PENDING_PAYMENT" | "PAID" | "EXPIRED" | "REFUNDED";
export type PaymentStatus = "PENDING" | "SUCCEEDED" | "FAILED" | "EXPIRED" | "REFUNDED";

interface OrderCustomer {
  name: string;
  email: string;
  deliveryCountry: OrderSummary["deliveryCountry"];
}

export interface OrderListItem {
  id: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customer: OrderCustomer;
  currency: OrderCurrency;
  totalMinor: number;
  createdAt: string;
}

export interface OrderListResponse {
  data: OrderListItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface OrderDetail extends OrderListItem, Omit<OrderSummary, "deliveryCountry"> {
  expiresAt: string;
  paidAt: string | null;
  expiredAt: string | null;
  refundedAt: string | null;
  allowedActions: { canSimulatePayment: boolean; canRefund: boolean };
  payments: Array<{
    id: string;
    status: Exclude<PaymentStatus, "PENDING">;
    amountMinor: number;
    currency: OrderCurrency;
    attemptedAt: string;
  }>;
  refunds: Array<{
    id: string;
    status: "SUCCEEDED" | "FAILED";
    amountMinor: number;
    currency: OrderCurrency;
    processedAt: string;
  }>;
  notification: {
    status: "PENDING" | "PROCESSING" | "SENT" | "FAILED";
    attemptCount: number;
    lastError: string | null;
    sentAt: string | null;
    nextAttemptAt: string | null;
    attempts: Array<{
      number: number;
      status: "PROCESSING" | "SENT" | "FAILED" | "CLAIM_EXPIRED";
      startedAt: string;
      error: string | null;
    }>;
  } | null;
}
