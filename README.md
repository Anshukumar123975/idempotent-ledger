# Idempotent Ledger

A backend-focused FinTech project that demonstrates how to build a payment/ledger system with **atomic transfers, double-entry accounting, idempotency, concurrency control, and asynchronous webhook processing**.

## Features Implemented

- Node.js + Express REST API
- PostgreSQL using raw `pg`
- PostgreSQL connection pooling
- SQL database migrations
- Account creation and retrieval
- Account balance calculation from ledger entries
- Double-entry ledger
- Atomic money transfers
- PostgreSQL transactions (`BEGIN` / `COMMIT` / `ROLLBACK`)
- Row-level locking with `SELECT ... FOR UPDATE`
- Consistent account lock ordering
- Header-based idempotency
- Database-enforced unique idempotency keys
- Concurrent idempotency testing
- Redis
- BullMQ
- Asynchronous webhook processing
- HMAC-SHA256 webhook signature verification
- Webhook retry handling
- Webhook idempotency
- `payment.succeeded` and `payment.failed` webhook handling
- Basic HTML/CSS/JavaScript frontend for manual testing
- Jest integration/concurrency tests

---

## Architecture

```text
                         ┌──────────────────┐
                         │     Frontend     │
                         └────────┬─────────┘
                                  │
                                  ▼
                         ┌──────────────────┐
                         │   Express API    │
                         └───────┬──────────┘
                                 │
                    ┌────────────┴────────────┐
                    │                         │
                    ▼                         ▼
              PostgreSQL                 Webhook API
                    │                         │
                    │                  HMAC Verification
                    │                         │
                    │                         ▼
                    │                    BullMQ / Redis
                    │                         │
                    │                         ▼
                    │                   Webhook Worker
                    │                         │
                    └────────────┬────────────┘
                                 ▼
                           Ledger / DB
```

---

# Database Design

## Accounts

Stores the financial accounts.

```text
accounts
├── id
├── name
├── type
└── created_at
```

Supported account types:

```text
customer
merchant
platform_fees
```

`id` is a UUID primary key.

---

## Transactions

Represents a logical financial operation.

```text
transactions
├── id
├── idempotency_key
├── status
├── gateway_payment_id
├── source_account_id
├── destination_account_id
└── created_at
```

Transaction statuses currently supported:

```text
pending
completed
failed
reversed
```

The `idempotency_key` has a PostgreSQL `UNIQUE` constraint.

---

## Ledger Entries

Stores the actual financial movements.

```text
ledger_entries
├── id
├── transaction_id
├── account_id
├── amount
├── direction
└── created_at
```

A transfer creates two entries:

```text
Source Account      → debit
Destination Account → credit
```

For a ₹500 transfer:

```text
Source      debit   50000 paise
Destination credit  50000 paise
```

The ledger is therefore double-entry.

---

# Why a Ledger?

The system does not store a mutable balance directly on the account.

Instead:

```text
Balance = SUM(credits) - SUM(debits)
```

This provides a transaction history that can be inspected and audited.

---

# Money Representation

Amounts are stored as integer **paise** using PostgreSQL `BIGINT`.

```text
₹500.00
   ↓
50000 paise
```

This avoids floating-point precision problems in financial calculations.

---

# Atomic Transfers

Transfers execute inside a PostgreSQL transaction.

```text
BEGIN
  │
  ├── Create transaction
  │
  ├── Lock source and destination accounts
  │
  ├── Create debit ledger entry
  │
  ├── Create credit ledger entry
  │
  ├── Verify ledger is balanced
  │
  └── Mark transaction completed
  │
COMMIT
```

If any operation fails:

```text
ROLLBACK
```

This prevents a partial transfer such as:

```text
debit succeeds
credit fails
```

---

# Concurrency Control

Accounts involved in a transfer are locked using:

```sql
SELECT ...
FROM accounts
WHERE id IN (...)
ORDER BY id
FOR UPDATE;
```

`FOR UPDATE` obtains row-level locks so concurrent operations involving the same accounts are coordinated.

The consistent ordering of account locks also helps reduce deadlock risk.

---

# Idempotency

The transfer API accepts an idempotency key through the request header:

```http
Idempotency-Key: payment-123
```

The database enforces uniqueness:

```sql
UNIQUE(idempotency_key)
```

Transfers use:

```sql
INSERT INTO transactions (...)
VALUES (...)
ON CONFLICT (idempotency_key)
DO NOTHING;
```

This makes PostgreSQL the final authority for duplicate prevention.

For example:

```text
Request A ───────────────┐
                         │
Request B ───────────────┼── same idempotency key
                         │
Request C ───────────────┘
                         ↓
                   One transaction
```

---

# Concurrent Idempotency Testing

The project includes a test that sends **10 simultaneous requests using the same idempotency key**.

Expected result:

```text
10 requests
     ↓
1 transaction
```

This verifies that idempotency is enforced correctly even when requests arrive concurrently.

Run:

```bash
npm test
```

---

# Webhook Processing

Webhook processing is asynchronous.

```text
Payment Gateway
      │
      ▼
Webhook Endpoint
      │
      ▼
HMAC Verification
      │
      ▼
BullMQ
      │
      ▼
Redis
      │
      ▼
Webhook Worker
      │
      ▼
PostgreSQL
      │
      ▼
Ledger / Transaction
```

The API accepts and queues the webhook while the worker performs the processing asynchronously.

---

# Webhook Security

Webhook requests are verified using HMAC-SHA256.

Conceptually:

```text
signature = HMAC-SHA256(secret, raw request body)
```

The calculated signature is compared against the signature supplied by the webhook sender.

The implementation uses timing-safe comparison to avoid timing-based comparison issues.

Invalid webhook signatures are rejected.

---

# Webhook Idempotency

Payment gateways may deliver the same event more than once.

For example:

```text
payment.succeeded
payment.succeeded
payment.succeeded
```

The system uses the gateway payment identifier to derive an idempotency key.

This ensures that the same payment cannot create multiple financial transactions.

The PostgreSQL unique constraint provides the final duplicate-protection mechanism.

---

# Webhook Events

The current implementation handles:

```text
payment.succeeded
payment.failed
```

### `payment.succeeded`

The worker:

```text
Webhook
   ↓
Validate event
   ↓
Create/reuse transaction
   ↓
Execute transfer
   ↓
Create ledger entries
   ↓
Complete transaction
```

### `payment.failed`

The transaction is recorded as failed without creating successful transfer ledger entries.

---

# Webhook Retries

BullMQ is configured with retry behavior for failed jobs.

The queue uses multiple attempts with exponential backoff.

Conceptually:

```text
Job
 ↓
Failure
 ↓
Retry
 ↓
Failure
 ↓
Retry
 ↓
Failure
 ↓
Job failed
```

This helps handle temporary processing failures.

---

# Connection Pooling

PostgreSQL connections are managed using `pg.Pool`.

Instead of opening a new database connection for every request:

```text
Application
     │
     ▼
 Connection Pool
  ┌──┬──┬──┬──┐
  │  │  │  │  │
  ▼  ▼  ▼  ▼  ▼
 DB connections
```

Transactions acquire a client from the pool and release it after completion.

---

# Database Migrations

Schema changes are managed using SQL migration files.

```text
db/
├── migrations/
│   ├── 001_create_accounts.sql
│   ├── 002_create_transactions.sql
│   ├── 003_create_ledger_entries.sql
│   ├── 004_create_ledger_indexes.sql
│   ├── 005_add_payment_gateway_id.sql
│   └── 006_add_transaction_accounts.sql
└── migrate.js
```

Applied migrations are tracked in:

```text
schema_migrations
```

This prevents an already-applied migration from running again.

Run migrations with:

```bash
npm run db:migrate
```

---

# Frontend

A basic frontend is included for manual API testing.

It currently supports:

- Creating accounts
- Creating transfers
- Checking account balances
- Displaying transfer activity
- Checking server health

The frontend uses plain:

```text
HTML
CSS
JavaScript
```

The primary focus of this project remains the backend and financial-system design.

---

# Testing

The project includes Jest tests covering important behavior such as:

- Idempotency concurrency
- Webhook integration
- Webhook signature generation/verification

Run:

```bash
npm test
```

---

# Project Structure

```text
idempotent-ledger/
│
├── db/
│   ├── migrations/
│   └── migrate.js
│
├── src/
│   ├── controllers/
│   ├── routes/
│   ├── services/
│   ├── workers/
│   ├── db/
│   └── app.js
│
├── public/
│   ├── index.html
│   ├── style.css
│   └── script.js
│
├── test/
│
├── docker-compose.yml
├── package.json
├── .env.example
└── README.md
```

---

# Running Locally

## 1. Install dependencies

```bash
npm install
```

## 2. Configure environment variables

Create a `.env` file using `.env.example` as a reference.

Configure:

- PostgreSQL
- Redis
- Webhook secret

## 3. Start infrastructure

```bash
docker compose up -d
```

## 4. Run migrations

```bash
npm run db:migrate
```

## 5. Start the API

```bash
npm run dev
```

## 6. Start the webhook worker

```bash
node src/workers/webHook.worker.js
```

## 7. Run tests

```bash
npm test
```

---

# Example Transfer

```http
POST /transfers
Content-Type: application/json
Idempotency-Key: payment-123
```

```json
{
  "sourceAccountId": "source-account-id",
  "destinationAccountId": "destination-account-id",
  "amount": 50000
}
```

Here:

```text
50000 paise = ₹500
```

---

# Engineering Concepts Demonstrated

This project demonstrates practical understanding of:

- ACID transactions
- Atomicity
- Database constraints
- Idempotency
- Race conditions
- Concurrency control
- Row-level locking
- Double-entry bookkeeping
- Ledger-based balance calculation
- PostgreSQL indexes
- Connection pooling
- Redis
- Message queues
- Asynchronous processing
- Webhook security
- HMAC verification
- Retry mechanisms
- Failure handling
- Database migrations
- Integration testing
- Concurrency testing

---

# Design Decisions

### Raw PostgreSQL instead of an ORM

The project intentionally uses `pg` so SQL, constraints, transactions, row-level locks, and database behavior remain explicit and easy to reason about.

### Ledger instead of Mutable Balances

Balances are derived from ledger entries so the system retains a record of financial movements.

### Database-Enforced Idempotency

The database's unique constraint is used as the final authority for preventing duplicate financial operations.

### Integer Money Representation

Amounts are stored as integer paise rather than floating-point rupees to avoid precision issues.

### Asynchronous Webhooks

BullMQ and Redis separate webhook ingestion from processing and provide retry capabilities.

---

# Current Scope

The project currently focuses on the core payment-ledger workflow:

```text
Accounts
   ↓
Transfers
   ↓
Double-entry Ledger
   ↓
Idempotency
   ↓
Concurrency Safety
   ↓
Webhooks
   ↓
Redis + BullMQ Worker
```

The implementation is intended as a learning and portfolio project demonstrating backend and FinTech system-design concepts.
