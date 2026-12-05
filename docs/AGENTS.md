# Fena Orders — Codex project instructions

## Mission and working agreement
Build the Orders module for the Fena full-stack engineering assessment, due December 11, 2026. The developer is learning backend architecture and wants spec-driven, incremental work. Continue from the existing repository; do not rebuild it. Read `docs/Fena_Orders_Spec_Driven_Backlog.pdf` (or the companion `docs/FENA_HANDOFF.md`) and the original assessment if available. The original assessment overrides this handoff if there is a discrepancy.

- Start by inspecting the repository, package versions, Prisma config/schema, migrations, current Git status and existing code. Do not assume the handoff perfectly matches disk.
- Current checkpoint: FENA-010 product listing works after fixing a missing currency utility. Its final build/lint/commit were instructed but not explicitly confirmed. Verify these before starting FENA-011. Do not discard uncommitted work.
- Work on exactly one ticket at a time. Before edits, briefly explain the objective, planned files, and any important decisions. Make small coherent changes, explain the code in plain language, run relevant checks, report results and stop for user approval before starting the next ticket. Do not automatically commit unless the user asks. Never claim a test passed without running it.
- Prefer simple, readable TypeScript and maintain existing conventions. Avoid unnecessary dependencies, sweeping refactors, premature abstractions, and microservices. Ask before destructive commands, database resets, major upgrades, or changes outside the ticket.
- Use AI openly as required by the assessment. Record actual AI-assisted changes, review, tests and corrections for FENA-035. Do not fabricate evidence or experience.

## Existing project
Repository root: `/Users/apet/Documents/dev/fena-orders` (local Mac). `client/`, `server/`, `docs/`, root `docker-compose.yml`, `.gitignore`. Git branch main. Inspect actual paths rather than depending on this absolute path.

- Client: React, Vite, TypeScript, Tailwind CSS v4 with Vite plugin, React Router v7, ESLint. `npm run dev` in client, usually port 5173. `npm run build`, `npm run lint`.
- Server: Express, TypeScript, tsx, cors, dotenv, PostgreSQL + Prisma 7.10.1 (CLI and client), @prisma/adapter-pg v7, pg. `npm run dev` in server, port 5001. `npx tsc --noEmit` in server.
- PostgreSQL 17 in Docker Compose, container `fena-postgres`, port 5432, database `fena_orders`. Local development credentials are in the environment example / compose file. Do not expose real secrets or commit `.env` files.
- Run Prisma commands from **server/**, not repository root. Root `npx prisma` previously selected incompatible Prisma 8 RC. Do not upgrade Prisma or replace the working config. Existing config was named `prisma7.config.ts`; inspect it and actual CLI behavior. Client generation was to `node_modules/@prisma/client`; shared client uses the PG adapter.
- macOS AirTunes/Control Center occupies port 5000; keep backend on 5001. Do not kill the macOS service.
- TypeScript server config uses NodeNext module and moduleResolution (legacy `node` was removed in installed TS). Preserve working package/module conventions.

## Architecture
Modular monolith: route -> controller -> service -> Prisma/PostgreSQL. `server/src/app.ts` configures Express, `index.ts` connects and starts it, `config/env.ts` centralizes environment, `lib/prisma.ts` exports shared client, `middlewares/error.middleware.ts` handles errors. Modules in `src/modules/`, workers in `src/workers/`, helpers in `src/utils/`. Root GET and GET `/health` exist; health queries database and returns 200 or 503. Register new routes before error middleware. Extend error handling for expected business/validation errors; avoid exposing internal details.

Frontend: `src/pages/`, `components/`, `services/`, `types/`, `utils/`, `hooks/`, `layouts/`, `config/`. `main.tsx` wraps BrowserRouter; `App.tsx` defines nested routes using `MainLayout` and Outlet. `/` products, `/checkout` placeholder, `/orders` placeholder, wildcard not found. `config/env.ts` reads VITE_API_URL (default http://localhost:5001). `services/api.ts` provides generic `apiRequest<T>` using fetch; currently throws generic errors on non-OK responses. Product service fetches `/api/products`; ProductCard renders both currencies and stock status; ProductsPage handles loading/error/retry/empty and grid. Currency helper `src/utils/currency.ts` formats integer minor units via Intl.NumberFormat. No cart/order selection yet.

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

## Next ticket: FENA-011
Design and implement Order and OrderItem models. First inspect original requirements and existing schema. Plan state transitions and snapshot fields, customer/product relations, currency and delivery country snapshots, timestamps including expiresAt, integer amounts, quantity and any reservation accounting needed later. Keep payment/refund/notification implementation for their own tickets, but ensure schema can accommodate them. Avoid hard-coding unreviewed policies. Validate/format schema, create non-destructive migration, generate client, verify tables and TypeScript. Explain decisions and stop before FENA-012. If FENA-010 checks are not complete, finish those first with user approval.

See `docs/FENA_HANDOFF.md` for remaining backlog, existing data and acceptance checks.
