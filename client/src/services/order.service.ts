import type { CheckoutInput, CreatedOrder, OrderSummary } from "../types/order";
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
