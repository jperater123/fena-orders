import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import OrderStatusBadge from "../components/OrderStatusBadge";
import { getOrders } from "../services/order.service";
import type { OrderListResponse } from "../types/order";
import { formatCurrency } from "../utils/currency";
import { formatOrderDate } from "../utils/order-date";

const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-40";

type OrderListResult = { key: string; response: OrderListResponse } | { key: string; error: string };

export default function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<OrderListResult>();
  const query = params.toString();
  const key = `${query}:${attempt}`;
  const current = result?.key === key ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    getOrders(new URLSearchParams(query), controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setResult({ key, response });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          const message = error instanceof TypeError ? "Unable to reach the server."
            : error instanceof Error ? error.message : "Unable to load orders.";
          setResult({ key, error: message });
        }
      });
    return () => controller.abort();
  }, [query, key]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const filters = new URLSearchParams();
    const email = String(form.get("customerEmail") ?? "").trim();
    const status = String(form.get("status") ?? "");
    if (email) filters.set("customerEmail", email);
    if (status) filters.set("status", status);
    setParams(filters);
  }

  function goToPage(page: number) {
    const next = new URLSearchParams(params);
    next.set("page", String(page));
    setParams(next);
  }

  return (
    <section className="mx-auto max-w-6xl">
      <h1 className="mb-5 text-2xl font-bold text-slate-900">Orders</h1>
      <form
        key={query}
        onSubmit={applyFilters}
        className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <label className="min-w-48 flex-1 text-sm font-medium text-slate-700">
          Customer email
          <input className={`mt-1 ${field}`} type="email" name="customerEmail" defaultValue={params.get("customerEmail") ?? ""} />
        </label>
        <label className="min-w-40 text-sm font-medium text-slate-700">
          Order status
          <select name="status" defaultValue={params.get("status") ?? ""} className={`mt-1 ${field}`}>
            <option value="">All statuses</option>
            <option value="PENDING_PAYMENT">Pending payment</option>
            <option value="PAID">Paid</option>
            <option value="EXPIRED">Expired</option>
            <option value="REFUNDED">Refunded</option>
          </select>
        </label>
        <button className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
          Apply filters
        </button>
        {(params.has("customerEmail") || params.has("status")) && (
          <button type="button" className={button} onClick={() => setParams({})}>Clear filters</button>
        )}
      </form>

      {!current ? (
        <p role="status" className="py-8 text-center text-sm text-slate-600">Loading orders…</p>
      ) : "error" in current ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">
          <p>{current.error}</p>
          <button className="mt-2 text-sm font-semibold underline" onClick={() => setAttempt((value) => value + 1)}>Retry</button>
        </div>
      ) : (
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
          {current.response.data.length === 0 ? (
            <p className="p-6 text-sm text-slate-600">No orders match these filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-184 text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <tr>
                    {["Order reference", "Customer", "Placed", "Order status", "Payment", "Total"].map((label) => (
                      <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {current.response.data.map((order) => (
                    <tr key={order.id} className="align-top">
                      <td className="px-4 py-3">
                        <Link
                          to={`/orders/${encodeURIComponent(order.id)}${query ? `?${query}` : ""}`}
                          className="block max-w-44 break-all font-medium text-blue-700 hover:underline"
                        >
                          {order.id}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{order.customer.name}</div>
                        <div className="break-all text-slate-600">{order.customer.email}</div>
                      </td>
                      <td className="px-4 py-3"><time dateTime={order.createdAt}>{formatOrderDate(order.createdAt)}</time></td>
                      <td className="px-4 py-3"><OrderStatusBadge status={order.status} /></td>
                      <td className="px-4 py-3"><OrderStatusBadge status={order.paymentStatus} /></td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium">{formatCurrency(order.totalMinor, order.currency)} {order.currency}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {current.response.pagination.total > 0 && (
            <nav aria-label="Order pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm">
              <p>Page {current.response.pagination.page} of {current.response.pagination.totalPages}</p>
              <div className="flex gap-2">
                <button className={button} disabled={current.response.pagination.page <= 1}
                  onClick={() => goToPage(current.response.pagination.page - 1)}>Previous</button>
                <button className={button} disabled={current.response.pagination.page >= current.response.pagination.totalPages}
                  onClick={() => goToPage(current.response.pagination.page + 1)}>Next</button>
              </div>
            </nav>
          )}
        </div>
      )}
    </section>
  );
}
