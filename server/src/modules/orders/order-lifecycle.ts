import type { Order } from "@prisma/client";

export function paymentDeadlinePassed(expiresAt: Date, now: Date) {
  return expiresAt <= now;
}

export function paymentEligibility(
  order: Pick<Order, "status" | "expiresAt">,
  now: Date
) {
  if (order.status === "EXPIRED") return "expired";
  if (order.status !== "PENDING_PAYMENT") return "not-payable";
  return paymentDeadlinePassed(order.expiresAt, now) ? "expired" : "payable";
}

export function refundEligibility(status: Order["status"], hasSuccessfulPayment: boolean) {
  if (status !== "PAID") return "order-not-refundable";
  return hasSuccessfulPayment ? "refundable" : "payment-not-refundable";
}
