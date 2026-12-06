import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, test } from "node:test";
import app from "../src/app";
import { prisma } from "../src/lib/prisma";

after(() => prisma.$disconnect());

test("catalog and checkout customer endpoints", async (context) => {
  const tag = randomUUID();
  const gbpId = `catalog-gbp-${tag}`;
  const eurId = `catalog-eur-${tag}`;
  const email = `catalog_${tag}@example.com`;
  const duplicateEmail = `duplicate-${tag}@example.com`;
  const emails = [email, duplicateEmail, duplicateEmail.toUpperCase()];
  const server = app.listen(0, "127.0.0.1");

  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;

    await prisma.product.createMany({
      data: [
        {
          id: eurId, name: "Zeta desk", shortDescription: "Fixture",
          eurMinor: 4_200, inStock: 0, allowSellingWhenOutOfStock: true,
        },
        {
          id: gbpId, name: "Alpha chair", shortDescription: "Fixture",
          category: "furniture", gbpMinor: 3_500, inStock: 2,
        },
      ],
    });
    await prisma.customer.createMany({
      data: emails.map((email) => ({
        email, name: "Checkout fixture", deliveryCountry: "IE", orderCurrency: "EUR",
      })),
    });

    await context.test("lists products by name with stock, categories, and supported prices", async () => {
      const response = await fetch(base + "/api/products");
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.success, true);
      const products = body.data.filter(({ id }: { id: string }) => id === gbpId || id === eurId);
      assert.deepEqual(products, [
        {
          id: gbpId, name: "Alpha chair", shortDescription: "Fixture",
          category: "furniture", priceList: { gbpMinor: 3_500 }, inStock: 2,
          allowSellingWhenOutOfStock: false,
        },
        {
          id: eurId, name: "Zeta desk", shortDescription: "Fixture",
          category: null, priceList: { eurMinor: 4_200 }, inStock: 0,
          allowSellingWhenOutOfStock: true,
        },
      ]);
    });

    async function lookup(email: unknown) {
      const response = await fetch(base + "/api/checkout/customer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      return { status: response.status, body: await response.json() };
    }

    await context.test("resolves a mixed-case email and returns only the checkout settings", async () => {
      assert.deepEqual(await lookup(`  ${email.toUpperCase()}  `), {
        status: 200,
        body: { success: true, data: { deliveryCountry: "IE", orderCurrency: "EUR" } },
      });
    });

    await context.test("rejects missing, malformed, unknown, and ambiguous customer emails", async () => {
      for (const invalid of [undefined, "", "bad-address", 123]) {
        assert.equal((await lookup(invalid)).status, 400);
      }
      assert.equal((await lookup(email.replace("_", "%"))).status, 404);
      assert.equal((await lookup(duplicateEmail)).status, 409);
    });
  } finally {
    try {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => error ? reject(error) : resolve())
      );
    } finally {
      await prisma.$transaction([
        prisma.customer.deleteMany({ where: { email: { in: emails } } }),
        prisma.product.deleteMany({ where: { id: { in: [gbpId, eurId] } } }),
      ]);
    }
  }
});
