# Fena Orders

A local orders app for the Fena assessment. Browse products, place orders, and simulate payments and full refunds. The backend expires unpaid orders and logs confirmations for successful payments.

## Run locally

Tested with Node.js 26.13.1, npm 11.20.0, and Docker Compose 5.8.1. Start Docker, then run this from the repository root.

```sh
docker compose up -d postgres
```

In a terminal at the repository root, set up the backend.

```sh
cd server
cp .env.example .env
npm ci
npx prisma migrate deploy
npx prisma generate
npm run db:seed
npm run dev
```

Leave it running. Open [API health](http://127.0.0.1:5001/health) and expect `"database": "connected"`. In another terminal at the repository root, start the frontend.

```sh
cd client
cp .env.example .env
npm ci
npm run dev
```

Open [the app](http://localhost:5173). Keep your existing `.env` files if you already have local settings. To stop, use Ctrl+C in both terminals and run `docker compose stop postgres` from the root.

## Demo the order flow

1. In **Checkout**, enter `james@example.com`, add one **Office Chair**, and apply `FURN20`.
2. Click **Review order**. Expect **£143.99** (£149.99 − £30.00 + £24.00 VAT). Click **Place order → View order**.
3. Simulate a failed payment, then a successful one. Look for **Paid** and the sent status under **Confirmation email**.
4. Click **Simulate full refund → Confirm full refund** and expect **Refunded**.

For expiry, place a separate order and leave it unpaid for ten minutes with the backend running. It becomes **Expired** and releases its reserved stock. A refund leaves stock alone. [Other seeded customers and coupons](docs/FENA_HANDOFF.md#seed-fixtures)

## API

Try a checkout preview without reserving stock. The total is returned in minor units (`14399` GBP).

```sh
curl http://127.0.0.1:5001/api/orders/preview \
  -H 'Content-Type: application/json' \
  -d '{
    "email":"james@example.com",
    "items":[{"productId":"product-001","quantity":1}],
    "couponCode":"FURN20"
  }'
```

Use the same body with `POST /api/orders` to place the order. `GET /api/orders` lists orders, and `GET /api/orders/:id` shows the details. The payment and refund simulation routes require an `Idempotency-Key`. [Order routes](server/src/modules/orders/order.routes.ts)

## Architecture

### Local implementation

```mermaid
flowchart TB
    UI["React UI<br/>Products, checkout, and orders"]
    subgraph Node["Node.js process"]
        API["Express API<br/>Routes → controllers → services<br/>Catalog, checkout, payments, refunds"]
        Expiry["Expiry worker<br/>Polls every 5 seconds"]
        Confirmation["Confirmation worker<br/>Claims jobs every 2 seconds"]
        Prisma["Prisma Client<br/>PostgreSQL adapter"]
    end
    DB[("PostgreSQL in Docker<br/>Orders, stock, payment history<br/>Confirmation queue and attempt history")]
    Output["Server console<br/>Simulated confirmation email"]

    UI <-->|"HTTP / JSON"| API
    API -->|"Read and write"| Prisma
    Expiry -->|"Expire and release stock"| Prisma
    Confirmation -->|"Claim and update jobs"| Prisma
    Prisma <-->|"SQL and transactions"| DB
    Confirmation -->|"Simulated delivery"| Output
```

React calls Express. Express and both background workers share PostgreSQL through Prisma. Orders link to customers and contain product lines. Payment attempts, refunds, and confirmation attempts are stored for history.

### Proposed production deployment

```mermaid
flowchart TB
    User["Browser"]
    Static["HTTPS frontend hosting<br/>React build"]
    Gateway["HTTPS ingress<br/>Authentication and rate limits"]
    API["Express API instances<br/>Order-level authorization"]
    Expiry["Order expiry worker processes"]
    Confirmation["Confirmation worker processes"]
    DB[("Private PostgreSQL<br/>Orders, stock, and durable queue<br/>Backups and restore")]
    Payments["Payment provider<br/>Verified webhook events"]
    Email["Email provider<br/>Delivery idempotency"]

    User -->|"Load app"| Static
    User <-->|"API requests"| Gateway
    Gateway <-->|"Route requests"| API
    API <-->|"Prisma and SQL"| DB
    Expiry <-->|"Overdue orders and stock updates"| DB
    Confirmation <-->|"Job claims and retry history"| DB
    API -->|"Payment and refund requests"| Payments
    Payments -->|"Webhook over HTTPS"| Gateway
    Confirmation -->|"Send confirmation"| Email
```

Payments, refunds, and email are simulated locally. Production would add authentication, separate worker processes, managed backups, and real payment and email providers. [Production readiness](docs/FENA_HANDOFF.md#production-readiness-and-recovery)

## Tests

From `server/` with PostgreSQL running:

```sh
npm run test:unit
npm run test:integration
npm run test:workers
npx tsc --noEmit
```

Unit tests cover pricing and checkout rules. API tests use a temporary database and cover cases such as competing checkouts and duplicate refunds. Worker tests use isolated schemas and cover expiry, retries, and restart recovery. The API test runner uses `TEST_DATABASE_URL` if set and otherwise uses `DATABASE_URL`. The role must be able to create and drop its temporary database.

From `client/`, run `npm run lint` and `npm run build`.

[Technical decisions](docs/TECHNICAL_DECISIONS.md) · [AI-assisted development](docs/AI_ASSISTED_DEVELOPMENT.md)
