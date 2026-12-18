# Lokal Marketplace Admin API

Node.js / Express / Mongoose service for the Super Admin panel. Configure the environment from `.env.example`, then run `npm install`, `npm run seed:admin` once, and `npm start`. Never enable public Super Admin registration.

## First Super Admin Bootstrap

Run `npm run seed:admin` once against the target database before enabling admin access:

1. **Interactive mode (recommended):** Run `npm run seed:admin` in a terminal. When no admin user exists, it prompts for the Super Admin's full name, email, and a hidden password (minimum 16 characters, with confirmation).
2. **Environment variable mode:** For non-interactive shells, set `SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL`, and a unique `SEED_ADMIN_PASSWORD` (at least 16 characters) for that single command only, then remove those variables from the shell/environment immediately after creation. Never commit seed credentials to `.env` or source control.
3. **Verification & Idempotency:** The bootstrap ensures system roles (`Super Admin` with `['*']`, `Operations Manager`, `Finance Manager`, `Support Staff`) and permissions, creates the first `AdminUser` with bcrypt password hashing only when zero admin users exist, logs an `admin.seed` audit entry, and verifies the saved email, `isActive: true`, and `Super Admin` role without printing the password.
4. **If an admin already exists:** The command stops without creating a duplicate account and prints safe recovery steps (using `POST /api/auth/forgot-password` when Resend is configured, or having an active Super Admin manage access via `/api/admin/staff`).

## API

`GET /api/health`; `/api/auth`: `POST /login`, `/refresh`, `/logout`, `/change-password`, `/forgot-password`, `/reset-password`, `GET /me`.

All `/api/admin` endpoints except health and auth require a bearer access token and a permission assigned to the current admin's role. `/dashboard`; `/customers` and customer booking/payment/status routes; `/workers`, worker profile/earnings/documents/verification/status; `/services` and `/services/:id/images`, `/categories`, `/service-areas`; `/bookings`, status/assign/reschedule/extra charges; `/payments`, recording/capture/cash reconciliation; `/refunds`; `/commission-rules`; `/ledger`, append-only adjustments and reversals; `/payouts`, approval/rejection/hold/release, successful/failed `/settlements`; `/complaints`; `/support-tickets`; `/reviews`; `/notifications`; `/coupons`; `/settings`; `/audit-logs`; `/reports/financial`; `/roles`, `/permissions` and `/staff`.

List APIs accept `page`, `limit` (maximum 100), `q`, and `status` where applicable. Money is stored in integer paise. Commission `percentage` values are basis points (10000 = 100%); `fixed` values are paise. Online captures are recorded into platform books only; there are no split payments or worker wallets. Settlement writes require a unique `Idempotency-Key` and a bank/UPI reference. Financial ledger and audit records are append-only; corrections must use adjustment/reversal entries.

MongoDB transactions require a replica set (MongoDB Atlas is supported). Keep database credentials, JWT secrets, Cloudinary secrets, and Resend credentials in the hosting provider's secret environment, never in source control. Resend is optional during initial deployment. To enable password reset emails, configure `RESEND_API_KEY` and `PASSWORD_RESET_FROM_EMAIL` together; the sender address must belong to a domain verified with Resend. Until both are configured, forgot-password requests return HTTP 503 before generating a reset token. When enabled, emails contain the raw, single-use token, which expires after 15 minutes; only its SHA-256 hash and expiry are stored in MongoDB. The token is never returned by the API.

Platform merchant account settings are optional at server startup. Configure `PLATFORM_MERCHANT_ACCOUNT_NAME` and `PLATFORM_MERCHANT_ACCOUNT_REFERENCE` before recording online payments; otherwise online payment recording returns HTTP 503. Cash payment recording remains available without those settings. Online captures are recorded into platform books only after an administrator verifies the gateway transaction and configured platform merchant account; a gateway reference alone is not proof of capture, and the API does not provide a payment gateway integration or move money. Private KYC documents use Cloudinary authenticated assets and expiring private-download URLs. Do not expose document URLs to unauthenticated callers.

Tax is deliberately not calculated. Obtain professional validation before configuring tax treatment or tax reporting.

## Render

Create a Web Service with root directory `backend`, build command `npm install`, and start command `npm start`. Set production environment variables from `.env.example`, use a MongoDB Atlas replica-set URI, set the exact HTTPS Admin Panel origin in `ADMIN_APP_ORIGIN`, and configure a health check at `/api/health`. Resend credentials are optional for the initial deployment; set both when enabling password reset emails. Add merchant account settings only when online payment recording is enabled. If the React app is deployed on a separate host, set `VITE_ADMIN_API_URL` at frontend build time to the Render API base ending in `/api`. Run the seed command explicitly against the intended database before enabling admin access. Startup creates declared indexes but performs no production data reset or destructive migration.

## Tests

Run `npm test`. Tests use an isolated in-memory replica set and never call external payment or payout providers.
