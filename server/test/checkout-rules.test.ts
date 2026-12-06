import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCouponRules } from "../src/modules/orders/order-coupon.service";
import { getStockHold } from "../src/modules/orders/order-inventory.service";
import { normalizeOrderItems } from "../src/modules/orders/order-items";
import { paymentEligibility, refundEligibility } from "../src/modules/orders/order-lifecycle";

const coupon = {
  code: "FURN20",
  expired: false,
  category: "furniture",
  discountPercentage: 20,
} as const;
const items = [
  { product: { id: "chair", name: "Chair", category: "furniture", gbpMinor: 500, eurMinor: 600 }, quantity: 1 },
  { product: { id: "keyboard", name: "Keyboard", category: "electronics", gbpMinor: 300, eurMinor: 350 }, quantity: 2 },
  { product: { id: "mat", name: "Mat", category: null, gbpMinor: 100, eurMinor: null }, quantity: 1 },
] as const;

test("rejects expired coupons, out-of-range rates, and categories absent from the order", () => {
  assert.equal(applyCouponRules({ ...coupon, expired: true }, items).status, "coupon-expired");
  for (const discountPercentage of [-1, 10.5, 101]) {
    assert.equal(
      applyCouponRules({ ...coupon, discountPercentage }, items).status,
      "invalid-coupon-percentage"
    );
  }
  assert.equal(applyCouponRules(coupon, items.slice(1)).status, "coupon-ineligible");
  assert.equal(applyCouponRules({ ...coupon, category: null }, []).status, "coupon-ineligible");
});

test("applies discounts only to eligible lines and includes uncategorized items with a general coupon", () => {
  const category = applyCouponRules(coupon, items);
  assert.equal(category.status, "ready");
  assert.deepEqual(category.items.map(({ discountPercentage }) => discountPercentage), [20, 0, 0]);
  const general = applyCouponRules({ ...coupon, category: null, discountPercentage: 100 }, items);
  assert.equal(general.status, "ready");
  assert.deepEqual(general.items.map(({ discountPercentage }) => discountPercentage), [100, 100, 100]);
});

test("merges duplicate product quantities before checking stock", () => {
  assert.deepEqual(normalizeOrderItems([
    { productId: "chair", quantity: 2 },
    { productId: "keyboard", quantity: 1 },
    { productId: " chair ", quantity: 3 },
  ]), {
    status: "valid",
    items: [{ productId: "chair", quantity: 5 }, { productId: "keyboard", quantity: 1 }],
  });
});

test("rejects empty orders, malformed lines, invalid quantities, and combined overflow", () => {
  for (const request of [null, {}, [], [null], [{ productId: " " }], [{ productId: 42, quantity: 1 }]]) {
    assert.equal(normalizeOrderItems(request).status, "invalid-items");
  }
  for (const quantity of [0, -1, 1.5, "2", Infinity, 2_147_483_648]) {
    assert.equal(normalizeOrderItems([{ productId: "chair", quantity }]).status, "invalid-items");
  }
  assert.equal(normalizeOrderItems([
    { productId: "chair", quantity: 2_147_483_647 }, { productId: "chair", quantity: 1 },
  ]).status, "invalid-items");
});

test("holds available units and permits a shortfall only when backorders are allowed", () => {
  const product = { inStock: 2, allowSellingWhenOutOfStock: false };
  assert.deepEqual(getStockHold(product, 2), { status: "available", reservedQuantity: 2 });
  assert.deepEqual(getStockHold(product, 3), { status: "insufficient-stock", availableQuantity: 2 });
  const backorder = { ...product, allowSellingWhenOutOfStock: true };
  assert.deepEqual(getStockHold(backorder, 3), { status: "available", reservedQuantity: 2 });
  assert.deepEqual(getStockHold({ ...backorder, inStock: -1 }, 3), { status: "available", reservedQuantity: 0 });
});

test("accepts pending payment only before the exact deadline", () => {
  const expiresAt = new Date("2026-12-06T04:10:00.000Z");
  const order = { status: "PENDING_PAYMENT", expiresAt } as const;
  const before = new Date(expiresAt.getTime() - 1);
  assert.equal(paymentEligibility(order, before), "payable");
  assert.equal(paymentEligibility(order, expiresAt), "expired");
  assert.equal(paymentEligibility(order, new Date(expiresAt.getTime() + 1)), "expired");
  assert.equal(paymentEligibility({ ...order, status: "EXPIRED" }, before), "expired");
  for (const status of ["PAID", "REFUNDED"] as const) {
    assert.equal(paymentEligibility({ ...order, status }, before), "not-payable");
  }
});

test("requires a paid order with a successful capture for refund eligibility", () => {
  assert.equal(refundEligibility("PAID", true), "refundable");
  assert.equal(refundEligibility("PAID", false), "payment-not-refundable");
  for (const status of ["PENDING_PAYMENT", "EXPIRED", "REFUNDED"] as const) {
    assert.equal(refundEligibility(status, true), "order-not-refundable");
  }
});
