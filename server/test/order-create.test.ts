import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, test } from "node:test";
import app from "../src/app";
import { prisma } from "../src/lib/prisma";

after(() => prisma.$disconnect());

test("POST /api/orders against PostgreSQL", async (context) => {
  const tag = `order-test-${randomUUID()}`;
  const email = `${tag}@example.com`;
  const chairId = `${tag}-chair`;
  const keyboardId = `${tag}-keyboard`;
  const euroOnlyId = `${tag}-euro-only`;
  const lastUnitId = `${tag}-last-unit`;
  const productIds = [chairId, keyboardId, euroOnlyId, lastUnitId];
  const customer = await prisma.customer.create({
    data: {
      email,
      name: "Order test customer",
      deliveryCountry: "GB",
      orderCurrency: "GBP",
    },
  });
  const euroEmail = `${tag}-eur@example.com`;
  const server = app.listen(0, "127.0.0.1");

  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = `http://127.0.0.1:${address.port}/api/orders`;
    const item = (productId: string, quantity: number) => ({ productId, quantity });
    const post = async (body: unknown, path = "") => {
      const response = await fetch(url + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
    const stock = async (id: string) =>
      (await prisma.product.findUniqueOrThrow({ where: { id } })).inStock;

    await prisma.product.createMany({
      data: [
        {
          id: chairId,
          name: "Test chair",
          shortDescription: "Test fixture",
          category: "furniture",
          inStock: 5,
          gbpMinor: 125,
        },
        {
          id: keyboardId,
          name: "Test keyboard",
          shortDescription: "Test fixture",
          category: "electronics",
          inStock: 1,
          gbpMinor: 99,
          allowSellingWhenOutOfStock: true,
        },
        {
          id: euroOnlyId,
          name: "Test EUR product",
          shortDescription: "Test fixture",
          inStock: 2,
          eurMinor: 125,
        },
        {
          id: lastUnitId,
          name: "Test last unit",
          shortDescription: "Test fixture",
          inStock: 1,
          gbpMinor: 100,
        },
      ],
    });
    await prisma.discountCoupon.createMany({
      data: [
        { customerId: customer.id, code: "FURN10", category: "furniture", discountPercentage: 10 },
        { customerId: customer.id, code: "EXPIRED", expired: true, discountPercentage: 10 },
      ],
    });
    await prisma.customer.create({
      data: {
        email: euroEmail,
        name: "EUR checkout test customer",
        deliveryCountry: "IE",
        orderCurrency: "EUR",
      },
    });

    await context.test("previews GBP and EUR without creating orders or reserving stock", async () => {
      const preview = await post({
        email,
        items: [item(chairId, 2), item(keyboardId, 2)],
        couponCode: "FURN10",
      }, "/preview");
      assert.equal(preview.status, 200);
      assert.equal(preview.body.data.currency, "GBP");
      assert.equal(preview.body.data.totalMinor, 508);
      assert.equal(preview.body.data.items[1].backorderedQuantity, 1);

      const euroPreview = await post({
        email: euroEmail,
        items: [item(euroOnlyId, 1)],
      }, "/preview");
      assert.equal(euroPreview.status, 200);
      assert.equal(euroPreview.body.data.currency, "EUR");
      assert.equal(euroPreview.body.data.vatMinor, 29);
      assert.equal(euroPreview.body.data.totalMinor, 154);

      const invalid = await post({
        email,
        items: [item(chairId, 1)],
        couponCode: "EXPIRED",
      }, "/preview");
      assert.equal(invalid.status, 422);
      assert.equal(invalid.body.code, "coupon-expired");
      assert.equal(await prisma.order.count({ where: { customerEmail: { in: [email, euroEmail] } } }), 0);
      assert.equal(await stock(chairId), 5);
      assert.equal(await stock(keyboardId), 1);
      assert.equal(await stock(euroOnlyId), 2);
    });

    await context.test("creates and persists an itemized order using server prices and stock", async () => {
      const response = await post({
        email: `  ${email.toUpperCase()}  `,
        items: [
          { ...item(chairId, 1), unitPriceMinor: 1, discountPercentage: 100 },
          item(keyboardId, 2),
          item(chairId, 1),
        ],
        couponCode: "  FURN10  ",
        currency: "EUR",
        deliveryCountry: "IE",
        totalMinor: 1,
      });
      assert.equal(response.status, 201);
      assert.equal(response.body.success, true);
      const order = response.body.data;
      assert.equal(order.status, "PENDING_PAYMENT");
      assert.equal(order.currency, "GBP");
      assert.equal(order.deliveryCountry, "GB");
      assert.equal(order.couponCode, "FURN10");
      assert.equal(order.subtotalMinor, 448);
      assert.equal(order.discountMinor, 25);
      assert.equal(order.vatMinor, 85);
      assert.equal(order.totalMinor, 508);
      assert.equal(Date.parse(order.expiresAt) - Date.parse(order.createdAt), 600_000);
      assert.equal(order.items.length, 2);
      assert.deepEqual(order.items[0], {
        productId: chairId,
        productName: "Test chair",
        quantity: 2,
        reservedQuantity: 2,
        backorderedQuantity: 0,
        unitPriceMinor: 125,
        subtotalMinor: 250,
        discountMinor: 25,
        vatMinor: 45,
        totalMinor: 270,
      });
      assert.equal(order.items[1].reservedQuantity, 1);
      assert.equal(order.items[1].backorderedQuantity, 1);
      assert.equal(order.items[1].discountMinor, 0);

      const saved = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: true },
      });
      assert.equal(saved.customerId, customer.id);
      assert.equal(saved.customerEmail, email);
      assert.equal(saved.customerName, customer.name);
      assert.equal(saved.totalMinor, 508);
      assert.equal(saved.items.length, 2);
      assert.equal(await stock(chairId), 3);
      assert.equal(await stock(keyboardId), 0);
    });

    await context.test("creates a single-item order without a coupon", async () => {
      const response = await post({ email, items: [item(chairId, 1)] });
      assert.equal(response.status, 201);
      assert.equal(response.body.data.couponCode, null);
      assert.equal(response.body.data.totalMinor, 150);
      assert.equal(response.body.data.items.length, 1);
      assert.equal(await stock(chairId), 2);
    });

    await context.test("rejects invalid requests without leaving an order or stock deduction", async () => {
      const valid = { email, items: [item(chairId, 1)] };
      const cases = [
        [{ ...valid, email: undefined }, 400, "invalid-email"],
        [{ ...valid, email: `missing-${email}` }, 404, "customer-not-found"],
        [{ ...valid, items: [] }, 400, "invalid-items"],
        [{ ...valid, items: [item(chairId, 1.5)] }, 400, "invalid-items"],
        [{ ...valid, items: [item(`${tag}-missing`, 1)] }, 404, "product-not-found"],
        [{ ...valid, items: [item(chairId, 3)] }, 409, "insufficient-stock"],
        [{ ...valid, couponCode: 123 }, 400, "invalid-coupon-code"],
        [{ ...valid, couponCode: "UNKNOWN" }, 422, "coupon-not-found"],
        [{ ...valid, couponCode: "EXPIRED" }, 422, "coupon-expired"],
        [{ ...valid, items: [item(keyboardId, 1)], couponCode: "FURN10" }, 422, "coupon-ineligible"],
        [{ ...valid, items: [item(euroOnlyId, 1)] }, 422, "missing-price"],
      ] as const;
      const orderCount = await prisma.order.count({ where: { customerId: customer.id } });
      for (const [input, status, code] of cases) {
        const response = await post(input);
        assert.equal(response.status, status, code);
        assert.equal(response.body.code, code);
        assert.equal(response.body.success, false);
      }
      const malformed = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: '{"email":',
      });
      assert.equal(malformed.status, 400);
      assert.equal((await malformed.json()).message, "Request body must contain valid JSON.");
      const oversized = await post({ ...valid, extra: "x".repeat(110 * 1024) });
      assert.equal(oversized.status, 413);
      assert.equal(oversized.body.message, "Request body is too large.");
      assert.equal(await prisma.order.count({ where: { customerId: customer.id } }), orderCount);
      assert.equal(await stock(chairId), 2);
      assert.equal(await stock(euroOnlyId), 2);
      assert.equal(await stock(keyboardId), 0);
    });

    await context.test("simultaneous orders cannot reserve the same last unit", async () => {
      const input = { email, items: [item(lastUnitId, 1)] };
      const responses = await Promise.all([post(input), post(input)]);
      assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
      assert.equal(await prisma.orderItem.count({ where: { productId: lastUnitId } }), 1);
      assert.equal(await stock(lastUnitId), 0);
    });
  } finally {
    try {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => error ? reject(error) : resolve())
      );
    } finally {
      await prisma.$transaction([
        prisma.orderItem.deleteMany({ where: { order: { customerId: customer.id } } }),
        prisma.order.deleteMany({ where: { customerId: customer.id } }),
        prisma.discountCoupon.deleteMany({ where: { customerId: customer.id } }),
        prisma.product.deleteMany({ where: { id: { in: productIds } } }),
        prisma.customer.deleteMany({ where: { email: { in: [email, euroEmail] } } }),
      ]);
    }
  }
});
