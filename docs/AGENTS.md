# Fena Orders — Codex project instructions

## Mission and working agreement
Build the Orders module for the Fena full-stack engineering assessment, due December 11, 2026. The developer is learning backend architecture and wants spec-driven, incremental work. Continue from the existing repository; do not rebuild it. Read `docs/Fena_Orders_Spec_Driven_Backlog.pdf` (or the companion `docs/FENA_HANDOFF.md`) and the original assessment if available. The original assessment overrides this handoff if there is a discrepancy.

- Start by inspecting the repository, package versions, Prisma config/schema, migrations, current Git status and existing code. Do not assume the handoff perfectly matches disk.
- Use the [handoff checkpoint](FENA_HANDOFF.md#checkpoint) for current ticket status and verification details. Preserve uncommitted work.
- Work on exactly one ticket at a time. Before edits, briefly explain the objective, planned files, and any important decisions. Make small coherent changes, explain the code in plain language, run relevant checks, report results and stop for user approval before starting the next ticket. Do not automatically commit unless the user asks. Never claim a test passed without running it.
- Prefer simple, readable TypeScript and maintain existing conventions. Avoid unnecessary dependencies, sweeping refactors, premature abstractions, and microservices. Ask before destructive commands, database resets, major upgrades, or changes outside the ticket.
- Use AI openly as required by the assessment. Record actual AI-assisted changes, review, tests and corrections for FENA-035. Do not fabricate evidence or experience.

## Existing project
Repository root: `/Users/apet/Documents/dev/fena-orders` (local Mac). `client/`, `server/`, `docs/`, root `docker-compose.yml`, `.gitignore`. Git branch main. Inspect actual paths rather than depending on this absolute path.

- Client: React, Vite, TypeScript, Tailwind CSS v4 with Vite plugin, React Router v7, ESLint. `npm run dev` in client, usually port 5173. `npm run build`, `npm run lint`.
- Server: Express, TypeScript, tsx, cors, dotenv, PostgreSQL + Prisma 7.10.1 (CLI and client), @prisma/adapter-pg v7, pg. `npm run dev` in server, port 5001. `npx tsc --noEmit` in server.
- PostgreSQL 17 in Docker Compose, container `fena-postgres`, address `127.0.0.1:5432`, database `fena_orders`. Local development credentials are in the example environment and Compose file. Keep runtime `.env` files out of Git.
- Run Prisma commands from **server/** with the installed CLI. It loads `prisma7.config.ts` and generates the Prisma Client in `node_modules/@prisma/client`. The shared client uses the PostgreSQL adapter. Use `npx prisma migrate deploy` to apply existing migrations and `npm run db:seed` to insert missing sample fixtures.
- macOS AirTunes/Control Center occupies port 5000; keep backend on 5001. Do not kill the macOS service.
- TypeScript server config uses NodeNext module and moduleResolution (legacy `node` was removed in installed TS). Preserve working package/module conventions.

## Architecture
The modular monolith follows route → controller → service → Prisma/PostgreSQL. `server/src/app.ts` configures Express and routes. `index.ts` verifies the database connection, starts the server and background workers, and coordinates shutdown. Shared configuration and Prisma live under `src/config/` and `src/lib/`. The API uses explicit input validation and centralized error handling. `GET /health` checks PostgreSQL and returns 200 or 503. Register new routes before the error middleware and keep internal details out of responses.

The frontend uses React Router and a shared layout. `/` browses the product catalog, `/checkout` handles product selection and quantities, and `/orders` and `/orders/:id` show and manage saved orders. The wildcard route shows a not-found page. The generic `apiRequest<T>` helper uses `VITE_API_URL` and surfaces server error messages when available. The UI formats integer minor units with `Intl.NumberFormat`.

## Business requirements and guardrails
- Existing customers and products are provided as structures; seed initial records. No registration, authentication, customer management or product management required.
- Browse products and create orders with one or more products and positive integer quantities. Require an existing customer's email. Customer's configured currency controls pricing and delivery country controls VAT. Do not infer currency solely from country.
- Coupons belong to customer; reject expired, foreign, or ineligible codes. Category-specific coupon applies only to matching product lines; null category applies to all (chosen assumption). Validate percentage 0–100; whole numbers assumed in existing schema. Decide and document coupon reuse policy based on original assessment.
- Prices exclude VAT; all monetary amounts in integer minor units, no float money. Backend authoritative; never trust client totals. Discount before VAT is a proposed assumption; verify original requirements, confirm current UK and Ireland standard VAT using official sources before implementing, and document rounding policy. Reject products without price for customer currency. Snapshot names, unit prices, quantities, discounts, VAT and totals so historical orders do not change.
- Prevent overselling with database transactions and concurrency-safe conditional writes/locking. Decide and document stock reservation/deduction/release and backorder representation. Respect allowSellingWhenOutOfStock. Expiration must release reservations exactly once. Decide and document refund restocking policy.
- Simulate payment success/failure; unpaid orders expire automatically after 10 minutes independently of browser or customer activity. Persist expiration timestamp and use a server-side worker that catches overdue records after restart. No in-memory-only timer/job queue. Ensure payment/expiration races are resolved atomically; multiple instances must be safe. No real gateway.
- Successful payment must durably enqueue confirmation email asynchronously; notification failure must not reverse payment or lose notification. Use transactionally persisted job/outbox, retry/backoff and concurrency-safe claims with crash recovery; simulated email sender acceptable. Avoid duplicate logical notifications; explain limits of exactly-once delivery to external systems.
- Full refunds only for successfully paid orders, simulated locally. Prevent duplicate refunds and invalid state transitions transactionally.
- Order list/detail, status and relevant actions. No cloud provisioning, actual email provider, or deployment required.
- Automated tests for calculations, coupons, stock, API, payment/expiry/refund races, worker retries/restarts. Document production readiness and known limitations honestly.

## Reference documentation

See the [root README](../README.md) for setup and examples and the [handoff](FENA_HANDOFF.md) for the current checkpoint, remaining tickets, seed fixtures, and verification history.
