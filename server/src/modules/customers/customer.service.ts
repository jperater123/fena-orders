import type { Customer } from "@prisma/client";
import { prisma } from "../../lib/prisma";

type CheckoutCustomer = Pick<
  Customer,
  "id" | "name" | "email" | "deliveryCountry" | "orderCurrency"
>;

export async function lookupCheckoutCustomer(input: unknown) {
  const email = typeof input === "string" ? input.trim() : "";

  const emailPattern = /^[^\s@.]+(?:\.[^\s@.]+)*@[^\s@.]+(?:\.[^\s@.]+)+$/;
  if (email.length > 254 || !emailPattern.test(email)) {
    return { status: "invalid-email" } as const;
  }

  const customers = await prisma.$queryRaw<CheckoutCustomer[]>`
    SELECT "id", "name", "email", "deliveryCountry", "orderCurrency"
    FROM "Customer"
    WHERE LOWER("email") = LOWER(${email})
    LIMIT 2
  `;

  const [customer, duplicate] = customers;
  if (!customer) {
    return { status: "customer-not-found" } as const;
  }

  if (duplicate) {
    return { status: "ambiguous-email" } as const;
  }

  return { status: "found", customer } as const;
}
