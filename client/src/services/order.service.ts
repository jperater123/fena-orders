import type { CheckoutInput, CreatedOrder, OrderDetail, OrderListResponse, OrderSummary } from "../types/order";
import { apiRequest } from "./api";

async function sendOrderRequest<T>(path: string, input: CheckoutInput) {
  const response = await apiRequest<{ data: T }>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return response.data;
}

export function previewCheckout(input: CheckoutInput) {
  return sendOrderRequest<OrderSummary>("/api/orders/preview", input);
}

export function submitCheckout(input: CheckoutInput) {
  return sendOrderRequest<CreatedOrder>("/api/orders", input);
}

export function getOrders(filters: URLSearchParams, signal: AbortSignal) {
  return apiRequest<OrderListResponse>(`/api/orders?${filters}`, { signal });
}

export async function getOrder(id: string, signal: AbortSignal) {
  const response = await apiRequest<{ data: OrderDetail }>(
    `/api/orders/${encodeURIComponent(id)}`, { signal }
  );
  return response.data;
}

export type OrderAction = "success" | "failure" | "refund";

export function sendOrderAction(id: string, action: OrderAction, key: string) {
  const path = action === "refund" ? "refunds/simulate" : "payments/simulate";
  return apiRequest<unknown>(`/api/orders/${encodeURIComponent(id)}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(action === "refund" ? {} : { outcome: action }),
  });
}
