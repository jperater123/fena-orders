const orderDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function formatOrderDate(timestamp: string) {
  return orderDate.format(new Date(timestamp));
}
