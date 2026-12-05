import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { applyOrderCoupon } from "../src/modules/orders/order-coupon.service";
import { calculateOrderPricing } from "../src/modules/orders/order-pricing.service";

const chair = {
  product: { id: "chair", name: "Chair", category: "furniture", gbpMinor: 100, eurMinor: 120 },
  quantity: 2,
} as const;
const keyboard = {
  product: { id: "keyboard", name: "Keyboard", category: "electronics", gbpMinor: 150, eurMinor: 180 },
  quantity: 1,
} as const;
const mat = {
  product: { id: "mat", name: "Mat", category: null, gbpMinor: 75, eurMinor: 90 },
  quantity: 1,
} as const;
const items = [chair, keyboard, mat];

after(() => prisma.$disconnect());

test("checkout coupon eligibility against PostgreSQL", async (context) => {
  const rollback = new Error("Roll back coupon fixtures");
  const tag = randomUUID();

  await assert.rejects(prisma.$transaction(async (transaction) => {
    const customer = await transaction.customer.create({
      data: {
        name: "Coupon test customer",
        email: `coupon-test-${tag}@example.com`,
        deliveryCountry: "GB",
        orderCurrency: "GBP",
      },
    });
    const other = await transaction.customer.create({
      data: {
        name: "Other coupon test customer",
        email: `other-coupon-test-${tag}@example.com`,
        deliveryCountry: "GB",
        orderCurrency: "GBP",
      },
    });
    const customerId = customer.id;
    await transaction.discountCoupon.createMany({
      data: [
        { customerId, code: "FURN20", discountPercentage: 20, category: "furniture" },
        { customerId, code: "SAVE10", discountPercentage: 10 },
        { customerId, code: "EXPIRED", discountPercentage: 15, expired: true },
        { customerId, code: "TOO_HIGH", discountPercentage: 101 },
        { customerId, code: "NEGATIVE", discountPercentage: -1 },
        { customerId, code: "FREE_FURNITURE", discountPercentage: 100, category: "furniture" },
        { customerId, code: "ZERO", discountPercentage: 0 },
        { customerId: other.id, code: "OTHER_ONLY", discountPercentage: 15 },
        { customerId: other.id, code: "SAVE10", discountPercentage: 5 },
      ],
    });

    await context.test("an omitted or blank code prices every line without a discount", async () => {
      for (const input of [undefined, null, "  "]) {
        const result = await applyOrderCoupon(transaction, customerId, input, items);
        assert.equal(result.status, "ready");
        assert.equal(result.couponCode, null);
        assert.deepEqual(result.items.map(({ discountPercentage }) => discountPercentage), [0, 0, 0]);
      }
    });

    await context.test("a category coupon discounts only matching lines before VAT", async () => {
      const result = await applyOrderCoupon(transaction, customerId, "  FURN20  ", items);
      assert.equal(result.status, "ready");
      assert.equal(result.couponCode, "FURN20");
      assert.deepEqual(result.items.map(({ discountPercentage }) => discountPercentage), [20, 0, 0]);
      const pricing = calculateOrderPricing(customer, result.items);
      assert.equal(pricing.status, "priced");
      assert.deepEqual(pricing.items.map(({ discountMinor }) => discountMinor), [40, 0, 0]);
      assert.deepEqual(pricing.items.map(({ vatMinor }) => vatMinor), [32, 30, 15]);
      assert.equal(pricing.totalMinor, 462);
    });

    await context.test("a category-neutral code applies to every item and is scoped to its owner", async () => {
      const result = await applyOrderCoupon(transaction, customerId, "SAVE10", items);
      const otherResult = await applyOrderCoupon(transaction, other.id, "SAVE10", items);
      assert.equal(result.status, "ready");
      assert.equal(otherResult.status, "ready");
      assert.deepEqual(result.items.map(({ discountPercentage }) => discountPercentage), [10, 10, 10]);
      assert.deepEqual(otherResult.items.map(({ discountPercentage }) => discountPercentage), [5, 5, 5]);
    });

    await context.test("rejects unknown, foreign, expired, malformed, and ineligible codes", async () => {
      for (const input of ["UNKNOWN", "OTHER_ONLY", "furn20"]) {
        const result = await applyOrderCoupon(transaction, customerId, input, items);
        assert.equal(result.status, "coupon-not-found");
      }
      const expired = await applyOrderCoupon(transaction, customerId, "EXPIRED", items);
      assert.equal(expired.status, "coupon-expired");
      const malformed = await applyOrderCoupon(transaction, customerId, 20, items);
      assert.equal(malformed.status, "invalid-coupon-code");
      const ineligible = await applyOrderCoupon(transaction, customerId, "FURN20", [keyboard, mat]);
      assert.equal(ineligible.status, "coupon-ineligible");
    });

    await context.test("allows zero through 100 percent and caps discounts at the eligible subtotal", async () => {
      for (const input of ["NEGATIVE", "TOO_HIGH"]) {
        const result = await applyOrderCoupon(transaction, customerId, input, items);
        assert.equal(result.status, "invalid-coupon-percentage");
      }
      const zero = await applyOrderCoupon(transaction, customerId, "ZERO", items);
      assert.equal(zero.status, "ready");
      assert.deepEqual(zero.items.map(({ discountPercentage }) => discountPercentage), [0, 0, 0]);
      const full = await applyOrderCoupon(transaction, customerId, "FREE_FURNITURE", items);
      assert.equal(full.status, "ready");
      const pricing = calculateOrderPricing(customer, full.items);
      assert.equal(pricing.status, "priced");
      assert.equal(pricing.discountMinor, 200);
      assert.equal(pricing.items[0].totalMinor, 0);
      assert.equal(pricing.totalMinor, 270);
    });

    throw rollback;
  }), (error) => error === rollback);

  const remaining = await prisma.customer.count({
    where: { email: { in: [`coupon-test-${tag}@example.com`, `other-coupon-test-${tag}@example.com`] } },
  });
  assert.equal(remaining, 0);
});
