import { prisma } from "../../lib/prisma";

export async function getProducts() {
  const products = await prisma.product.findMany({
    orderBy: {
      name: "asc",
    },
  });

  return products.map((product) => ({
    id: product.id,
    name: product.name,
    shortDescription: product.shortDescription,
    inStock: product.inStock,
    allowSellingWhenOutOfStock:
      product.allowSellingWhenOutOfStock,
    category: product.category,
    priceList: {
      ...(product.gbpMinor !== null && {
        gbpMinor: product.gbpMinor,
      }),
      ...(product.eurMinor !== null && {
        eurMinor: product.eurMinor,
      }),
    },
  }));
}