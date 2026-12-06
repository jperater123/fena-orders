# Technical decisions and assumptions

The assessment defines the supplied data, required behavior, and deliverables in sections 6–8. The decisions below explain how the local implementation delivers them and where the assessment leaves a business rule open. [Full-stack engineering assessment](Fena%20%E2%80%94%20Full-Stack%20Engineering%20Assessment.pdf)

## Architecture and data

**Assessment requirement.** The app runs locally, uses the supplied customer, coupon, and product structures as a starting point, and shows saved order details and history.

**Project decision.** React and Express meet the assessment stack. React lets checkout and order details share UI components. Express keeps HTTP handling separate from business rules. Keeping checkout, payments, refunds, and the workers in one backend lets them share TypeScript rules and one PostgreSQL transaction when a change must succeed as a unit. Prisma provides typed queries and migrations. PostgreSQL row locks and constraints enforce rules that must hold across concurrent requests. Both workers use PostgreSQL as their source of work, keeping the local setup to one database and one backend process.

The API exposes the supplied product price list from two nullable integer columns. Orders keep links to the original customer and products and save snapshots of the customer details, product names, quantities, prices, coupon code, VAT rate, and amounts. Editing the catalog or customer later leaves the receipt intact. Payment attempts, refunds, and email attempts have their own records for history. The supplied completed and abandoned order counters are retained as imported values. See the [Prisma schema](../server/prisma/schema.prisma) and [architecture diagrams](../README.md#architecture).

## Currency, VAT, and coupons

**Assessment requirement.** Catalog prices exclude VAT and are expressed in minor units. Orders use the standard VAT rate for the delivery country. An order requires an existing customer and can use an eligible coupon.

**Project decisions.**

- The customer's configured currency selects the GBP or EUR column. A missing price in that currency blocks checkout. Delivery country selects VAT independently, so a GBP order delivered to Ireland uses Irish VAT without currency conversion.
- The app uses 20% for the UK (`GB`) and 23% for Ireland (`IE`). Checked December 6, 2026. [UK VAT rates](https://www.gov.uk/vat-rates) · [Irish Revenue VAT rates](https://www.revenue.ie/en/vat/vat-rates/search-vat-rates/current-vat-rates.aspx)
- One customer-owned code can be applied per order. Codes are trimmed and case-sensitive. The app accepts whole percentages from 0 to 100 and rejects expired codes, codes unavailable to the customer, and category coupons with no matching line. A category coupon discounts matching lines only. A coupon with no category applies to every line. Eligible owners can reuse a code because the assessment sets no redemption limit.
- The app treats a coupon as an immediate price reduction. For each line, multiply unit price by quantity, round the discount to the nearest minor unit with halves rounded up, subtract it, then calculate VAT and round it the same way. The order sums the rounded line amounts so the displayed breakdown adds up. The app uses fixed standard rates and this line-rounding policy for the assessment. [HMRC guidance on basic discounts](https://www.gov.uk/charge-reclaim-record-vat/vat-on-discounts-and-gifts) · [Irish Revenue guidance on the taxable amount](https://www.revenue.ie/en/vat/charging-vat/on-what-amount-do-you-charge-vat/index.aspx)

For example, James's £149.99 Office Chair with `FURN20` has a £30.00 discount, a £119.99 taxable amount, £24.00 VAT, and a £143.99 total. See the [pricing calculator](../server/src/modules/orders/order-pricing.service.ts) and [coupon rules](../server/src/modules/orders/order-coupon.service.ts).

## Stock, payment, and expiry

**Assessment requirement.** The supplied product flag allows selling out of stock. Payment is simulated, and unpaid orders expire after ten minutes independently of the browser.

**Project decisions.**

- Preview reads availability. Placing the order checks again, locks product rows in a consistent order, deducts available units from `inStock`, and saves the order and its actual hold (`reservedQuantity`) in one transaction. This keeps two checkouts from taking the same restricted unit. If five units are ordered and two are available, a backorderable product holds two and leaves three backordered. The app calculates the displayed shortfall from the two saved quantities. Backorder fulfillment is outside this workflow.
- A failed attempt leaves the order pending and keeps its hold until payment or expiry. Success moves it to paid and keeps the stock deduction. Payment and expiry lock the same order row. Payment checks the database clock after acquiring the lock and is refused at or after `expiresAt`, even before the worker records expiry.
- The expiry worker checks persisted deadlines on startup and every five seconds, so it can catch up after downtime. It skips locked orders and retries on a later scan. Marking an order expired, recording the expired payment state, and restoring the held units commit together. Earlier failed attempts remain in history.
- Payment request keys are scoped to the order. Reusing a key with the same outcome returns the stored attempt. Reusing it with a different outcome is rejected. A partial unique index ensures at most one capture even after a refund. Order creation currently has no request key, so retrying it after a lost response can create another order.

See [stock reservation and settlement](../server/src/modules/orders/order-inventory.service.ts) and the [expiry worker](../server/src/workers/order-expiry.worker.ts).

## Confirmation email and refunds

**Assessment requirement.** Successful payment triggers an asynchronous confirmation. Delivery failure must leave the payment successful. A successfully paid order supports a simulated full refund.

**Project decisions.**

- Payment commits one confirmation job in the same transaction as the capture. The worker claims jobs in PostgreSQL, saves each attempt, and simulates delivery by logging the email. A failed delivery can retry twice, after delays of five and ten seconds. After three attempts the job can reach terminal failure for investigation and the payment stays successful.
- A 60-second lease allows another worker to reclaim an interrupted job. A claim token stops an old worker from overwriting the new result. A crash between sending and saving success can still cause another send. A real provider would need to deduplicate delivery using a stable job ID.
- A full refund copies the captured amount and currency. The refund, payment, and order updates commit together. Repeating the same refund key returns the existing refund, and a database constraint limits each order to one successful refund. Inventory stays as-is because the financial refund gives no evidence that physical goods were returned.

See the [confirmation worker](../server/src/workers/notification.worker.ts), [refund service](../server/src/modules/refunds/refund.service.ts), and [production readiness review](FENA_HANDOFF.md#production-readiness-and-recovery).
