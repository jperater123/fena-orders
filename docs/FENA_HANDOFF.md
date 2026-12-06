# Fena Orders handoff

## Checkpoint

FENA-001 through FENA-036 have been reviewed. The clean public checkout passed dependency installation, migrations, seeding, all 53 reported automated tests, and the checkout-to-refund flow in Chrome. The editor-only Prisma skill files were removed from the published checkout with developer approval. [Setup and tests](../README.md)

The developer approved a browse-only catalog for FENA-010. Product selection and quantities are in Checkout. The original assessment takes precedence over the internal backlog. Notable backlog deviations are explicit validators in place of Zod, an unpaginated catalog, and validation of prices, stock, and email ambiguity at checkout. [Original assessment](Fena%20%E2%80%94%20Full-Stack%20Engineering%20Assessment.pdf) · [Spec-driven backlog](Fena_Orders_Spec_Driven_Backlog.pdf)

Development and verification notes by ticket are in the [original handoff](https://github.com/jperater123/fena-orders/blob/62fe20e/docs/FENA_HANDOFF.md).

## Production readiness and recovery

- **Access and delivery.** The local API and database bind to loopback. Before exposing the API, add HTTPS, authentication, order-level authorization, a restricted browser origin, and rate limits. Store secrets separately, use dedicated database roles, and integrate payment, refund, and email providers.
- **Recovery and operations.** Run workers separately, monitor overdue orders and failed jobs, and test database restores. Persisted deadlines and jobs let workers catch up after a restart. Use readiness checks and allow time for graceful shutdown. Keep customer data out of production logs.
- **Retries.** Add an order-creation request key so clients can safely retry after a lost response. Use provider-side email deduplication in case a worker sends an email and stops before saving the result.
- **Dependency audit.** The clean install reported a high-severity finding in `effect` via Prisma 7.10.1. Review a patched dependency set and rerun migrations and tests before deploying. [Advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw)

## Seed fixtures

Run `npm run db:seed` from `server/` after applying migrations and generating Prisma Client. The [seed script](../server/prisma/seed.ts) adds 3 sample customers, 5 coupons, and 7 products. It uses stable IDs and empty updates, so a second run adds missing fixtures and preserves existing stock, counters, and orders. The tables below describe the initial synthetic fixtures.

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
