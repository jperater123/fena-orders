import type { Customer, DeliveryCountry, Product } from "@prisma/client";

const STANDARD_VAT_BASIS_POINTS: Record<DeliveryCountry, number> = {
  GB: 2_000,
  IE: 2_300,
};
const BASIS_POINTS_PER_WHOLE = 10_000;
const MAX_DATABASE_INT = 2_147_483_647;

export type PricingItem = {
  product: Pick<Product, "id" | "name" | "gbpMinor" | "eurMinor">;
  quantity: number;
  discountPercentage?: number;
};

type PricedItem = {
  productId: string;
  productName: string;
  quantity: number;
  unitPriceMinor: number;
  subtotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
};

function roundRate(amountMinor: number, rateBasisPoints: number) {
  return Math.floor(
    (amountMinor * rateBasisPoints + BASIS_POINTS_PER_WHOLE / 2) /
      BASIS_POINTS_PER_WHOLE
  );
}

export function calculateOrderPricing(
  customer: Pick<Customer, "orderCurrency" | "deliveryCountry">,
  items: readonly PricingItem[]
) {
  if (items.length === 0) {
    return { status: "empty-order" } as const;
  }

  const currency = customer.orderCurrency;
  const vatRateBasisPoints = STANDARD_VAT_BASIS_POINTS[customer.deliveryCountry];
  const pricedItems: PricedItem[] = [];
  const totals = { subtotalMinor: 0, discountMinor: 0, vatMinor: 0, totalMinor: 0 };

  for (const { product, quantity, discountPercentage = 0 } of items) {
    const productId = product.id;
    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_DATABASE_INT
    ) {
      return { status: "invalid-quantity", productId } as const;
    }

    const unitPriceMinor = currency === "GBP" ? product.gbpMinor : product.eurMinor;
    if (unitPriceMinor === null) {
      return { status: "missing-price", productId, currency } as const;
    }
    if (!Number.isInteger(unitPriceMinor) || unitPriceMinor < 0) {
      return { status: "invalid-price", productId, currency } as const;
    }

    if (
      !Number.isInteger(discountPercentage) ||
      discountPercentage < 0 ||
      discountPercentage > 100
    ) {
      return { status: "invalid-discount", productId } as const;
    }

    const subtotalMinor = unitPriceMinor * quantity;
    if (subtotalMinor > MAX_DATABASE_INT) {
      return { status: "amount-too-large" } as const;
    }

    const discountMinor = roundRate(subtotalMinor, discountPercentage * 100);
    const discountedSubtotal = subtotalMinor - discountMinor;
    const vatMinor = roundRate(discountedSubtotal, vatRateBasisPoints);
    const totalMinor = discountedSubtotal + vatMinor;

    totals.subtotalMinor += subtotalMinor;
    totals.discountMinor += discountMinor;
    totals.vatMinor += vatMinor;
    totals.totalMinor += totalMinor;
    if (
      totals.subtotalMinor > MAX_DATABASE_INT ||
      totals.totalMinor > MAX_DATABASE_INT
    ) {
      return { status: "amount-too-large" } as const;
    }

    pricedItems.push({
      productId,
      productName: product.name,
      quantity,
      unitPriceMinor,
      subtotalMinor,
      discountMinor,
      vatMinor,
      totalMinor,
    });
  }

  return {
    status: "priced",
    currency,
    vatRateBasisPoints,
    ...totals,
    items: pricedItems,
  } as const;
}
