# Fena Orders — development handoff

Snapshot: December 5, 2026. Deadline: December 11, 2026. Earlier tickets are based on the prior ChatGPT conversation. The checkpoint below records the local verification of FENA-010 onward. The assessment PDF is authoritative.

## Checkpoint
FENA-001 through FENA-009 are treated as completed based on previous progress. FENA-010 is verified under the browse-only scope approved by the developer. FENA-011 through FENA-021 are implemented and verified locally. Start FENA-022 after the developer approves FENA-021.

- FENA-010 already had commit `c7021ae`. Codex fixed an ESLint error in the initial product fetch. Client build and lint passed. Headless Chrome verified the live product list, currency and availability labels, responsive columns, loading, empty results, and recovery after a fetch failure.
- Codex added the Prisma order models and an additive migration, applied it to the local development database, and ran schema validation, client generation, server type-checking, and migration checks. A rollback-only test confirmed that a two-item order keeps its saved prices and names after changes to the source records. PostgreSQL also rejected invalid quantities, totals, expiration timestamps, and foreign keys.
- Order lines use their parent order's saved currency. The order stores the applied coupon code as a snapshot. FENA-016 will require at least one line and write the order and its lines together with matching aggregate totals. FENA-013 owns the inventory reservation design.
- Codex added `POST /api/checkout/customer`, which returns the customer's saved delivery country and currency. Testing found that Prisma's case-insensitive filter treated email punctuation as pattern characters. The service now compares the full address after case normalization. TypeScript and HTTP checks passed for mixed case, whitespace, literal punctuation, invalid input, unknown email and ambiguous matches. Duplicate fixtures were rolled back. Products and health still responded successfully. FENA-016 will reuse the service when creating orders, and FENA-017 will connect the checkout form to the lookup.
- For FENA-013, Codex added quantity validation and combined duplicate products before checking stock. The reservation service locks product rows, checks all lines, and deducts available units from `Product.inStock`. Each order item records the actual hold in `reservedQuantity`. An order for five backorderable units with two available holds two, leaving three to be backordered. The caller must save the lines in the same transaction. The settlement service locks the pending order and checks the database clock after acquiring the lock. Payment keeps the existing deduction. Expiry returns the held units in the transaction that marks the order expired. FENA-019 and FENA-020 will call these operations. PostgreSQL tests covered failed reservations, two requests for the last unit, duplicate payments, concurrent expiry, rollback, and a queued payment delayed past the deadline.
- For FENA-014, Codex added a calculator that selects the catalog price using the customer's currency and standard VAT using their delivery country. Rates verified on December 5, 2026 are 20% for GB and 23% for Ireland. The project models coupons as immediate price reductions. Round each line's discount half up to a minor unit, subtract it, then calculate and round the line's VAT the same way. Order totals sum the rounded line values. The calculator accepts a previously approved discount percentage per line. Coupon eligibility belongs to FENA-015 and snapshot persistence belongs to FENA-016. TypeScript and five pricing unit tests passed. Run them from `server/` with `node --import tsx --test test/order-pricing.test.ts`. [UK VAT rates](https://www.gov.uk/vat-rates) · [Irish VAT rates](https://www.revenue.ie/en/vat/vat-rates/search-vat-rates/current-vat-rates.aspx) · [UK discounts](https://www.gov.uk/charge-reclaim-record-vat/vat-on-discounts-and-gifts) · [Irish taxable amount](https://www.revenue.ie/en/vat/charging-vat/on-what-amount-do-you-charge-vat/index.aspx)
- For FENA-015, Codex added a coupon service that looks up the trimmed, case-sensitive code using the owning customer ID. Blank or omitted codes mean no discount. A coupon with a category discounts only matching lines, and a null category includes every line. Active coupons are reusable by their owners because the assessment gives no single-use rule. The service prepares line percentages for the pricing calculator and returns the saved code for the order snapshot. Run the PostgreSQL coupon tests from `server/` with `node --import tsx --test test/order-coupon.test.ts`. They cover ownership, expiry, invalid percentages, category eligibility, and how the discount affects pricing. Test fixtures are rolled back. FENA-016 will call this service during order creation.
- For FENA-016, Codex added `POST /api/orders` with JSON fields `email`, `items` (each with `productId` and `quantity`), and optional `couponCode`. One transaction resolves the customer, holds stock, prices the locked products, and saves the order and item snapshots. The API returns 201 with an itemized order, a `PENDING_PAYMENT` status, and an expiry ten minutes after creation. Expected failures return safe error codes and messages. Run the PostgreSQL HTTP tests from `server/` with `node --import tsx --test test/order-create.test.ts`. Tests cover server-owned prices, single and multiple lines, coupon and price rejection after stock reservation, invalid JSON, and simultaneous requests for the last unit. The tests clean up their disposable records.
- For FENA-017, Codex added the checkout form and `POST /api/orders/preview`. The preview shares customer, stock, coupon, and pricing validation with order creation. It reads availability without taking a reservation. The page clears the preview when checkout details change and shows the saved order reference and totals after submission. The draft lives on the checkout page, and submission checks current prices and stock again. Server tests verified GBP and EUR previews without writes. Client build and lint passed. Headless Chrome exercised product selection, removal, quantity changes, validation errors, responsive layout, both currencies, and order confirmation using disposable fixtures.
- For FENA-018, Codex added the `Payment` model and applied its additive migration locally. Each row records the order, amount, currency, attempt time, optional capture time, and status. A partial unique index counts both successful and refunded captures, so an order can have multiple failed attempts but only one capture even after refund. An optional request key is unique per order for FENA-019 retries. PostgreSQL tests verified relationships, status and amount constraints, and duplicate prevention using rollback-only fixtures. Run them from `server/` with `node --import tsx --test test/payment-model.test.ts`.
- For FENA-019, Codex added `POST /api/orders/:orderId/payments/simulate`. Send an `Idempotency-Key` header and a JSON body with `outcome` set to `success` or `failure`. A new attempt returns 201 and replaying the same outcome with the same key returns 200 and the existing attempt. A fresh attempt after a failure requires a new key. A successful simulation holds the order lock, marks the order paid, saves the payment with the order's amount and currency, and inserts a confirmation job in the same transaction. It keeps the existing stock deduction. The minimal `Notification` table supports that enqueue. FENA-021 adds processing state and retry metadata, and FENA-022 delivers the job. FENA-020 will mark overdue orders expired and release stock. Tests verified failed retries, concurrent captures, payment rejection after the deadline, and rollback if enqueue fails. Run them from `server/` with `node --import tsx --test test/payment-simulation.test.ts`.
- For FENA-020, Codex added an expiry worker to server startup. It scans PostgreSQL immediately and then every five seconds in batches of up to 50 orders. Each expiry holds the order lock and changes the order to `EXPIRED`, returns only the reserved units, and writes one `EXPIRED` payment record in a transaction. Prior failed attempts remain in history. Locked orders are skipped for a later scan, and payment still rejects attempts after the timestamp. Server shutdown stops the worker before disconnecting. Run `node --import tsx --test test/order-expiry.test.ts` from `server/` for startup catch-up, stock release, concurrent workers, and locked-order retries. The tests use an isolated PostgreSQL schema. A live smoke test confirmed expiry without a follow-up HTTP request.
- For FENA-021, Codex extended the existing confirmation queue with a job type, `PENDING`, `PROCESSING`, `SENT`, and `FAILED` states, attempt counts, retry timestamps, error details, and claim tokens. The database indexes ready jobs and stale claims and enforces coherent claim and delivery fields. A successful payment still queues one confirmation in the same transaction. The migration preserved the existing local pending confirmation and made its original enqueue time the first retry time. Tests verified the migration across a database reconnect, queue constraints, indexes, and payment enqueue defaults. Run `node --import tsx --test test/notification-model.test.ts` from `server/`. FENA-022 will claim and deliver these jobs.

## Backlog (one ticket at a time)

| Ticket | Task | Completion / acceptance summary |
|---|---|---|
| FENA-001 | Project setup | Reported complete; client/server/docs, Git, Docker tooling |
| FENA-002 | PostgreSQL and Prisma | Reported complete; local DB, Prisma CLI/client aligned, connectivity |
| FENA-003 | Backend architecture | Reported complete; app/startup split, env, Prisma, errors, health |
| FENA-004 | Frontend setup | Reported complete; React/Vite/TS/Tailwind/router/API connection |
| FENA-005 | Customer model | Reported complete; unique email, enums, counters, migration |
| FENA-006 | Discount coupon model | Reported complete; customer relationship, category nullable, composite unique |
| FENA-007 | Product model | Reported complete; stock, backorder, optional GBP/EUR integer prices |
| FENA-008 | Initial database seeding | Reported complete; reusable idempotent seed, 3 customers/5 coupons/7 products |
| FENA-009 | Product listing API | Endpoint confirmed working; nested priceList, omitted missing prices, sorted |
| FENA-010 | Product listing interface | Working; verify build/lint/commit, responsive cards and error/retry |
| FENA-011 | Order and order item models | Persistent order/line relationships, snapshots, lifecycle timestamps, migration |
| FENA-012 | Customer lookup during checkout | Existing email lookup, useful not-found response, currency/country, no management |
| FENA-013 | Inventory validation and reservation | Positive quantities, duplicate line handling, atomic stock validation/reservation, backorders, concurrency tests |
| FENA-014 | Order pricing calculation | Integer minor units, currency-specific prices, correct VAT, deterministic rounding and totals, unit tests |
| FENA-015 | Coupon validation and application | Ownership, expiry, eligibility, percentage bounds, discount before VAT if confirmed, tests |
| FENA-016 | Order creation API | Validate payload, backend calculates totals, atomic order/items/reservation, persistent expiresAt, safe errors |
| FENA-017 | Checkout review interface | Select products/quantities, lookup email, coupon, review breakdown, create order, handle errors |
| FENA-018 | Payment database model | Persist payment state and identifiers, constraints, migration |
| FENA-019 | Simulated payment processing | Success/failure, allowed transitions, atomic/idempotent processing, concurrency safety |
| FENA-020 | Automatic order expiration | Persistent overdue worker, restart recovery, multiple instances safe, release stock once |
| FENA-021 | Notification database model | Persistent notification/outbox records, unique logical job, attempt/claim/retry fields |
| FENA-022 | Asynchronous confirmation email worker | Enqueue atomically with success (coordinate with 019), simulated sender, retries, recover stale claims, no payment rollback |
| FENA-023 | Refund database model | Persist full refund, unique successful refund per order, migration |
| FENA-024 | Full refund processing | Only paid orders, full amount, transactional idempotence, document restocking |
| FENA-025 | Order listing API | Return order summaries, statuses, totals, sensible ordering/pagination |
| FENA-026 | Order details API | Return persisted line snapshots, totals, payment/refund status, allowed actions |
| FENA-027 | Order management interface | List/detail, simulated payment success/failure and full refund actions, loading/errors/status refresh |
| FENA-028 | Unit tests | Pricing, rounding, coupon, currency, state rules and edge cases |
| FENA-029 | API integration tests | Real test database, order workflow, invalid inputs, stock and payment/refund behavior |
| FENA-030 | Background worker reliability tests | Expiry without browser, restart catch-up, retries, concurrency/races, no duplicate effects |
| FENA-031 | Production readiness review | Transactions, job durability, scaling, graceful shutdown, config/security/logging, limitations |
| FENA-032 | Setup and usage documentation | Reproducible local steps for Docker, dependencies, migrations, seeding, app and workers, tests |
| FENA-033 | Architecture diagram | Show modules, frontend/backend/database, background jobs and boundaries |
| FENA-034 | Technical decisions and assumptions | Document VAT sources/rounding, coupons, stock, refunds, concurrency, jobs and tradeoffs |
| FENA-035 | AI-assisted development summary | Actual prompts/examples, generated changes, human review and corrections, test evidence |
| FENA-036 | Final submission review | Clean repository, reproducible setup, tests, all requirements, GitHub submission |

## Existing schema (inspect actual file before changing)
- DeliveryCountry enum: GB, IE. OrderCurrency: GBP, EUR. ProductCategory: furniture, electronics.
- Customer: id String primary key default uuid; name; email unique; deliveryCountry; orderCurrency; completedOrdersCount and abandonedOrdersCount Int default 0; discountCoupons relation.
- DiscountCoupon: id String primary key default uuid; code; expired Boolean default false; discountPercentage Int; category optional ProductCategory; customerId foreign key; customer relation; unique customerId + code.
- Product: id String primary key default uuid; name; shortDescription; inStock Int default 0; allowSellingWhenOutOfStock Boolean default false; category nullable; gbpMinor and eurMinor optional Int. API maps flat columns into nested priceList and omits missing prices.

## Seed fixtures
Seed script `server/prisma/seed.ts`, `npm run db:seed` inside server. Upserts stable IDs with empty updates so repeated runs don't reset stock or counters. Synthetic data, not real customers.

| ID | Email | Country | Currency | Completed / abandoned |
|---|---|---|---|---|
| customer-001 | james@example.com | GB | GBP | 3 / 1 |
| customer-002 | emma@example.com | IE | EUR | 2 / 0 |
| customer-003 | oliver@example.com | GB | GBP | 0 / 0 |

Coupons: James SAVE10 (10%, all), FURN20 (20%, furniture), EXPIRED15 (15%, all, expired); Emma ELEC15 (15%, electronics), SAVE10 (10%, all); Oliver none.

| Product ID | Name | Category | Stock | Backorder | GBP minor | EUR minor |
|---|---|---|---:|---|---:|---:|
| product-001 | Office Chair | furniture | 20 | no | 14999 | 17999 |
| product-002 | Standing Desk | furniture | 5 | no | 29999 | 34999 |
| product-003 | Wireless Keyboard | electronics | 30 | no | 4999 | 5999 |
| product-004 | Gaming Monitor | electronics | 0 | no | 24999 | 28999 |
| product-005 | Wireless Mouse | electronics | 0 | yes | 2999 | 3499 |
| product-006 | Desk Mat | null | 15 | no | 1499 | absent |
| product-007 | USB-C Hub | electronics | 10 | no | absent | 3999 |

## Verification commands
From root: `docker compose up -d`, `docker ps`, `git status`. From server: `npm run dev`, `npx prisma validate`, `npx prisma migrate dev --name <migration_name>` (only when schema changes), `npx prisma generate`, `npx tsc --noEmit`, `npm run db:seed`, `npx prisma studio`. From client: `npm run dev`, `npm run build`, `npm run lint`. Use separate terminals. Never reset the database without approval. Confirm actual versions and config. Keep `.env` ignored and commit example configs only. Seed file is outside current src-only TypeScript check; successful execution is not full static type checking, so include seed in a separate check later.

## First Codex request
Read AGENTS.md and docs/FENA_HANDOFF.md, and the original assessment/backlog if present. Inspect the current repository without changing anything first. Verify FENA-010 build/lint and Git status, report any blockers, and propose a small FENA-011 schema plan. Continue one ticket at a time, explain your changes in simple terms, and stop for my approval before moving to FENA-012.
