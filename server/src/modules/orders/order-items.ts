const MAX_ORDER_QUANTITY = 2_147_483_647; // PostgreSQL INTEGER limit.

type OrderItemRequest = {
  productId: string;
  quantity: number;
};

export function normalizeOrderItems(input: unknown) {
  if (!Array.isArray(input) || input.length === 0) {
    return {
      status: "invalid-items",
      message: "Add at least one product to the order.",
    } as const;
  }

  const items: unknown[] = input;
  const quantities = new Map<string, number>();

  for (const item of items) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("productId" in item) ||
      !("quantity" in item)
    ) {
      return {
        status: "invalid-items",
        message: "Each item requires a product ID and a quantity.",
      } as const;
    }

    const productId =
      typeof item.productId === "string" ? item.productId.trim() : "";
    if (!productId) {
      return {
        status: "invalid-items",
        message: "Each item requires a product ID.",
      } as const;
    }

    const { quantity } = item;
    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1
    ) {
      return {
        status: "invalid-items",
        message: "Each quantity must be a positive whole number.",
      } as const;
    }

    const total = (quantities.get(productId) ?? 0) + quantity;
    if (total > MAX_ORDER_QUANTITY) {
      return {
        status: "invalid-items",
        message: "The total quantity for a product is too large.",
      } as const;
    }

    quantities.set(productId, total);
  }

  const normalizedItems: OrderItemRequest[] = Array.from(
    quantities,
    ([productId, quantity]) => ({ productId, quantity })
  );

  return { status: "valid", items: normalizedItems } as const;
}
