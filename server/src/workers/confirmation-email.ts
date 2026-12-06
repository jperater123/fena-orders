import type { Order, OrderItem } from "@prisma/client";

type ConfirmationOrder = Pick<Order, "id" | "currency" | "subtotalMinor" | "discountMinor" | "vatMinor" | "totalMinor"> & {
  items: Array<Pick<OrderItem, "productName" | "quantity" | "totalMinor">>;
};

export type ConfirmationEmail = {
  notificationId: string;
  to: string;
  subject: string;
  text: string;
};

export function buildConfirmationEmail(
  notificationId: string,
  recipient: string,
  order: ConfirmationOrder
): ConfirmationEmail {
  const currency = new Intl.NumberFormat(order.currency === "GBP" ? "en-GB" : "en-IE", {
    style: "currency",
    currency: order.currency,
  });
  const money = (amount: number) => currency.format(amount / 100);

  return {
    notificationId,
    to: recipient,
    subject: `Order confirmation ${order.id}`,
    text: [
      `Order ${order.id} has been paid.`,
      "",
      ...order.items.map((item) =>
        `${item.quantity} × ${item.productName} (${money(item.totalMinor)})`
      ),
      "",
      `Subtotal: ${money(order.subtotalMinor)}`,
      `Discount: ${money(order.discountMinor)}`,
      `VAT: ${money(order.vatMinor)}`,
      `Total paid: ${money(order.totalMinor)} ${order.currency}`,
    ].join("\n"),
  };
}

export function simulateConfirmationDelivery(email: ConfirmationEmail) {
  console.info(`Simulated confirmation email ${email.notificationId}\n${email.text}`);
}
