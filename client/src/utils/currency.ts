import type { OrderCurrency } from "../types/product";

export function formatCurrency(
  amountMinor: number,
  currency: OrderCurrency
): string {
  const locale = currency === "GBP" ? "en-GB" : "en-IE";

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}