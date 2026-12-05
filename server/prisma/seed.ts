import { prisma } from "../src/lib/prisma";

async function main() {
  const customers = [
    {
      id: "customer-001",
      name: "James Wilson",
      email: "james@example.com",
      deliveryCountry: "GB",
      orderCurrency: "GBP",
      completedOrdersCount: 3,
      abandonedOrdersCount: 1,
    },
    {
      id: "customer-002",
      name: "Emma Murphy",
      email: "emma@example.com",
      deliveryCountry: "IE",
      orderCurrency: "EUR",
      completedOrdersCount: 2,
      abandonedOrdersCount: 0,
    },
    {
      id: "customer-003",
      name: "Oliver Smith",
      email: "oliver@example.com",
      deliveryCountry: "GB",
      orderCurrency: "GBP",
      completedOrdersCount: 0,
      abandonedOrdersCount: 0,
    },
  ] as const;

  for (const customer of customers) {
    await prisma.customer.upsert({
      where: { id: customer.id },
      update: {},
      create: customer,
    });
  }

  const coupons = [
    {
      id: "coupon-001",
      customerId: "customer-001",
      code: "SAVE10",
      discountPercentage: 10,
      expired: false,
      category: null,
    },
    {
      id: "coupon-002",
      customerId: "customer-001",
      code: "FURN20",
      discountPercentage: 20,
      expired: false,
      category: "furniture",
    },
    {
      id: "coupon-003",
      customerId: "customer-001",
      code: "EXPIRED15",
      discountPercentage: 15,
      expired: true,
      category: null,
    },
    {
      id: "coupon-004",
      customerId: "customer-002",
      code: "ELEC15",
      discountPercentage: 15,
      expired: false,
      category: "electronics",
    },
    {
      id: "coupon-005",
      customerId: "customer-002",
      code: "SAVE10",
      discountPercentage: 10,
      expired: false,
      category: null,
    },
  ] as const;

  for (const coupon of coupons) {
    await prisma.discountCoupon.upsert({
      where: { id: coupon.id },
      update: {},
      create: coupon,
    });
  }

  const products = [
    {
      id: "product-001",
      name: "Office Chair",
      shortDescription: "Comfortable ergonomic office chair",
      category: "furniture",
      inStock: 20,
      allowSellingWhenOutOfStock: false,
      gbpMinor: 14999,
      eurMinor: 17999,
    },
    {
      id: "product-002",
      name: "Standing Desk",
      shortDescription: "Height adjustable standing desk",
      category: "furniture",
      inStock: 5,
      allowSellingWhenOutOfStock: false,
      gbpMinor: 29999,
      eurMinor: 34999,
    },
    {
      id: "product-003",
      name: "Wireless Keyboard",
      shortDescription: "Compact wireless keyboard",
      category: "electronics",
      inStock: 30,
      allowSellingWhenOutOfStock: false,
      gbpMinor: 4999,
      eurMinor: 5999,
    },
    {
      id: "product-004",
      name: "Gaming Monitor",
      shortDescription: "High refresh rate gaming monitor",
      category: "electronics",
      inStock: 0,
      allowSellingWhenOutOfStock: false,
      gbpMinor: 24999,
      eurMinor: 28999,
    },
    {
      id: "product-005",
      name: "Wireless Mouse",
      shortDescription: "Lightweight wireless mouse",
      category: "electronics",
      inStock: 0,
      allowSellingWhenOutOfStock: true,
      gbpMinor: 2999,
      eurMinor: 3499,
    },
    {
      id: "product-006",
      name: "Desk Mat",
      shortDescription: "Large protective desk mat",
      category: null,
      inStock: 15,
      allowSellingWhenOutOfStock: false,
      gbpMinor: 1499,
      eurMinor: null,
    },
    {
      id: "product-007",
      name: "USB-C Hub",
      shortDescription: "Multiport USB-C adapter",
      category: "electronics",
      inStock: 10,
      allowSellingWhenOutOfStock: false,
      gbpMinor: null,
      eurMinor: 3999,
    },
  ] as const;

  for (const product of products) {
    await prisma.product.upsert({
      where: { id: product.id },
      update: {},
      create: product,
    });
  }

  console.log("Database seeded successfully");
  console.log("3 customer seed records");
  console.log("5 discount coupon seed records");
  console.log("7 product seed records");
}

main()
  .catch((error) => {
    console.error("Database seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });