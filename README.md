# DukaanMitra AI

The intelligent growth partner for Nepal's local businesses — combining QR storefronts, a multilingual AI shopping assistant, cultural festival campaign intelligence, RBAC dashboards, and cryptographically verified **eSewa ePay v2** and **Khalti ePayment v2** payments.

## Quick Start

```bash
npm install --legacy-peer-deps
cp .env.example .env
npm run dev
```

The unified Express + Vite server listens on `http://localhost:3000`.

Production build & start:

```bash
npm run build
npm start
```

## Demo Accounts (Pre-seeded)

| Role | Email | Password | Experience |
| --- | --- | --- | --- |
| Customer | `customer@dukaanmitra.demo` | `CustomerDemo2026!` | Browse shops, AI chat, eSewa/Khalti checkout, order tracking |
| Shopkeeper | `shopkeeper@dukaanmitra.demo` | `ShopkeeperDemo2026!` | Koshi Bazaar Grocery (Biratnagar), inventory, orders, payment ledger, AI marketing, QR codes |
| Super Admin | `admin@dukaanmitra.demo` | `AdminDemo2026!` | Platform analytics, payment verification metrics, shop suspension, security audit logs |

## Payment Gateway Integration (eSewa & Khalti)

Both gateways operate in **Live Mode** when environment secrets are configured and automatically switch to a clearly labeled **Signed Sandbox Simulator** when secrets are absent.

### Environment Variables

- **eSewa ePay v2**
  - `ESEWA_MERCHANT_CODE` (sandbox code from eSewa merchant portal, e.g., `EPAYTEST`)
  - `ESEWA_SECRET_KEY` (HMAC-SHA256 merchant secret)
  - `ESEWA_BASE_URL` (`https://rc-epay.esewa.com.np` for sandbox, `https://epay.esewa.com.np` for production)
- **Khalti ePayment v2**
  - `KHALTI_SECRET_KEY` (`Authorization: Key <secret>` live/sandbox secret key)
  - `KHALTI_BASE_URL` (`https://dev.khalti.com` for sandbox, `https://khalti.com` for production)

### Security Guarantees

- Order subtotals, delivery fees, and Khalti paisa amounts (`NPR × 100`) are recomputed strictly on the server from authoritative catalog prices.
- eSewa callbacks are Base64-decoded, verified using **HMAC-SHA256 + `crypto.timingSafeEqual`**, checked for exact amount equality, and confirmed via a **server-to-server status API call** before settling the order.
- Khalti callbacks are never trusted from the browser redirect alone; the backend executes **`POST /api/v2/epayment/lookup/`** with the `pidx`, verifies `status === "Completed"` and exact integer paisa amount, and enforces idempotency per transaction.
- Digital orders cannot be marked `ready_for_delivery`, `shipped`, or `delivered` until payment verification succeeds.
- Use the Sandbox screen buttons (**Cancel**, **Simulate Failure**, **Test Amount Mismatch**, **Test Tampered Signature / Invalid pidx**) to exercise every security check end-to-end.

## API Documentation

OpenAPI 3.0 specification is served at `GET /api/docs`.

## Firebase Readiness

- `firebase-blueprint.json` defines all Firestore collections and schema limits.
- `firestore.rules` enforces ownership checks, prevents role self-escalation, protects `paymentTransactions` as server-write-only, and denies all unspecified paths by default. Please review and test rules in the Firebase emulator before deploying to production.
