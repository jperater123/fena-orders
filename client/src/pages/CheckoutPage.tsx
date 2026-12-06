import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import CheckoutSummary from "../components/CheckoutSummary";
import { previewCheckout, submitCheckout } from "../services/order.service";
import { getProducts } from "../services/product.service";
import type { CheckoutInput, CreatedOrder, OrderSummary } from "../types/order";
import type { Product } from "../types/product";

type DraftItem = { product: Product; quantity: string };
type CheckoutReview = { input: CheckoutInput; summary: OrderSummary };

const fieldClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-2 focus:outline-offset-2 focus:outline-blue-600 disabled:bg-slate-100";
const primaryButtonClass =
  "rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass =
  "rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof TypeError) {
    return "Unable to reach the server. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : fallback;
}

function CheckoutPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [email, setEmail] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [productId, setProductId] = useState("");
  const [items, setItems] = useState<DraftItem[]>([]);
  const [review, setReview] = useState<CheckoutReview | null>(null);
  const [created, setCreated] = useState<CreatedOrder | null>(null);
  const [pending, setPending] = useState<"review" | "submit" | null>(null);
  const [reviewError, setReviewError] = useState("");
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    let active = true;
    getProducts()
      .then((data) => {
        if (active) setProducts(data);
      })
      .catch(() => {
        if (active) setCatalogError("Unable to load products. Please try again.");
      });
    return () => {
      active = false;
    };
  }, [catalogAttempt]);

  function reloadProducts() {
    setProducts(null);
    setCatalogError("");
    setCatalogAttempt((previous) => previous + 1);
  }

  function clearReview() {
    setReview(null);
    setReviewError("");
    setSubmitError("");
  }

  function addProduct() {
    const product = products?.find((entry) => entry.id === productId);
    if (!product) return;
    setItems((previous) => [...previous, { product, quantity: "1" }]);
    setProductId("");
    clearReview();
  }

  async function requestReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    clearReview();
    if (items.length === 0) {
      setReviewError("Add at least one product to review your order.");
      return;
    }

    const input: CheckoutInput = {
      email: email.trim(),
      couponCode: couponCode.trim() || undefined,
      items: items.map(({ product, quantity }) => ({
        productId: product.id,
        quantity: Number(quantity),
      })),
    };

    setPending("review");
    try {
      const summary = await previewCheckout(input);
      setReview({ input, summary });
    } catch (error) {
      setReviewError(errorMessage(error, "Unable to review the order."));
    } finally {
      setPending(null);
    }
  }

  async function placeOrder() {
    if (!review || pending) return;

    setSubmitError("");
    setPending("submit");
    try {
      setCreated(await submitCheckout(review.input));
    } catch (error) {
      setSubmitError(errorMessage(error, "Unable to place the order."));
    } finally {
      setPending(null);
    }
  }

  function startAnotherOrder() {
    setCreated(null);
    setItems([]);
    setEmail("");
    setCouponCode("");
    setProductId("");
    clearReview();
    reloadProducts();
  }

  if (created) {
    return (
      <section className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div role="status" className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900">Order placed</h1>
          <p className="mt-2 text-sm text-slate-600">
            Order reference <span className="break-all font-semibold text-slate-900">{created.id}</span>
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Pending payment · Deadline{" "}
            <time dateTime={created.expiresAt}>{new Date(created.expiresAt).toLocaleString()}</time>
          </p>
        </div>
        <CheckoutSummary summary={created} />
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to={`/orders/${encodeURIComponent(created.id)}`} className={primaryButtonClass}>View order</Link>
          <button type="button" className={secondaryButtonClass} onClick={startAnotherOrder}>Start another order</button>
        </div>
      </section>
    );
  }

  const remainingProducts = products?.filter(
    (product) => !items.some((item) => item.product.id === product.id)
  );

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="mb-6 text-2xl font-bold text-slate-900">Checkout</h1>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(21rem,0.85fr)]">
        <form
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
          onSubmit={requestReview}
          aria-busy={pending === "review"}
        >
          <fieldset disabled={pending !== null}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="checkout-email" className="mb-1 block text-sm font-medium">Customer email</label>
                <input
                  id="checkout-email"
                  className={fieldClass}
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => { setEmail(event.target.value); clearReview(); }}
                />
              </div>
              <div>
                <label htmlFor="checkout-coupon" className="mb-1 block text-sm font-medium">Coupon code (optional)</label>
                <input
                  id="checkout-coupon"
                  className={fieldClass}
                  value={couponCode}
                  onChange={(event) => { setCouponCode(event.target.value); clearReview(); }}
                />
              </div>
            </div>

            <h2 className="mb-3 mt-6 text-lg font-semibold text-slate-900">Products</h2>
            {catalogError ? (
              <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                <p>{catalogError}</p>
                <button type="button" onClick={reloadProducts} className="mt-1 font-semibold underline">Retry</button>
              </div>
            ) : !products ? (
              <p role="status" className="text-sm text-slate-600">Loading products…</p>
            ) : products.length === 0 ? (
              <p className="text-sm text-slate-600">No products are available.</p>
            ) : (
              <div>
                <label htmlFor="checkout-product" className="mb-1 block text-sm font-medium">Choose a product</label>
                <div className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
                  <select
                    id="checkout-product"
                    className={fieldClass}
                    disabled={remainingProducts?.length === 0}
                    value={productId}
                    onChange={(event) => setProductId(event.target.value)}
                  >
                    <option value="">Select a product</option>
                    {remainingProducts?.map((product) => (
                      <option
                        key={product.id}
                        value={product.id}
                        disabled={product.inStock <= 0 && !product.allowSellingWhenOutOfStock}
                      >
                        {product.name} {product.inStock <= 0 && (product.allowSellingWhenOutOfStock ? "· Backorder" : "· Out of stock")}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={`${secondaryButtonClass} shrink-0`}
                    disabled={!productId}
                    onClick={addProduct}
                  >
                    Add product
                  </button>
                </div>
              </div>
            )}

            {items.length > 0 && (
              <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
                {items.map(({ product, quantity }) => (
                  <li key={product.id} className="flex flex-wrap items-center gap-3 py-3">
                    <p className="min-w-24 flex-1 font-medium text-slate-900">{product.name}</p>
                    <div>
                      <label htmlFor={`quantity-${product.id}`} className="mb-1 block text-xs text-slate-600">
                        Quantity <span className="sr-only">for {product.name}</span>
                      </label>
                      <input
                        id={`quantity-${product.id}`}
                        className="w-20 rounded-lg border border-slate-300 px-2 py-1.5"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={quantity}
                        onChange={(event) => {
                          const value = event.target.value;
                          setItems((previous) => previous.map((item) =>
                            item.product.id === product.id ? { ...item, quantity: value } : item
                          ));
                          clearReview();
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      className="rounded px-1 py-2 text-sm font-medium text-slate-700 underline hover:text-red-700"
                      aria-label={`Remove ${product.name}`}
                      onClick={() => {
                        setItems((previous) => previous.filter((item) => item.product.id !== product.id));
                        clearReview();
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {reviewError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{reviewError}</p>}
            <button type="submit" className={`mt-5 ${primaryButtonClass}`}>
              {pending === "review" ? "Reviewing…" : "Review order"}
            </button>
          </fieldset>
        </form>

        <section aria-labelledby="checkout-summary" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 id="checkout-summary" className="mb-3 text-lg font-semibold text-slate-900">Order review</h2>
          {review ? (
            <>
              <CheckoutSummary summary={review.summary} />
              <p className="mt-4 text-sm text-slate-600">Prices and availability are checked again when you place the order.</p>
              {submitError && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{submitError}</p>}
              <button
                type="button"
                className={`mt-4 w-full ${primaryButtonClass}`}
                disabled={pending !== null}
                onClick={placeOrder}
              >
                {pending === "submit" ? "Placing order…" : "Place order"}
              </button>
            </>
          ) : (
            <p className="text-sm text-slate-600">Review your order to see the prices, discount, and VAT.</p>
          )}
        </section>
      </div>
    </div>
  );
}

export default CheckoutPage;
