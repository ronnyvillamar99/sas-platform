# SAS Platform — API Contract (v1)

> This document is the single source of truth shared by `sas-platform` (backend + web UI)
> and `sas-connect` (agent + SDKs). Any change here must be reflected in both repos.

Base URL: `http://localhost:4000/api/v1`

## Authentication

There are **two** authentication mechanisms:

| Mechanism | Header | Used by |
|---|---|---|
| JWT Bearer | `Authorization: Bearer <accessToken>` | The web dashboard |
| API Key | `X-API-Key: <key>` | Connected applications / the SAS Agent |

- Access tokens expire in **15 min**; refresh tokens expire in **7 days** and are rotated on use.
- API keys are generated with `crypto.randomBytes(32)` → `sas_<env>_<base64url>`.
  The **plaintext key is returned exactly once** (on creation/rotation); only a SHA-256
  hash is stored. To authenticate, the platform compares `sha256(headerKey)` with the stored hash.
- All integration endpoints are rate-limited to 120 req/min per API key.

---

## 1. Auth (JWT)

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/auth/login` | `{ email, password }` | `{ accessToken, refreshToken, user }` |
| POST | `/auth/refresh` | `{ refreshToken }` | `{ accessToken, refreshToken }` |
| POST | `/auth/logout` | `{ refreshToken }` | `{ ok: true }` |
| GET | `/auth/me` | – | `{ user }` |
| PUT | `/auth/password` | `{ currentPassword, newPassword }` | `{ ok: true }` |

`user = { id, email, name, role: "admin" | "operator" }`

Errors follow RFC7807-ish shape: `{ error: { code, message, details? } }` with proper HTTP status.

---

## 2. Clients (JWT)

Client fields: `externalId?` (**tu código de negocio**, ej. `NEG-1042` — único,
aceptado en toda la API de integraciones), `rucOrCedula`, `businessName` (razón social), `tradeName?`, `email?`, `phone?`,
`address`, `postalCode`, `city?`, `country?`, `notes?`,
`status: "active" | "inactive" | "archived"`.

| Method | Path | Notes |
|---|---|---|
| GET | `/clients?page&limit&search&status` | → `{ items, total, page, pages }` — `search` cubre razón social, RUC, email **y `externalId`** |
| GET | `/clients/:id` | → client + `subscriptions[]` + `invoices[]` (last 20) |
| POST | `/clients` | validates `rucOrCedula` (8–13 chars), required `businessName`, `address`, `postalCode` |
| PUT | `/clients/:id` | partial update |
| DELETE | `/clients/:id` | soft delete → `status: "archived"` |

---

## 3. Applications (JWT)

Application fields: `name`, `description?`, `webhookUrl?`, `webhookSecret` (auto-generated,
shown once), `status: "active" | "disabled"`, `lastHeartbeat?`, `agentVersion?`.

| Method | Path | Notes |
|---|---|---|
| GET | `/applications` | includes `planCount`, `activeSubscriptions`, `mrr`, derived `health: "online" \| "degraded" \| "offline"` |
| GET | `/applications/:id` | full detail |
| POST | `/applications` | → `{ application, apiKey }` — **apiKey plaintext only here** |
| PUT | `/applications/:id` | update name/description/webhookUrl/status |
| POST | `/applications/:id/rotate-key` | → `{ apiKey }` |
| DELETE | `/applications/:id` | blocked (409) if active subscriptions exist |

**Health derivation:** heartbeat < 5 min → `online`; < 30 min → `degraded`; else `offline`.
No heartbeat ever → `offline`.

---

## 4. Plans (JWT) — one plan belongs to exactly one application

Plan fields: `applicationId`, `name`, `code`, `description?`, `price` (number),
`currency` (ISO-4217, default from settings), `billingCycle: "monthly" | "quarterly" | "semiannual" | "annual"`,
`graceDays` (0–60, days after due date before auto-suspension), `trialDays?`,
`features: string[]`, `limits?: Record<string, number>`, `status: "active" | "archived"`.

| Method | Path | Notes |
|---|---|---|
| GET | `/plans?applicationId=&status=` | |
| POST | `/plans` | |
| PUT | `/plans/:id` | changing `graceDays`/`price` affects future invoices/subscriptions only |
| DELETE | `/plans/:id` | → archive; 409 if active subscriptions reference it |

---

## 5. Subscriptions (JWT)

Subscription fields: `clientId`, `planId`, `applicationId` (denormalized),
`startDate` (ISO date), `billingDay` (day of month, derived from `startDate` — clamped to 28 in Feb),
`nextInvoiceDate` (ISO date), `status: "active" | "grace" | "suspended" | "cancelled"`,
`suspendReason?`, `suspendedAt?`, `cancelledAt?`.

| Method | Path | Notes |
|---|---|---|
| GET | `/subscriptions?status=&clientId=&applicationId=&page` | populated with client + plan names |
| POST | `/subscriptions` | `{ clientId, planId, startDate }` → computes `billingDay` + `nextInvoiceDate` |
| PUT | `/subscriptions/:id` | change plan / start date (recomputes billing fields) |
| POST | `/subscriptions/:id/suspend` | manual; `{ reason }` |
| POST | `/subscriptions/:id/resume` | back to `active`, resets `nextInvoiceDate` if in the past |
| POST | `/subscriptions/:id/cancel` | terminal; no more invoices |

**State machine:** `active → grace → suspended → active` (resume) / `active|grace → cancelled`.

---

## 6. Invoices (JWT)

Invoice fields: `number` (e.g. `FAC-2026-0001`, sequential per year), `clientId`,
`applicationId`, `subscriptionId`, `planName`, `issueDate`, `dueDate`
(= issueDate + plan.graceDays), `periodStart`, `periodEnd`, `items: [{ description, quantity, unitPrice, amount }]`,
`subtotal`, `taxRate`, `tax`, `total`, `currency`,
`status: "pending" | "paid" | "overdue" | "cancelled"`, `paidAt?`, `paymentMethod?`.

| Method | Path | Notes |
|---|---|---|
| GET | `/invoices?status=&clientId=&applicationId=&from=&to=&page` | |
| GET | `/invoices/:id` | populated with client |
| GET | `/invoices/:id/pdf` | `application/pdf`, generated with pdfkit |
| POST | `/invoices/:id/mark-paid` | `{ paymentDate?, method? }` → auto-resumes suspended subscription |
| POST | `/invoices/:id/cancel` | |

---

## 7. Stats (JWT)

`GET /stats/dashboard` →

```jsonc
{
  "revenue": { "thisMonth": 0, "lastMonth": 0, "thisYear": 0, "mrr": 0, "growthPct": 0 },
  "clients": { "total": 0, "active": 0, "newThisMonth": 0 },
  "subscriptions": { "active": 0, "grace": 0, "suspended": 0, "cancelled": 0 },
  "invoices": { "pending": 0, "paid": 0, "overdue": 0, "overdueAmount": 0 },
  "revenueByMonth": [{ "month": "2025-12", "revenue": 1234.5 }],
  "applications": [{ "id": "", "name": "", "health": "online", "lastHeartbeat": null,
                     "activeSubscriptions": 0, "mrr": 0, "uptimePct": 0 }],
  "recentInvoices": []
}
```

`GET /stats/revenue?range=12m|6m|ytd` → `{ points: [{ month, revenue }] }`

---

## 8. Settings (JWT)

`GET /settings`, `PUT /settings` →

```jsonc
{
  "companyName": "", "companyRuc": "", "companyAddress": "",
  "currency": "USD", "invoicePrefix": "FAC", "invoiceTaxRate": 0,
  "invoiceDueDays": 5
}
```

---

## 9. Integrations — authenticated with `X-API-Key`

Used by connected applications through the **SAS Agent** (`sas-connect`) or directly.

| Method | Path | Body / Query | Response |
|---|---|---|---|
| GET | `/integrations/me` | – | `{ id, name, status, webhookUrl, planCount, health }` |
| GET | `/integrations/plans` | – | `[{ id, name, code, price, currency, billingCycle, graceDays, status }]` |
| GET | `/integrations/clients` | `?search=` | clients of this app: `[{ id, businessName, rucOrCedula, email, plan, subscriptionStatus, nextInvoiceDate, access }]` |
| GET | `/integrations/clients/:identifier` | id, ruc or email | client + subscription + last invoices |
| GET | `/integrations/businesses` | `?search=&status=` | **businesses (negocios) of this app**: `[{ businessId, clientId, subscriptionId, businessName, rucOrCedula, plan, price, currency, billingCycle, graceDays, subscriptionStatus, nextInvoiceDate, access, accessReason }]` |
| GET | `/integrations/businesses/:identifier` | business code / ruc / email / id | full profile: business identity + subscriptions + last invoices |
| POST | `/integrations/access` | `{ identifier }` | `{ allowed, status, plan, reason, graceDays, daysUntilSuspension, nextInvoiceDate }` |
| POST | `/integrations/businesses/:identifier/suspend` | `{ reason? }` | cut by **your business code** → `{ ok, business, subscription }` |
| POST | `/integrations/businesses/:identifier/resume` | – | `{ ok, business, subscription }` |
| POST | `/integrations/subscriptions/:id/suspend` | `{ reason? }` | app-requested cut → `{ ok, subscription }` |
| POST | `/integrations/subscriptions/:id/resume` | – | `{ ok, subscription }` |
| POST | `/integrations/heartbeat` | `{ agentVersion, appVersion?, metrics? }` | `{ ok, serverTime }` |
| POST | `/integrations/events` | `{ type, clientId?, message?, metadata? }` | `{ ok }` — stored in activity log |

`identifier` accepts **client id**, **RUC/CÉDULA**, **email** or **`externalId`**
(the connected application's own business code, e.g. `NEG-1042`).

`access.allowed` is `true` only when a subscription for this app is `active` or `grace`
and not past `dueDate + graceDays`.

---

## 10. Webhooks — platform → application

The platform POSTs to the application's `webhookUrl` with:

```
Content-Type: application/json
X-SAS-Event: subscription.suspended | subscription.resumed | subscription.cancelled
             | invoice.created | invoice.paid | invoice.overdue
X-SAS-Timestamp: <unix seconds>
X-SAS-Signature: sha256=<hex HMAC of `${timestamp}.${rawBody}` with webhookSecret>
```

The receiver MUST verify the signature and reject payloads older than 300 s.
Retries: 3 attempts (1 min, 5 min, 30 min) with exponential-ish backoff.

---

## 11. Dashboard UI routes (client-side)

`/login`, `/`, `/clients`, `/clients/:id`, `/applications`, `/applications/:id`,
`/plans`, `/subscriptions`, `/invoices`, `/invoices/:id`, `/settings`
