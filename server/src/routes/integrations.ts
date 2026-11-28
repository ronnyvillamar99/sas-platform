import { Router } from "express";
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

/** Resolves a client by id, RUC/CÉDULA or email — all three are accepted. */
async function resolveClient(identifier: string) {
  const rx = new RegExp(`^${identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  return Client.findOne({
    $or: [{ _id: /^[0-9a-fA-F]{24}$/.test(identifier) ? identifier : undefined }, { rucOrCedula: rx }, { email: rx }],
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
          rx.test(String(r.email ?? ""))
      );
    }
    res.json({ items: rows, total: rows.length });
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
  if (body.subscriptionId) {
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

/** POST /api/v1/integrations/subscriptions/:id/suspend — the "cut" call. */
integrationsRouter.post(
  "/subscriptions/:id/suspend",
  validate(suspendSchema),
  asyncHandler(async (req, res) => {
    const sub = await findSubscription(req.applicationId!, {
      ...req.body,
      subscriptionId: req.params.id,
    });
    if (sub.status === "suspended") throw AppError.conflict("Already suspended");

    sub.status = "suspended";
    sub.suspendedAt = new Date();
    sub.suspendReason = req.body.reason ?? "Requested by application";
    await sub.save();

    await logActivity({
      type: "subscription.suspended",
      applicationId: req.applicationId,
      clientId: sub.clientId,
      message: `Cut requested by application: ${req.body.reason ?? "no reason given"}`,
      metadata: { subscriptionId: String(sub._id) },
    });
    await dispatchWebhooks(sub.applicationId, "subscription.suspended", {
      subscriptionId: String(sub._id),
      clientId: String(sub.clientId),
      reason: req.body.reason ?? "requested_by_app",
    });

    res.json({ ok: true, subscription: { id: String(sub._id), status: sub.status } });
  })
);

/** POST /api/v1/integrations/subscriptions/:id/resume */
integrationsRouter.post(
  "/subscriptions/:id/resume",
  asyncHandler(async (req, res) => {
    const sub = await findSubscription(req.applicationId!, { subscriptionId: req.params.id });
    if (sub.status === "active") throw AppError.conflict("Already active");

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
      applicationId: req.applicationId,
      clientId: sub.clientId,
      message: "Resumed by application",
      metadata: { subscriptionId: String(sub._id) },
    });
    await dispatchWebhooks(sub.applicationId, "subscription.resumed", {
      subscriptionId: String(sub._id),
      clientId: String(sub.clientId),
    });

    res.json({ ok: true, subscription: { id: String(sub._id), status: sub.status } });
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
