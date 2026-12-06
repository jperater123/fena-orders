# Technical decisions and assumptions

## Architecture and data

The React app calls one Express backend that runs both workers. PostgreSQL handles transactions, stock locks, and durable jobs. Prisma provides typed queries and migrations. Orders save customer details, prices, and totals so later catalog edits leave the original receipt intact. The supplied order counters retain their imported values. [Schema](../server/prisma/schema.prisma) · [Architecture](../README.md#architecture)

## Currency, VAT, and coupons

- The customer's configured GBP or EUR currency selects the catalog price. A missing price blocks checkout. Delivery country selects the required standard VAT independently. The rates are 20% for the UK and 23% for Ireland, checked December 6, 2026. [UK VAT rates](https://www.gov.uk/vat-rates) · [Irish VAT rates](https://www.revenue.ie/en/vat/vat-rates/search-vat-rates/current-vat-rates.aspx)
- We allow one reusable, customer-owned coupon per order. Category coupons discount matching items only. A coupon without a category applies to every line, and an expired coupon is rejected.
- We treat coupons as immediate price reductions. For each line, round the discount to the nearest penny or cent with halves rounded up, subtract it, and calculate and round VAT the same way. Add the rounded line amounts to get the order totals. [HMRC discount guidance](https://www.gov.uk/charge-reclaim-record-vat/vat-on-discounts-and-gifts) · [Irish taxable amount guidance](https://www.revenue.ie/en/vat/charging-vat/on-what-amount-do-you-charge-vat/index.aspx)

## Stock, payment, and expiry

- Placing an order locks the product rows and deducts available stock in the same transaction as saving the order. Two checkouts cannot take the same unit. For backorderable products, the shortfall is the ordered quantity minus the units held.
- A failed payment leaves the order pending. Success keeps the deduction. Payment and expiry lock the same order row, and payment checks the deadline on the database clock. The worker catches up after restarts and releases held stock once an unpaid order reaches the required ten-minute deadline.

## Confirmation email and refunds

- Successful payment saves one confirmation job in the same transaction. Delivery runs in the background. The worker records attempts, retries twice, and can reclaim a job after a worker crash. Delivery failure leaves payment successful. A live email provider would need to deduplicate delivery by job ID.
- A refund returns the captured amount in full. Payment and refund request keys make retries safe, and database constraints limit each order to one capture and one successful refund. We keep stock as-is because a financial refund does not prove the goods were returned.

[Production readiness](FENA_HANDOFF.md#production-readiness-and-recovery)
