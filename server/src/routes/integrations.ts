import { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { Application, deriveHealth } from "../models/Application";
import { Client } from "../models/Client";
import { Invoice } from "../models/Invoice";
import { Plan } from "../models/Plan";
import { Subscription, type SubscriptionDoc } from "../models/Subscription";
import { logActivity } from "../models/Activity";
import { asyncHandler, validate } from "../middleware/validate";
import { AppError } from "../utils/errors";
import { integrationLimiter, requireApiKey } from "../middleware/security";
import { dispatchWebhooks } from "../services/webhook";

/**
 * Endpoints consumed by connected applications (through the SAS Agent or by
 * calling the platform directly). Authenticated with `X-API-Key`.
 */
export const integrationsRouter = Router();
integrationsRouter.use(integrationLimiter, requireApiKey);

/**
 * Resolves a client by ANY of the accepted identifiers:
 * Mongo id, RUC/CÉDULA, email or `externalId` (your app's business code,
 * e.g. the ISP "negocio" ID `NEG-1042`).
 */
async function resolveClient(identifier: string) {
  const rx = new RegExp(`^${identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  return Client.findOne({
    $or: [
      { _id: /^[0-9a-fA-F]{24}$/.test(identifier) ? identifier : undefined },
      { rucOrCedula: rx },
      { email: rx },
      { externalId: rx },
    ],
  }).lean<Record<string, unknown> & { _id: unknown; status: string }>();
}

/** Access decision for a single subscription (mirrors the suspension rules). */
function accessFor(sub: SubscriptionDoc, now = new Date()) {
  if (sub.status === "cancelled") {
    return { allowed: false, status: sub.status, reason: "subscription_cancelled" };
  }
  if (sub.status === "suspended") {
    return { allowed: false, status: sub.status, reason: sub.suspendReason ?? "suspended" };
  }
  return {
    allowed: true,
    status: sub.status,
    reason: sub.status === "grace" ? "grace_period" : "ok",
  };
}

/** GET /api/v1/integrations/me */
integrationsRouter.get(
  "/me",
  asyncHandler(async (req, res) => {
    const app = await Application.findById(req.applicationId).lean();
    if (!app) throw AppError.notFound("Application not found");
    res.json({
      id: String(app._id),
      name: app.name,
      status: app.status,
      webhookUrl: app.webhookUrl ?? null,
      health: deriveHealth(app.lastHeartbeatAt),
      lastHeartbeatAt: app.lastHeartbeatAt ?? null,
      serverTime: new Date().toISOString(),
    });
  })
);

/** GET /api/v1/integrations/plans */
integrationsRouter.get(
  "/plans",
  asyncHandler(async (req, res) => {
    const plans = await Plan.find({ applicationId: req.applicationId, status: "active" })
      .select("name code description price currency billingCycle graceDays trialDays features limits")
      .sort({ price: 1 })
      .lean();
    res.json({ items: plans });
  })
);

/** GET /api/v1/integrations/clients?search= */
integrationsRouter.get(
  "/clients",
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const subs = await Subscription.find({ applicationId: req.applicationId })
      .populate("clientId")
      .populate("planId", "name code price currency billingCycle graceDays")
      .lean();

    let rows = subs.map((s) => {
      const client = s.clientId as unknown as Record<string, unknown>;
      const plan = s.planId as unknown as Record<string, unknown>;
      const access = accessFor(s as unknown as SubscriptionDoc);
      return {
        id: String(client._id),
        externalId: client.externalId ?? null,
        businessName: client.businessName,
        rucOrCedula: client.rucOrCedula,
        email: client.email,
        subscriptionId: String(s._id),
        plan: plan?.name ?? null,
        planCode: plan?.code ?? null,
        price: plan?.price ?? null,
        currency: plan?.currency ?? null,
        billingCycle: plan?.billingCycle ?? null,
        subscriptionStatus: s.status,
        nextInvoiceDate: s.nextInvoiceDate,
        access: access.allowed,
      };
    });

    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      rows = rows.filter(
        (r) =>
          rx.test(String(r.businessName)) ||
          rx.test(String(r.rucOrCedula)) ||
          rx.test(String(r.email ?? "")) ||
          rx.test(String(r.externalId ?? ""))
      );
    }
    res.json({ items: rows, total: rows.length });
  })
);

/**
 * POST /api/v1/integrations/businesses/sync — bulk registration of YOUR
 * business list (upsert keyed by `externalId`, your UUID/ULID/code).
 *
 * Body:
 * ```jsonc
 * {
 *   "prune": false,          // optional: mark synced-but-absent businesses inactive
 *   "businesses": [{
 *     "externalId": "550e8400-e29b-41d4-a716-446655440000", // required (≤128)
 *     "businessName": "Comercial Andes S.A.",               // required
 *     "rucOrCedula": "1792145876001",                        // required, unique
 *     "email": "...", "phone": "...", "address": "...", "postalCode": "...",
 *     "city": "...", "country": "...", "tradeName": "...", "notes": "...",
 *     "status": "active"                                    // active | inactive
 *   }]
 * }
 * ```
 *
 * Partial success semantics: HTTP 200 with per-row `errors[]`; valid rows are
 * always applied. Max 1000 rows per call (chunk larger lists).
 */
const syncRowSchema = z.object({
  externalId: z
    .string()
    .trim()
    .min(2, "externalId is required")
    .max(128, "externalId must be at most 128 characters (UUIDs fit)")
    .regex(/^[A-Za-z0-9._:@-]+$/, "UUID/ULID/prefixed ids only: letters, digits, . _ : @ -"),
  businessName: z.string().trim().min(2).max(200),
  rucOrCedula: z
    .string()
    .trim()
    .min(8)
    .max(13)
    .regex(/^[0-9A-Za-z-]+$/, "Only digits, letters and dashes allowed"),
  tradeName: z.string().trim().max(200).optional(),
  email: z.string().trim().email().max(200).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  address: z.string().trim().max(300).optional().or(z.literal("")),
  postalCode: z.string().trim().max(20).optional().or(z.literal("")),
  city: z.string().trim().max(100).optional().or(z.literal("")),
  country: z.string().trim().max(100).optional().or(z.literal("")),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
  status: z.enum(["active", "inactive"]).optional(),
});

const syncSchema = z.object({
  businesses: z.array(z.unknown()).min(1).max(1000, "Send at most 1000 businesses per call"),
  prune: z.boolean().optional().default(false),
});

const SYNCABLE_FIELDS = [
  "businessName",
  "tradeName",
  "rucOrCedula",
  "email",
  "phone",
  "address",
  "postalCode",
  "city",
  "country",
  "notes",
  "status",
] as const;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

integrationsRouter.post(
  "/businesses/sync",
  validate(syncSchema),
  asyncHandler(async (req, res) => {
    const applicationId = req.applicationId!;
    const { businesses: rawRows, prune } = req.body as {
      businesses: unknown[];
      prune: boolean;
    };

    interface SyncError {
      index: number;
      externalId?: string;
      message: string;
    }
    const errors: SyncError[] = [];
    const valid: Array<{ row: z.infer<typeof syncRowSchema>; index: number }> = [];
    const seenExt = new Set<string>();
    const seenRuc = new Set<string>();

    // 1) Validate row-by-row so one bad row never blocks the batch.
    rawRows.forEach((row, index) => {
      const parsed = syncRowSchema.safeParse(row);
      if (!parsed.success) {
        const ext =
          typeof (row as { externalId?: unknown })?.externalId === "string"
            ? String((row as { externalId: string }).externalId)
            : undefined;
        errors.push({
          index,
          externalId: ext,
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        });
        return;
      }
      const extKey = parsed.data.externalId.toLowerCase();
      const rucKey = parsed.data.rucOrCedula.toUpperCase();
      if (seenExt.has(extKey)) {
        errors.push({ index, externalId: parsed.data.externalId, message: "duplicate externalId in payload" });
        return;
      }
      if (seenRuc.has(rucKey)) {
        errors.push({ index, externalId: parsed.data.externalId, message: "duplicate rucOrCedula in payload" });
        return;
      }
      seenExt.add(extKey);
      seenRuc.add(rucKey);
      valid.push({ row: parsed.data, index });
    });

    // 2) Load candidates: match by externalId (case-insensitive) OR by RUC.
    const extRegexes = valid.map((v) => new RegExp(`^${escapeRegExp(v.row.externalId)}$`, "i"));
    const rucs = [...seenRuc];
    const existing =
      valid.length === 0
        ? []
        : await Client.find({
            $or: [{ externalId: { $in: extRegexes } }, { rucOrCedula: { $in: rucs } }],
          }).lean();

    const byExt = new Map<string, Record<string, unknown>>();
    const byRuc = new Map<string, Record<string, unknown>>();
    for (const doc of existing) {
      if (doc.externalId) byExt.set(String(doc.externalId).toLowerCase(), doc);
      byRuc.set(String(doc.rucOrCedula).toUpperCase(), doc);
    }

    // 3) Classify each row → update / adopt / create / error.
    const updates: Array<{ filter: Record<string, unknown>; set: Record<string, unknown> }> = [];
    const creates: Record<string, unknown>[] = [];
    const payloadExternalIds = valid.map((v) => v.row.externalId.toLowerCase());
    let created = 0;
    let updated = 0;

    for (const { row, index } of valid) {
      const extKey = row.externalId.toLowerCase();
      const rucKey = row.rucOrCedula.toUpperCase();
      const fields: Record<string, unknown> = {};
      for (const f of SYNCABLE_FIELDS) {
        if (row[f] !== undefined && row[f] !== "") fields[f] = row[f];
      }

      const hitExt = byExt.get(extKey);
      const hitRuc = byRuc.get(rucKey);

      if (hitExt) {
        updates.push({ filter: { _id: hitExt._id }, set: fields });
        updated += 1;
      } else if (hitRuc && !hitRuc.externalId) {
        // RUC exists on a client created from the panel without a code yet → adopt it.
        updates.push({
          filter: { _id: hitRuc._id },
          set: { ...fields, externalId: row.externalId },
        });
        updated += 1;
      } else if (hitRuc) {
        errors.push({
          index,
          externalId: row.externalId,
          message: `RUC ${row.rucOrCedula} is already linked to business code "${String(hitRuc.externalId)}"`,
        });
      } else {
        creates.push({
          ...fields,
          externalId: row.externalId,
          rucOrCedula: row.rucOrCedula,
          status: fields.status ?? "active",
          syncedApps: [applicationId],
        });
        created += 1;
      }
    }

    // 4) Apply in two bulk operations.
    if (updates.length > 0) {
      const appOid = new Types.ObjectId(applicationId);
      await Client.bulkWrite(
        updates.map((u) => ({
          updateOne: {
            filter: u.filter,
            update: { $set: u.set, $addToSet: { syncedApps: appOid } },
          },
        })),
        { ordered: false }
      );
    }
    if (creates.length > 0) {
      try {
        await Client.insertMany(creates, { ordered: false });
      } catch (err) {
        const writeErrors = (err as { writeErrors?: Array<{ index: number; errmsg: string }> })
          .writeErrors;
        if (writeErrors?.length) {
          for (const we of writeErrors) {
            const row = creates[we.index];
            errors.push({
              index: we.index,
              externalId: row ? String(row.externalId) : undefined,
              message: we.errmsg.includes("duplicate")
                ? "rucOrCedula already exists for another client"
                : we.errmsg,
            });
          }
        } else {
          throw err;
        }
      }
    }

    // 5) Optional prune: businesses synced by THIS app that vanished from the
    //    payload and have no active subscription become `inactive` (never deleted).
    let pruned = 0;
    if (prune) {
      const candidates = await Client.find({
        syncedApps: applicationId,
        status: "active",
      })
        .select("externalId rucOrCedula")
        .lean();
      const incoming = new Set(payloadExternalIds);
      const missing = candidates.filter(
        (c) => c.externalId && !incoming.has(String(c.externalId).toLowerCase())
      );
      if (missing.length > 0) {
        const missingIds = missing.map((m) => m._id);
        const protectedCount = await Subscription.countDocuments({
          clientId: { $in: missingIds },
          applicationId,
          status: { $in: ["active", "grace"] },
        });
        if (protectedCount === 0) {
          const upd = await Client.updateMany(
            { _id: { $in: missingIds } },
            { $set: { status: "inactive" } }
          );
          pruned = upd.modifiedCount;
        }
      }
    }

    res.json({
      ok: true,
      received: rawRows.length,
      valid: valid.length,
      created,
      updated,
      pruned,
      errors: errors.slice(0, 100),
      totalErrors: errors.length,
    });
  })
);

/**
 * GET /api/v1/integrations/businesses?search=&status=
 *
 * The "give me MY businesses (negocios) with their IDs" call for connected
 * applications: one row per business subscribed to THIS application, with the
 * code your app uses (`externalId`), the subscription id (for suspend/resume),
 * plan info and the current access decision.
 */
integrationsRouter.get(
  "/businesses",
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status
        ? req.query.status
        : undefined;

    const subFilter: Record<string, unknown> = { applicationId: req.applicationId };
    if (status) subFilter.status = status;

    const subs = await Subscription.find(subFilter)
      .populate("clientId")
      .populate("planId", "name code price currency billingCycle graceDays")
      .sort({ createdAt: -1 })
      .lean();

    const rows: Array<Record<string, unknown>> = subs.map((s) => {
      const client = s.clientId as unknown as Record<string, unknown>;
      const plan = s.planId as unknown as Record<string, unknown>;
      const access = accessFor(s as unknown as SubscriptionDoc);
      return {
        businessId: client.externalId ?? null, // ← your app's code (the one you suspend by)
        clientId: String(client._id), // ← SAS internal id
        subscriptionId: String(s._id), // ← direct target for suspend/resume
        businessName: client.businessName,
        rucOrCedula: client.rucOrCedula,
        email: client.email ?? null,
        address: client.address ?? null,
        postalCode: client.postalCode ?? null,
        city: client.city ?? null,
        clientStatus: client.status,
        plan: plan?.name ?? null,
        planCode: plan?.code ?? null,
        price: plan?.price ?? null,
        currency: plan?.currency ?? null,
        billingCycle: plan?.billingCycle ?? null,
        graceDays: plan?.graceDays ?? null,
        subscriptionStatus: s.status,
        nextInvoiceDate: s.nextInvoiceDate,
        startDate: s.startDate,
        billingDay: s.billingDay,
        access: access.allowed,
        accessReason: access.reason,
        subscribed: true,
      };
    });

    // Businesses registered by THIS application via /businesses/sync that have
    // no subscription yet: visible with their id, but not billable/suspendable.
    if (!status) {
      const subscribedIds = new Set(rows.map((r) => String(r.clientId)));
      const syncedOnly = await Client.find({
        syncedApps: req.applicationId,
        status: { $ne: "archived" },
      })
        .select("externalId businessName rucOrCedula email address postalCode city status")
        .sort({ businessName: 1 })
        .lean();

      for (const c of syncedOnly) {
        if (subscribedIds.has(String(c._id))) continue;
        rows.push({
          businessId: (c as { externalId?: string }).externalId ?? null,
          clientId: String(c._id),
          subscriptionId: null,
          businessName: c.businessName,
          rucOrCedula: c.rucOrCedula,
          email: c.email ?? null,
          address: c.address ?? null,
          postalCode: c.postalCode ?? null,
          city: c.city ?? null,
          clientStatus: c.status,
          plan: null,
          planCode: null,
          price: null,
          currency: null,
          billingCycle: null,
          graceDays: null,
          subscriptionStatus: "none",
          nextInvoiceDate: null,
          startDate: null,
          billingDay: null,
          access: false,
          accessReason: "no_subscription",
          subscribed: false,
        });
      }
    }

    let filtered = rows;

    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filtered = filtered.filter(
        (r) =>
          rx.test(String(r.businessId ?? "")) ||
          rx.test(String(r.businessName)) ||
          rx.test(String(r.rucOrCedula)) ||
          rx.test(String(r.email ?? ""))
      );
    }
    res.json({ items: filtered, total: filtered.length });
  })
);

/**
 * GET /api/v1/integrations/businesses/:identifier — full profile of ONE
 * business (by business code, RUC, email or SAS id): identity + plan +
 * subscription status + recent invoices. This is the "info of the business
 * associated to this account" call.
 */
integrationsRouter.get(
  "/businesses/:identifier",
  asyncHandler(async (req, res) => {
    const client = await resolveClient(req.params.identifier);
    if (!client) {
      res.status(404).json({
        error: { code: "business_not_found", message: `No business matches "${req.params.identifier}"` },
      });
      return;
    }

    const [subscriptions, invoices] = await Promise.all([
      Subscription.find({ clientId: client._id, applicationId: req.applicationId })
        .populate("planId", "name code price currency billingCycle graceDays trialDays features")
        .sort({ createdAt: -1 })
        .lean(),
      Invoice.find({ clientId: client._id, applicationId: req.applicationId })
        .sort({ issueDate: -1 })
        .limit(10)
        .select("number issueDate dueDate total currency status planName")
        .lean(),
    ]);

    res.json({
      business: {
        businessId: client.externalId ?? null,
        clientId: String(client._id),
        businessName: client.businessName,
        tradeName: client.tradeName ?? null,
        rucOrCedula: client.rucOrCedula,
        email: client.email ?? null,
        phone: client.phone ?? null,
        address: client.address,
        postalCode: client.postalCode,
        city: client.city ?? null,
        country: client.country ?? null,
        status: client.status,
      },
      subscriptions: subscriptions.map((s) => ({
        subscriptionId: String(s._id),
        plan: (s.planId as unknown as Record<string, unknown>)?.name,
        planCode: (s.planId as unknown as Record<string, unknown>)?.code,
        price: (s.planId as unknown as Record<string, unknown>)?.price,
        currency: (s.planId as unknown as Record<string, unknown>)?.currency,
        status: s.status,
        startDate: s.startDate,
        nextInvoiceDate: s.nextInvoiceDate,
        access: accessFor(s as unknown as SubscriptionDoc),
      })),
      invoices,
    });
  })
);

/** GET /api/v1/integrations/clients/:identifier — id, RUC/CÉDULA or email. */
integrationsRouter.get(
  "/clients/:identifier",
  asyncHandler(async (req, res) => {
    const client = await resolveClient(req.params.identifier);
    if (!client) throw AppError.notFound("Client not found");

    const subscriptions = await Subscription.find({
      clientId: client._id,
      applicationId: req.applicationId,
    })
      .populate("planId", "name code price currency billingCycle graceDays")
      .lean();

    const invoices = await Invoice.find({ clientId: client._id, applicationId: req.applicationId })
      .sort({ issueDate: -1 })
      .limit(10)
      .select("number issueDate dueDate total currency status periodStart periodEnd")
      .lean();

    res.json({
      client: {
        id: String(client._id),
        businessName: client.businessName,
        rucOrCedula: client.rucOrCedula,
        email: client.email,
        address: client.address,
        postalCode: client.postalCode,
        city: client.city,
        status: client.status,
      },
      subscriptions: subscriptions.map((s) => ({
        id: String(s._id),
        plan: (s.planId as unknown as Record<string, unknown>)?.name,
        status: s.status,
        nextInvoiceDate: s.nextInvoiceDate,
        access: accessFor(s as unknown as SubscriptionDoc),
      })),
      invoices,
    });
  })
);

const accessSchema = z.object({
  identifier: z.string().trim().min(3).max(200),
  /** Optional: evaluate access for a specific plan code only. */
  planCode: z.string().trim().max(40).optional(),
});

/** POST /api/v1/integrations/access — the "should this client have access?" call. */
integrationsRouter.post(
  "/access",
  validate(accessSchema),
  asyncHandler(async (req, res) => {
    const { identifier, planCode } = req.body as z.infer<typeof accessSchema>;
    const client = await resolveClient(identifier);
    if (!client) {
      res.json({
        allowed: false,
        status: "unknown_client",
        reason: "no_client_matched",
        graceDays: 0,
        daysUntilSuspension: 0,
        nextInvoiceDate: null,
      });
      return;
    }

    const filter: Record<string, unknown> = {
      clientId: client._id,
      applicationId: req.applicationId,
      status: { $in: ["active", "grace", "suspended"] },
    };
    if (planCode) filter.planCode = planCode;

    const subs = await Subscription.find(filter)
      .populate("planId", "name code graceDays billingCycle price currency")
      .sort({ createdAt: -1 })
      .lean();

    if (subs.length === 0) {
      res.json({
        allowed: false,
        status: "no_subscription",
        reason: "client_has_no_subscription_for_this_app",
        graceDays: 0,
        daysUntilSuspension: 0,
        nextInvoiceDate: null,
        clientId: String(client._id),
      });
      return;
    }

    const sub = subs[0] as unknown as SubscriptionDoc & {
      _id: unknown;
      planId?: { graceDays?: number; name?: string };
    };
    const access = accessFor(sub);

    // Days left before the automatic cut (only meaningful in grace).
    let daysUntilSuspension = 0;
    if (sub.status === "grace" && sub.openInvoiceId) {
      const invoice = await Invoice.findById(sub.openInvoiceId).select("dueDate number").lean();
      if (invoice) {
        const plan = await Plan.findById(invoice.planId).select("graceDays").lean();
        const graceEnd = new Date(invoice.dueDate).getTime() + (plan?.graceDays ?? 7) * 86400000;
        daysUntilSuspension = Math.max(0, Math.ceil((graceEnd - Date.now()) / 86400000));
      }
    }

    res.json({
      ...access,
      clientId: String(client._id),
      clientName: client.businessName,
      plan: sub.planId?.name ?? null,
      graceDays: sub.planId?.graceDays ?? 0,
      daysUntilSuspension,
      nextInvoiceDate: sub.nextInvoiceDate,
      subscriptionId: String(sub._id),
    });
  })
);

const suspendSchema = z.object({
  identifier: z.string().trim().min(3).max(200).optional(),
  subscriptionId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  reason: z.string().trim().max(500).optional(),
});

async function findSubscription(applicationId: string, body: z.infer<typeof suspendSchema>) {
  if (body.subscriptionId && /^[0-9a-fA-F]{24}$/.test(body.subscriptionId)) {
    const sub = await Subscription.findOne({
      _id: body.subscriptionId,
      applicationId,
    });
    if (sub) return sub;
  }
  if (body.identifier) {
    const client = await resolveClient(body.identifier);
    if (!client) throw AppError.notFound("Client not found");
    const sub = await Subscription.findOne({
      clientId: client._id,
      applicationId,
      status: { $ne: "cancelled" },
    }).sort({ createdAt: -1 });
    if (sub) return sub;
  }
  throw AppError.notFound("Subscription not found for this application");
}

/** Shared suspend flow (used by subscription-id and business-code routes). */
async function suspendSubscription(
  applicationId: string,
  target: { subscriptionId?: string; identifier?: string },
  reason: string | undefined,
  source: "dashboard" | "app"
) {
  const sub = await findSubscription(applicationId, target);
  if (sub.status === "suspended") throw AppError.conflict("Already suspended");

  sub.status = "suspended";
  sub.suspendedAt = new Date();
  sub.suspendReason = reason ?? "Requested by application";
  await sub.save();

  await logActivity({
    type: "subscription.suspended",
    applicationId,
    clientId: sub.clientId,
    message:
      source === "app"
        ? `Cut requested by application: ${reason ?? "no reason given"}`
        : `Subscription suspended${reason ? ` — ${reason}` : ""}`,
    metadata: { subscriptionId: String(sub._id) },
  });
  await dispatchWebhooks(sub.applicationId, "subscription.suspended", {
    subscriptionId: String(sub._id),
    clientId: String(sub.clientId),
    reason: reason ?? (source === "app" ? "requested_by_app" : "manual"),
  });

  return sub;
}

/** Shared resume flow. */
async function resumeSubscription(
  applicationId: string,
  target: { subscriptionId?: string; identifier?: string },
  source: "dashboard" | "app"
) {
  const sub = await findSubscription(applicationId, target);
  if (sub.status === "active") throw AppError.conflict("Already active");
  if (sub.status === "cancelled") throw AppError.conflict("Cancelled subscriptions cannot be resumed");

  sub.status = "active";
  sub.suspendedAt = undefined;
  sub.suspendReason = undefined;
  if (sub.nextInvoiceDate < new Date()) {
    const now = new Date();
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    next.setUTCDate(Math.min(sub.billingDay, 28));
    sub.nextInvoiceDate = next;
  }
  await sub.save();

  await logActivity({
    type: "subscription.resumed",
    applicationId,
    clientId: sub.clientId,
    message: source === "app" ? "Resumed by application" : "Subscription resumed",
    metadata: { subscriptionId: String(sub._id) },
  });
  await dispatchWebhooks(sub.applicationId, "subscription.resumed", {
    subscriptionId: String(sub._id),
    clientId: String(sub.clientId),
  });

  return sub;
}

/** POST /api/v1/integrations/subscriptions/:id/suspend — the "cut" call. */
integrationsRouter.post(
  "/subscriptions/:id/suspend",
  validate(suspendSchema),
  asyncHandler(async (req, res) => {
    const sub = await suspendSubscription(
      req.applicationId!,
      { subscriptionId: req.params.id },
      req.body.reason,
      "app"
    );
    res.json({ ok: true, subscription: { id: String(sub._id), status: sub.status } });
  })
);

/** POST /api/v1/integrations/subscriptions/:id/resume */
integrationsRouter.post(
  "/subscriptions/:id/resume",
  asyncHandler(async (req, res) => {
    const sub = await resumeSubscription(req.applicationId!, { subscriptionId: req.params.id }, "app");
    res.json({ ok: true, subscription: { id: String(sub._id), status: sub.status } });
  })
);

/**
 * POST /api/v1/integrations/businesses/:identifier/suspend — cut service by
 * YOUR business code (e.g. `NEG-1042`), RUC, email or SAS client id.
 * Body: `{ reason? }`
 */
integrationsRouter.post(
  "/businesses/:identifier/suspend",
  validate(z.object({ reason: z.string().trim().max(500).optional() })),
  asyncHandler(async (req, res) => {
    const sub = await suspendSubscription(
      req.applicationId!,
      { identifier: req.params.identifier },
      req.body.reason,
      "app"
    );
    const client = await Client.findById(sub.clientId).select("externalId businessName").lean();
    res.json({
      ok: true,
      business: {
        businessId: client?.externalId ?? null,
        name: client?.businessName ?? null,
        clientId: String(sub.clientId),
      },
      subscription: { id: String(sub._id), status: sub.status },
    });
  })
);

/** POST /api/v1/integrations/businesses/:identifier/resume */
integrationsRouter.post(
  "/businesses/:identifier/resume",
  asyncHandler(async (req, res) => {
    const sub = await resumeSubscription(
      req.applicationId!,
      { identifier: req.params.identifier },
      "app"
    );
    const client = await Client.findById(sub.clientId).select("externalId businessName").lean();
    res.json({
      ok: true,
      business: {
        businessId: client?.externalId ?? null,
        name: client?.businessName ?? null,
        clientId: String(sub.clientId),
      },
      subscription: { id: String(sub._id), status: sub.status },
    });
  })
);

const heartbeatSchema = z.object({
  agentVersion: z.string().trim().max(40).optional(),
  appVersion: z.string().trim().max(40).optional(),
  metrics: z.record(z.unknown()).optional(),
});

/** POST /api/v1/integrations/heartbeat — powers the monitoring dashboard. */
integrationsRouter.post(
  "/heartbeat",
  validate(heartbeatSchema),
  asyncHandler(async (req, res) => {
    const { agentVersion, appVersion, metrics } = req.body as z.infer<typeof heartbeatSchema>;
    await Application.updateOne(
      { _id: req.applicationId },
      {
        $set: {
          lastHeartbeatAt: new Date(),
          ...(agentVersion ? { agentVersion } : {}),
          ...(appVersion ? { appVersion } : {}),
          ...(metrics ? { lastMetrics: metrics } : {}),
        },
      }
    );
    res.json({ ok: true, serverTime: new Date().toISOString() });
  })
);

const eventSchema = z.object({
  type: z.string().trim().min(2).max(60),
  clientId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  message: z.string().trim().max(500).optional(),
  metadata: z.record(z.unknown()).optional(),
});

/** POST /api/v1/integrations/events — arbitrary app events for the activity feed. */
integrationsRouter.post(
  "/events",
  validate(eventSchema),
  asyncHandler(async (req, res) => {
    const { type, clientId, message, metadata } = req.body as z.infer<typeof eventSchema>;
    await logActivity({
      type: "app.event",
      applicationId: req.applicationId,
      clientId,
      message: message ?? type,
      metadata: { eventType: type, ...(metadata ?? {}) },
    });
    res.status(201).json({ ok: true });
  })
);
