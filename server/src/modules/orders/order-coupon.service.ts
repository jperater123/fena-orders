import type { DiscountCoupon, Prisma, Product } from "@prisma/client";
import type { PricingItem } from "./order-pricing.service";

type CouponItem = {
  product: PricingItem["product"] & Pick<Product, "category">;
  quantity: number;
};

export async function applyOrderCoupon(
  database: Pick<Prisma.TransactionClient, "discountCoupon">,
  customerId: string,
  input: unknown,
  items: readonly CouponItem[]
) {
  const code = typeof input === "string" ? input.trim() : input;

  if (code === undefined || code === null || code === "") {
    return {
      status: "ready",
      couponCode: null,
      items: items.map((item) => ({ ...item, discountPercentage: 0 })),
    } as const;
  }

  if (typeof code !== "string") {
    return {
      status: "invalid-coupon-code",
      message: "Enter the coupon code as text.",
    } as const;
  }

  const coupon = await database.discountCoupon.findUnique({
    where: { customerId_code: { customerId, code } },
    select: { code: true, expired: true, discountPercentage: true, category: true },
  });
  if (!coupon) {
    return {
      status: "coupon-not-found",
      message: "That coupon code is unavailable for this customer.",
    } as const;
  }

  return applyCouponRules(coupon, items);
}

export function applyCouponRules(
  coupon: Pick<DiscountCoupon, "code" | "expired" | "category" | "discountPercentage">,
  items: readonly CouponItem[]
) {
  if (coupon.expired) {
    return { status: "coupon-expired", message: "That coupon has expired." } as const;
  }

  const { category, discountPercentage } = coupon;
  if (
    !Number.isInteger(discountPercentage) ||
    discountPercentage < 0 ||
    discountPercentage > 100
  ) {
    return {
      status: "invalid-coupon-percentage",
      message: "That coupon has an invalid discount percentage.",
    } as const;
  }

  const appliesTo = ({ product }: CouponItem) =>
    category === null || product.category === category;

  if (!items.some(appliesTo)) {
    return {
      status: "coupon-ineligible",
      message: "That coupon does not apply to any products in this order.",
    } as const;
  }

  return {
    status: "ready",
    couponCode: coupon.code,
    items: items.map((item) => ({
      ...item,
      discountPercentage: appliesTo(item) ? discountPercentage : 0,
    })),
  } as const;
}
