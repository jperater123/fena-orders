# Fena Orders

Fena Orders is a local full-stack assessment app. Browse a seeded product catalog, review checkout totals, place an order, and use the Orders page to simulate payment or a full refund. Express and PostgreSQL handle pricing, stock, and order history. The server expires unpaid orders and logs simulated order confirmations.

## Run locally

The setup was tested with Node.js **26.13.1**, npm **11.20.0**, Docker Compose **5.8.1**, and PostgreSQL **17**. Clone or download this repository and start Docker Desktop or another Docker engine with Compose support.

### 1. Start PostgreSQL

From the repository root:

```sh
docker compose up -d postgres
docker compose ps
```

PostgreSQL listens on `127.0.0.1:5432` and stores its data in a named Docker volume.

### 2. Set up and start the backend

Open a terminal at the repository root. On a fresh checkout, run:

```sh
cd server
cp .env.example .env
npm ci
npx prisma migrate deploy
npx prisma generate
npm run db:seed
npm run dev
```

Keep your existing `.env` if you already created one. Run Prisma commands from `server/`. The installed Prisma CLI and client are both 7.10.1, and the CLI loads [prisma7.config.ts](server/prisma7.config.ts).

Leave this terminal running. A request to `http://127.0.0.1:5001/health` should return HTTP 200 with `"database": "connected"`.

### 3. Set up and start the frontend

Open a second terminal at the repository root. On a fresh checkout, run:

```sh
cd client
cp .env.example .env
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). If you already have a client `.env`, keep it and check that its API URL points to your backend.

### Environment variables

| Variable | File | Local setting |
| --- | --- | --- |
| `DATABASE_URL` | `server/.env` | PostgreSQL connection string. The example matches the local Compose database. |
| `SERVER_HOST` | `server/.env` | Express bind address. Defaults to `127.0.0.1`. |
| `PORT` | `server/.env` | Express port. Defaults to `5001`. |
| `NODE_ENV` | `server/.env` | `development` for local use. |
| `VITE_API_URL` | `client/.env` | Backend base URL. Defaults to `http://localhost:5001`. |
| `TEST_DATABASE_URL` | Optional shell variable | PostgreSQL connection for the integration runner. Defaults to `DATABASE_URL`. The role needs permission to create and drop its temporary test database. |

The checked-in example files use local development settings. Keep your real `.env` files out of Git. To stop the frontend and backend, press Ctrl+C in their terminals. To stop PostgreSQL while keeping its saved data, run `docker compose stop postgres` from the root.

## Seed data

After applying the migrations and generating Prisma Client, run `npm run db:seed` from `server/`. This step is already included in the backend setup above. The [seed script](server/prisma/seed.ts) adds **3 sample customers, 5 coupons, and 7 products** using stable IDs. It inserts missing fixtures and preserves existing records, including stock, customer counters, and orders.

| Customer email | Delivery country | Currency | Coupons |
| --- | --- | --- | --- |
| `james@example.com` | GB | GBP | `SAVE10` for all items, `FURN20` for furniture, and expired `EXPIRED15` |
| `emma@example.com` | IE | EUR | `SAVE10` for all items and `ELEC15` for electronics |
| `oliver@example.com` | GB | GBP | None |

The catalog includes the GBP-only **Desk Mat**, the EUR-only **USB-C Hub**, the backorderable **Wireless Mouse**, and the out-of-stock **Gaming Monitor**. See the [full seed fixture list](docs/FENA_HANDOFF.md#seed-fixtures).

## Demo the order flow

1. In **Checkout**, enter `james@example.com`, add one **Office Chair**, and enter `FURN20`.
2. Click **Review order**. With the initial seed data, expect **£149.99 subtotal − £30.00 discount + £24.00 VAT = £143.99 total**. Review leaves stock available.
3. Click **Place order → View order**. The saved order starts as **Pending payment**, and stock is reserved.
4. Click **Simulate failed payment**. The payment history records the failure and the order remains payable until its ten-minute deadline. Click **Simulate successful payment** to see the order change to **Paid**.
5. The background worker records the simulated confirmation. Look under **Confirmation email** in the UI or for `Simulated confirmation email` in the backend terminal.
6. Click **Simulate full refund → Confirm full refund**. The order and original payment move to **Refunded**. Stock is kept as-is because the refund does not represent a physical return.

To see expiry, leave an order unpaid and keep the backend running. After the deadline, the expiry worker marks it **Expired** and returns its held stock. The Orders page lets you find it by email or status.

## API

Local base URL is `http://127.0.0.1:5001`. Requests with a body use `Content-Type: application/json`. Amounts are returned in integer minor units, so `14399` in GBP is £143.99.

| Method and path | Purpose |
| --- | --- |
| `GET /` | Check that the API is listening. |
| `GET /health` | Check API and PostgreSQL readiness. |
| `GET /api/products` | Return the full catalog alphabetically, with stock and available GBP/EUR prices. |
| `POST /api/checkout/customer` | Accept `{"email":"emma@example.com"}` and return the saved country and currency. |
| `POST /api/orders/preview` | Calculate a quote from email, items, and optional coupon. |
| `POST /api/orders` | Accept the same input as preview and create a pending order. |
| `GET /api/orders` | List orders with optional `page`, `limit`, `status`, and `customerEmail` filters. |
| `GET /api/orders/:id` | Return saved pricing, available actions, and payment, refund, and confirmation histories. |
| `POST /api/orders/:id/payments/simulate` | Record an `outcome` of `success` or `failure`. Requires `Idempotency-Key`. |
| `POST /api/orders/:id/refunds/simulate` | Simulate a full refund for a paid order. Requires `Idempotency-Key`. |

Create an order and copy `data.id` from the HTTP 201 response:

```sh
curl -i http://127.0.0.1:5001/api/orders \
  -H 'Content-Type: application/json' \
  -d '{"email":"james@example.com","items":[{"productId":"product-001","quantity":1}],"couponCode":"FURN20"}'
```

Set `ORDER_ID` to that reference. The first command pays it, the second refunds it, and the third fetches the saved history:

```sh
ORDER_ID='paste-the-order-reference-here'

curl -i "http://127.0.0.1:5001/api/orders/$ORDER_ID/payments/simulate" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-payment-1' \
  -d '{"outcome":"success"}'

curl -i "http://127.0.0.1:5001/api/orders/$ORDER_ID/refunds/simulate" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-refund-1' \
  -d '{}'

curl -i "http://127.0.0.1:5001/api/orders/$ORDER_ID"
```

In Thunder Client, use the same method and URL, select **Body → JSON**, and add the request key under **Headers** for payment or refund. Resend the same key to replay a request. Use a fresh key for a new payment attempt after a failure.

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

Checkout preview reads prices and availability. Placing an order reserves stock and saves the price snapshots in one transaction. A successful simulated payment records the capture, marks the order paid, and queues its confirmation in the same transaction. The confirmation worker sends independently of the API request. PostgreSQL keeps pending work across restarts, and row locks and claim tokens coordinate workers that run concurrently.

### Order lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: Place order and reserve stock
    PENDING_PAYMENT --> PENDING_PAYMENT: Record failed attempt before deadline
    PENDING_PAYMENT --> PAID: Successful payment keeps stock deduction
    PENDING_PAYMENT --> EXPIRED: Worker returns stock after ten minutes
    PAID --> REFUNDED: Full refund
```

The payment API rejects late attempts even before the expiry worker updates the order status. Full refunds preserve the original capture and leave inventory unchanged.

### Main data relationships

```mermaid
erDiagram
    CUSTOMER ||--o{ DISCOUNT_COUPON : owns
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--o{ ORDER_ITEM : contains
    PRODUCT ||--o{ ORDER_ITEM : appears_in
    ORDER ||--o{ PAYMENT : records
    ORDER ||--o{ REFUND : records
    PAYMENT ||--o{ REFUND : funds
    ORDER ||--o| NOTIFICATION : queues
    NOTIFICATION ||--o{ NOTIFICATION_ATTEMPT : records
```

Order creation requires at least one line. Each line links to a product and preserves the name, price, and totals shown at checkout. Database constraints allow only one capture and one successful full refund per order, while the history can include multiple attempts.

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

Locally, both workers start inside the backend and payment, refunds, and email are simulated. The proposed deployment adds the gateway, access controls, separately deployed workers, managed backups, and provider integrations. The queue remains in PostgreSQL so the paid order and its confirmation can still commit together. See the [production readiness review](docs/FENA_HANDOFF.md#production-readiness-and-recovery) for monitoring and recovery.

## Tests

From `server/`:

```sh
npm run test:unit
npm run test:integration
npm run test:workers
npx tsc --noEmit
```

Unit tests run in memory. API and worker tests require PostgreSQL. The API suite creates and removes a temporary database, and the worker tests create and remove isolated schemas. Both use their own fixtures.

From `client/`:

```sh
npm run lint
npm run build
```

See the [technical decisions and assumptions](docs/TECHNICAL_DECISIONS.md) and [AI-assisted development summary](docs/AI_ASSISTED_DEVELOPMENT.md).
