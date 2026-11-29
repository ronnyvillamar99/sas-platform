import { Router } from "express";
import crypto from "crypto";
import { z } from "zod";
import { Application, deriveHealth } from "../models/Application";
import { Plan } from "../models/Plan";
import { Subscription } from "../models/Subscription";
import { Invoice } from "../models/Invoice";
import { logActivity } from "../models/Activity";
import { requireAuth } from "../middleware/auth";
import { asyncHandler, validate } from "../middleware/validate";
import { AppError } from "../utils/errors";
import { generateApiKey } from "../utils/apiKey";
import { dispatchWebhooks } from "../services/webhook";

export const applicationsRouter = Router();
applicationsRouter.use(requireAuth);

const appSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  webhookUrl: z
    .string()
    .trim()
    .url("webhookUrl must be a valid URL")
    .max(500)
    .optional()
    .or(z.literal("")),
  status: z.enum(["active", "disabled"]).optional(),
});

/** Computes plan/subscription/revenue stats for a list of applications. */
async function withStats(apps: Array<Record<string, unknown>>) {
  const ids = apps.map((a) => a._id);
  const [planCounts, subAgg, invoiceAgg] = await Promise.all([
    Plan.aggregate<{ _id: unknown; count: number }>([
      { $match: { applicationId: { $in: ids }, status: "active" } },
      { $group: { _id: "$applicationId", count: { $sum: 1 } } },
    ]),
    Subscription.aggregate<{ _id: unknown; status: string; count: number; priceSum: number }>([
      { $match: { applicationId: { $in: ids }, status: { $in: ["active", "grace"] } } },
      {
        $lookup: {
          from: "plans",
          localField: "planId",
          foreignField: "_id",
          as: "plan",
        },
      },
      { $unwind: "$plan" },
      {
        $group: {
          _id: { app: "$applicationId", status: "$status" },
          count: { $sum: 1 },
          priceSum: { $sum: "$plan.price" },
        },
      },
    ]),
    Invoice.aggregate<{ _id: unknown; total: number }>([
      { $match: { applicationId: { $in: ids }, status: "paid" } },
      {
        $group: {
          _id: "$applicationId",
          total: { $sum: "$total" },
        },
      },
    ]),
  ]);

  const planMap = new Map(planCounts.map((p) => [String(p._id), p.count]));
  const revenueMap = new Map(invoiceAgg.map((i) => [String(i._id), i.total]));
  const subMap = new Map<string, { active: number; grace: number; mrr: number }>();
  for (const row of subAgg) {
    const key = String((row._id as { app: unknown }).app);
    const entry = subMap.get(key) ?? { active: 0, grace: 0, mrr: 0 };
    const status = (row._id as { status: string }).status;
    if (status === "active") entry.active += row.count;
    else entry.grace += row.count;
    // priceSum counts each cycle price once per subscription; normalize to monthly
    entry.mrr += row.priceSum;
    subMap.set(key, entry);
  }

  return apps.map((a) => {
    const key = String(a._id);
    const stats = subMap.get(key) ?? { active: 0, grace: 0, mrr: 0 };
    return {
      ...a,
      planCount: planMap.get(key) ?? 0,
      activeSubscriptions: stats.active + stats.grace,
      mrr: Math.round(stats.mrr * 100) / 100,
      totalRevenue: Math.round((revenueMap.get(key) ?? 0) * 100) / 100,
      health: deriveHealth(a.lastHeartbeatAt as Date | null | undefined),
    };
  });
}

/** GET /api/v1/applications */
applicationsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const apps = await Application.find().sort({ name: 1 }).lean();
    res.json({ items: await withStats(apps as unknown as Array<Record<string, unknown>>) });
  })
);

/** GET /api/v1/applications/:id */
applicationsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const app = await Application.findById(req.params.id).lean();
    if (!app) throw AppError.notFound("Application not found");

    const [plans, subs, recentEvents] = await Promise.all([
      Plan.find({ applicationId: app._id }).sort({ price: 1 }).lean(),
      Subscription.aggregate([
        { $match: { applicationId: app._id } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      logActivityFeed(String(app._id)),
    ]);

    // Negocios (businesses) of THIS application with their codes + plan info —
    // the panel view of what the integrations API exposes as /businesses.
    const businesses = await Subscription.find({ applicationId: app._id })
      .populate("clientId", "businessName rucOrCedula externalId email status")
      .populate("planId", "name code price currency billingCycle graceDays")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const [detailed] = await withStats([app as unknown as Record<string, unknown>]);
    res.json({
      application: { ...detailed, apiKeyPrefix: app.apiKeyPrefix },
      plans,
      subscriptionBreakdown: subs,
      recentEvents,
      businesses,
    });
  })
);

async function logActivityFeed(appId: string) {
  const { Activity } = await import("../models/Activity");
  return Activity.find({ applicationId: appId }).sort({ createdAt: -1 }).limit(20).lean();
}

/** POST /api/v1/applications — returns the plaintext API key exactly once. */
applicationsRouter.post(
  "/",
  validate(appSchema),
  asyncHandler(async (req, res) => {
    const dup = await Application.findOne({ name: req.body.name });
    if (dup) throw AppError.conflict("An application with this name already exists");

    const key = generateApiKey();
    const app = await Application.create({
      name: req.body.name,
      description: req.body.description || undefined,
      webhookUrl: req.body.webhookUrl || undefined,
      webhookSecret: crypto.randomBytes(24).toString("base64url"),
      apiKeyHash: key.hash,
      apiKeyPrefix: key.prefix,
    });

    await logActivity({
      type: "application.created",
      applicationId: app._id,
      userId: req.user!.id,
      message: `Application ${app.name} registered`,
    });

    res.status(201).json({
      application: { ...app.toObject(), apiKeyHash: undefined },
      apiKey: key.plaintext,
      warning: "Store this API key now — it will not be shown again.",
    });
  })
);

/** PUT /api/v1/applications/:id */
applicationsRouter.put(
  "/:id",
  validate(appSchema.partial()),
  asyncHandler(async (req, res) => {
    const app = await Application.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!app) throw AppError.notFound("Application not found");
    const [detailed] = await withStats([app.toObject() as unknown as Record<string, unknown>]);
    res.json({ application: detailed });
  })
);

/** POST /api/v1/applications/:id/rotate-key */
applicationsRouter.post(
  "/:id/rotate-key",
  asyncHandler(async (req, res) => {
    const key = generateApiKey();
    const app = await Application.findByIdAndUpdate(
      req.params.id,
      { apiKeyHash: key.hash, apiKeyPrefix: key.prefix },
      { new: true }
    );
    if (!app) throw AppError.notFound("Application not found");

    await logActivity({
      type: "application.key_rotated",
      applicationId: app._id,
      userId: req.user!.id,
      message: `API key rotated for ${app.name}`,
    });
    res.json({ apiKey: key.plaintext, warning: "Previous key is now invalid." });
  })
);

/** DELETE /api/v1/applications/:id — blocked while subscriptions exist. */
applicationsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const active = await Subscription.countDocuments({
      applicationId: req.params.id,
      status: { $in: ["active", "grace", "suspended"] },
    });
    if (active > 0) {
      throw AppError.conflict("Application has subscriptions — cancel them first", {
        subscriptions: active,
      });
    }
    const app = await Application.findByIdAndDelete(req.params.id);
    if (!app) throw AppError.notFound("Application not found");
    await Plan.deleteMany({ applicationId: req.params.id });
    res.json({ ok: true });
  })
);

/** POST /api/v1/applications/:id/request-sync — asks the app (via webhook) to push its business list. */
applicationsRouter.post(
  "/:id/request-sync",
  asyncHandler(async (req, res) => {
    const app = await Application.findById(req.params.id);
    if (!app) throw AppError.notFound("Application not found");
    if (!app.webhookUrl) {
      throw AppError.conflict(
        "Application has no webhookUrl configured — set it first so the sync request can be delivered"
      );
    }
    const results = await dispatchWebhooks(app._id as never, "businesses.sync_requested", {
      syncUrl: "/api/v1/integrations/businesses/sync",
      requestedAt: new Date().toISOString(),
      requestedBy: req.user?.email ?? "dashboard",
    });
    const delivered = results.some((r) => r.delivered);
    res.json({
      ok: delivered,
      delivered,
      attempts: results,
      hint: delivered
        ? "Your app should answer by POSTing its business list to /integrations/businesses/sync"
        : "Webhook delivery failed — check your app's endpoint and webhook secret",
    });
  })
);

/** GET /api/v1/applications/:id/revenue — monthly paid revenue for the chart. */
applicationsRouter.get(
  "/:id/revenue",
  asyncHandler(async (req, res) => {
    const points = await Invoice.aggregate([
      { $match: { applicationId: req.params.id, status: "paid" } },
      {
        $group: {
          _id: {
            y: { $year: "$paidAt" },
            m: { $month: "$paidAt" },
          },
          revenue: { $sum: "$total" },
        },
      },
      { $sort: { "_id.y": 1, "_id.m": 1 } },
      { $limit: 24 },
    ]);
    res.json({
      points: points.map((p) => ({
        month: `${p._id.y}-${String(p._id.m).padStart(2, "0")}`,
        revenue: Math.round(p.revenue * 100) / 100,
      })),
    });
  })
);
