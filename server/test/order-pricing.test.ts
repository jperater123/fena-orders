import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateOrderPricing } from "../src/modules/orders/order-pricing.service";

const gbCustomer = { orderCurrency: "GBP", deliveryCountry: "GB" } as const;
const ieCustomer = { orderCurrency: "EUR", deliveryCountry: "IE" } as const;
const chair = { id: "chair", name: "Chair", gbpMinor: 125, eurMinor: 150 };

test("prices a GBP order, applies the line discount before VAT, and sums the lines", () => {
  const result = calculateOrderPricing(gbCustomer, [
    { product: chair, quantity: 2, discountPercentage: 10 },
    {
      product: { id: "mat", name: "Mat", gbpMinor: 99, eurMinor: null },
      quantity: 1,
    },
  ]);

  assert.deepEqual(result, {
    status: "priced",
    currency: "GBP",
    vatRateBasisPoints: 2_000,
    subtotalMinor: 349,
    discountMinor: 25,
    vatMinor: 65,
    totalMinor: 389,
    items: [
      {
        productId: "chair",
        productName: "Chair",
        quantity: 2,
        unitPriceMinor: 125,
        subtotalMinor: 250,
        discountMinor: 25,
        vatMinor: 45,
        totalMinor: 270,
      },
      {
        productId: "mat",
        productName: "Mat",
        quantity: 1,
        unitPriceMinor: 99,
        subtotalMinor: 99,
        discountMinor: 0,
        vatMinor: 20,
        totalMinor: 119,
      },
    ],
  });
});

test("rounds a half-cent of EUR VAT up and selects currency independently of VAT", () => {
  const eurResult = calculateOrderPricing(ieCustomer, [
    { product: chair, quantity: 1 },
  ]);
  assert.equal(eurResult.status, "priced");
  assert.equal(eurResult.currency, "EUR");
  assert.equal(eurResult.vatMinor, 35);
  assert.equal(eurResult.totalMinor, 185);

  const gbpResult = calculateOrderPricing(
    { ...ieCustomer, orderCurrency: "GBP" },
    [{ product: chair, quantity: 1 }]
  );
  assert.equal(gbpResult.status, "priced");
  assert.equal(gbpResult.currency, "GBP");
  assert.equal(gbpResult.vatRateBasisPoints, 2_300);
  assert.equal(gbpResult.totalMinor, 154);
});

test("rounds a half-cent discount up before calculating VAT", () => {
  const result = calculateOrderPricing(ieCustomer, [
    { product: { ...chair, eurMinor: 105 }, quantity: 1, discountPercentage: 10 },
  ]);
  assert.equal(result.status, "priced");
  assert.equal(result.discountMinor, 11);
  assert.equal(result.vatMinor, 22);
  assert.equal(result.totalMinor, 116);
});

test("checks the requested currency and accepts zero-priced items", () => {
  const item = { product: { ...chair, eurMinor: null }, quantity: 1 };
  assert.deepEqual(calculateOrderPricing(ieCustomer, [item]), {
    status: "missing-price",
    productId: "chair",
    currency: "EUR",
  });
  const free = calculateOrderPricing(gbCustomer, [
    { ...item, product: { ...item.product, gbpMinor: 0 } },
  ]);
  assert.equal(free.status, "priced");
  assert.equal(free.totalMinor, 0);
});

test("rejects invalid inputs and amounts that would overflow the database fields", () => {
  assert.equal(calculateOrderPricing(gbCustomer, []).status, "empty-order");
  assert.equal(
    calculateOrderPricing(gbCustomer, [{ product: chair, quantity: 0 }]).status,
    "invalid-quantity"
  );
  assert.equal(
    calculateOrderPricing(gbCustomer, [
      { product: { ...chair, gbpMinor: -1 }, quantity: 1 },
    ]).status,
    "invalid-price"
  );
  assert.equal(
    calculateOrderPricing(gbCustomer, [
      { product: chair, quantity: 1, discountPercentage: 101 },
    ]).status,
    "invalid-discount"
  );
  const large = { product: { ...chair, gbpMinor: 1_000_000_000 }, quantity: 1 };
  const secondLarge = { ...large, product: { ...large.product, id: "desk" } };
  assert.equal(
    calculateOrderPricing(gbCustomer, [large, secondLarge]).status,
    "amount-too-large"
  );
});
