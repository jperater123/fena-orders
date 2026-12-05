import type { OrderSummary } from "../types/order";
import { formatCurrency } from "../utils/currency";

interface CheckoutSummaryProps {
  summary: OrderSummary;
}

export default function CheckoutSummary({ summary }: CheckoutSummaryProps) {
  const money = (amount: number) => formatCurrency(amount, summary.currency);
  const discount = (amount: number) => amount === 0 ? money(0) : `−${money(amount)}`;

  return (
    <div>
      <p className="mb-4 text-sm text-slate-600">
        {summary.currency} · {summary.deliveryCountry === "GB" ? "United Kingdom" : "Ireland"}
      </p>
      <ul className="divide-y divide-slate-200 border-y border-slate-200">
        {summary.items.map((item) => (
          <li key={item.productId} className="py-4">
            <div className="flex items-start justify-between gap-4">
              <h3 className="font-medium text-slate-900">{item.productName}</h3>
              <span className="shrink-0 font-semibold tabular-nums">{money(item.totalMinor)}</span>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {item.quantity} × {money(item.unitPriceMinor)} each
            </p>
            <p className="mt-1 text-sm text-slate-600">
              Discount {discount(item.discountMinor)} · VAT {money(item.vatMinor)}
            </p>
            {item.backorderedQuantity > 0 && (
              <p className="mt-1 text-sm text-amber-800">
                Backordered quantity {item.backorderedQuantity}
              </p>
            )}
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-2 text-sm tabular-nums">
        <div className="flex justify-between gap-4">
          <dt>Subtotal</dt>
          <dd>{money(summary.subtotalMinor)}</dd>
        </div>
        {summary.couponCode && (
          <div className="flex justify-between gap-4">
            <dt>Coupon</dt>
            <dd className="break-all text-right">{summary.couponCode}</dd>
          </div>
        )}
        <div className="flex justify-between gap-4">
          <dt>Discount</dt>
          <dd>{discount(summary.discountMinor)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt>VAT ({summary.vatRateBasisPoints / 100}%)</dt>
          <dd>{money(summary.vatMinor)}</dd>
        </div>
        <div className="mt-3 flex justify-between gap-4 border-t border-slate-200 pt-3 text-base font-semibold">
          <dt>Total</dt>
          <dd>{money(summary.totalMinor)}</dd>
        </div>
      </dl>
    </div>
  );
}
