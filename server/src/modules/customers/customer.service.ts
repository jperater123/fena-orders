import { prisma } from "../../lib/prisma";

export async function lookupCheckoutCustomer(input: unknown) {
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";

  if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) {
    return { status: "invalid-email" } as const;
  }

  const customers = await prisma.customer.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    select: {
      id: true,
      name: true,
      email: true,
      deliveryCountry: true,
      orderCurrency: true,
    },
    take: 2,
  });

  const [customer, duplicate] = customers;
  if (!customer) {
    return { status: "customer-not-found" } as const;
  }

  if (duplicate) {
    return { status: "ambiguous-email" } as const;
  }

  return { status: "found", customer } as const;
}
