import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import CheckoutSummary from "../components/CheckoutSummary";
import OrderStatusBadge from "../components/OrderStatusBadge";
import { getOrder, sendOrderAction, type OrderAction } from "../services/order.service";
import type { OrderDetail } from "../types/order";
import { formatCurrency } from "../utils/currency";
import { formatOrderDate } from "../utils/order-date";

const panel = "min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm";
const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50";
const primary = "rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50";
const danger = "rounded-lg bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50";
const actionMessages = {
  success: "Payment succeeded.",
  failure: "The failed attempt was recorded. You can retry before the deadline.",
  refund: "Full refund completed.",
};

function describeError(error: unknown, fallback: string) {
  if (error instanceof TypeError) return "Unable to reach the server. Please try again.";
  return error instanceof Error ? error.message : fallback;
}

function History({ order }: { order: OrderDetail }) {
  return (
    <>
      <section className={panel} aria-labelledby="payment-history">
        <h2 id="payment-history" className="mb-3 text-lg font-semibold">Payment history</h2>
        {order.payments.length === 0 ? (
          <p className="text-sm text-slate-600">No payment attempts recorded.</p>
        ) : (
          <ul className="divide-y divide-slate-200 text-sm">
            {order.payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{formatCurrency(payment.amountMinor, payment.currency)} · <time dateTime={payment.attemptedAt}>{formatOrderDate(payment.attemptedAt)}</time></span>
                <OrderStatusBadge status={payment.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={panel} aria-labelledby="refund-history">
        <h2 id="refund-history" className="mb-3 text-lg font-semibold">Refund history</h2>
        {order.refunds.length === 0 ? (
          <p className="text-sm text-slate-600">No refunds recorded.</p>
        ) : (
          <ul className="divide-y divide-slate-200 text-sm">
            {order.refunds.map((refund) => (
              <li key={refund.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{formatCurrency(refund.amountMinor, refund.currency)} · <time dateTime={refund.processedAt}>{formatOrderDate(refund.processedAt)}</time></span>
                <OrderStatusBadge status={refund.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={panel} aria-labelledby="confirmation-history">
        <h2 id="confirmation-history" className="mb-3 text-lg font-semibold">Confirmation email</h2>
        {order.notification ? (
          <div className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <OrderStatusBadge status={order.notification.status} />
              <span>{order.notification.attemptCount} {order.notification.attemptCount === 1 ? "attempt" : "attempts"}</span>
            </div>
            {order.notification.sentAt && <p>Simulated delivery on {formatOrderDate(order.notification.sentAt)}.</p>}
            {order.notification.lastError && <p className="break-words text-red-800">{order.notification.lastError}</p>}
            {order.notification.attempts.length > 0 && (
              <ul className="divide-y divide-slate-200">
                {order.notification.attempts.map((attempt) => (
                  <li key={attempt.number} className="py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>Attempt {attempt.number} · <time dateTime={attempt.startedAt}>{formatOrderDate(attempt.startedAt)}</time></span>
                      <OrderStatusBadge status={attempt.status} />
                    </div>
                    {attempt.error && <p className="mt-1 break-words text-red-800">{attempt.error}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : <p className="text-sm text-slate-600">No confirmation queued.</p>}
      </section>
    </>
  );
}

type DetailResult = { version: number; order: OrderDetail } | { version: number; error: string };

function OrderDetails({ id }: { id: string }) {
  const { search } = useLocation();
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<DetailResult>();
  const [pendingAction, setPendingAction] = useState<OrderAction>();
  const [confirmRefund, setConfirmRefund] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const requestKeys = useRef<Partial<Record<OrderAction, string>>>({});
  const order = result && "order" in result ? result.order : undefined;
  const refreshing = result?.version !== version;
  const busy = pendingAction !== undefined || refreshing;
  const tracking = order?.status === "PENDING_PAYMENT"
    || order?.notification?.status === "PENDING"
    || order?.notification?.status === "PROCESSING";

  useEffect(() => {
    const controller = new AbortController();
    getOrder(id, controller.signal)
      .then((order) => {
        if (!controller.signal.aborted) setResult({ version, order });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ version, error: describeError(error, "Unable to load the order.") });
        }
      });
    return () => controller.abort();
  }, [id, version]);

  useEffect(() => {
    if (!tracking || refreshing || pendingAction) return;
    const timer = setTimeout(() => setVersion((value) => value + 1), 5_000);
    return () => clearTimeout(timer);
  }, [tracking, refreshing, pendingAction, version]);

  async function perform(action: OrderAction) {
    if (busy) return;
    setPendingAction(action);
    setConfirmRefund(false);
    setNotice("");
    setActionError("");
    try {
      const key = requestKeys.current[action] ?? crypto.randomUUID();
      requestKeys.current[action] = key;
      await sendOrderAction(id, action, key);
      delete requestKeys.current[action];
      setNotice(actionMessages[action]);
    } catch (error) {
      setActionError(describeError(error, "Unable to complete the action."));
    } finally {
      setVersion((value) => value + 1);
      setPendingAction(undefined);
    }
  }

  return (
    <section className="mx-auto max-w-6xl">
      <Link to={`/orders${search}`} className="mb-4 inline-block text-sm font-medium text-blue-700 hover:underline">← Back to orders</Link>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900">Order details</h1>
          <p className="mt-1 break-all text-sm text-slate-600">{id}</p>
        </div>
        {order && (
          <button className={button} disabled={busy} onClick={() => setVersion((value) => value + 1)}>
            Refresh
          </button>
        )}
      </div>

      {!order ? (
        result && "error" in result && !refreshing ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">
            <p>{result.error}</p>
            <button className="mt-2 text-sm font-semibold underline" onClick={() => setVersion((value) => value + 1)}>Retry</button>
          </div>
        ) : <p role="status" className="py-8 text-center text-sm text-slate-600">Loading order…</p>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <div className="min-w-0 space-y-5">
            <section className={panel} aria-labelledby="order-state">
              <h2 id="order-state" className="mb-3 text-lg font-semibold">Customer and status</h2>
              <p className="font-medium">{order.customer.name}</p>
              <p className="break-all text-sm text-slate-600">{order.customer.email}</p>
              <p className="mt-2 text-sm text-slate-600">Placed {formatOrderDate(order.createdAt)}</p>
              <dl className="mt-3 flex flex-wrap gap-4 text-sm">
                <div><dt className="mb-1 text-slate-600">Order</dt><dd><OrderStatusBadge status={order.status} /></dd></div>
                <div><dt className="mb-1 text-slate-600">Payment</dt><dd><OrderStatusBadge status={order.paymentStatus} /></dd></div>
              </dl>
              {order.status === "PENDING_PAYMENT" &&
                <p className="mt-3 text-sm text-slate-600">Payment deadline {formatOrderDate(order.expiresAt)}</p>}
              {(order.allowedActions.canSimulatePayment || order.allowedActions.canRefund || notice || actionError) && (
                <div className="mt-4 border-t border-slate-200 pt-4">
                  {notice && <p role="status" className="mb-3 rounded-lg bg-green-50 p-3 text-sm text-green-900">{notice}</p>}
                  {actionError && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-900">{actionError}</p>}
                  {order.allowedActions.canSimulatePayment && (
                    <div className="flex flex-wrap gap-2">
                      <button className={primary} disabled={busy} onClick={() => void perform("success")}>Simulate successful payment</button>
                      <button className={button} disabled={busy} onClick={() => void perform("failure")}>Simulate failed payment</button>
                    </div>
                  )}
                  {order.allowedActions.canRefund && (
                    confirmRefund ? (
                      <div className="rounded-lg bg-red-50 p-3">
                        <p className="mb-3 text-sm text-red-900">
                          Simulate a full refund of {formatCurrency(order.totalMinor, order.currency)}?
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button className={danger} disabled={busy} onClick={() => void perform("refund")}>Confirm full refund</button>
                          <button className={button} onClick={() => setConfirmRefund(false)}>Cancel</button>
                        </div>
                      </div>
                    ) : <button className={danger} disabled={busy} onClick={() => setConfirmRefund(true)}>Simulate full refund</button>
                  )}
                  {pendingAction && <p role="status" className="mt-2 text-sm text-slate-600">Saving…</p>}
                </div>
              )}
            </section>
            <section className={panel} aria-labelledby="order-breakdown">
              <h2 id="order-breakdown" className="mb-3 text-lg font-semibold">Order breakdown</h2>
              <CheckoutSummary summary={{ ...order, deliveryCountry: order.customer.deliveryCountry }} />
            </section>
          </div>
          <div className="min-w-0 space-y-5"><History order={order} /></div>
        </div>
      )}
    </section>
  );
}

export default function OrderDetailsPage() {
  const { id } = useParams<{ id: string }>();
  return id ? <OrderDetails key={id} id={id} /> : null;
}
