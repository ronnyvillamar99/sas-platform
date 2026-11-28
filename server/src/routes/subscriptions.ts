import { Router } from "express";
import { z } from "zod";
import {
  Subscription,
  clampBillingDay,
  addMonthsClamped,
  SUBSCRIPTION_STATUSES,
} from "../models/Subscription";
import { Plan, CYCLE_MONTHS } from "../models/Plan";
import { Client } from "../models/Client";
import { Invoice } from "../models/Invoice";
import { logActivity } from "../models/Activity";
import { requireAuth } from "../middleware/auth";
import { asyncHandler, validate } from "../middleware/validate";
import { AppError } from "../utils/errors";
import { dispatchWebhooks } from "../services/webhook";

export const subscriptionsRouter = Router();
subscriptionsRouter.use(requireAuth);

const createSchema = z.object({
  clientId: z.string().regex(/^[0-9a-fA-F]{24}$/),
  planId: z.string().regex(/^[0-9a-fA-F]{24}$/),
  startDate: z.coerce.date(),
});

const updateSchema = z.object({
  planId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  startDate: z.coerce.date().optional(),
});

const listQuery = z.object({
  status: z.enum(SUBSCRIPTION_STATUSES).optional(),
  clientId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  applicationId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const populateRefs = [
  { path: "clientId", select: "businessName rucOrCedula email status" },
  { path: "planId", select: "name code price currency billingCycle graceDays" },
  { path: "applicationId", select: "name" },
];

/** GET /api/v1/subscriptions */
subscriptionsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = listQuery.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.status) filter.status = q.status;
    if (q.clientId) filter.clientId = q.clientId;
    if (q.applicationId) filter.applicationId = q.applicationId;

    const [items, total] = await Promise.all([
      Subscription.find(filter)
        .populate(populateRefs)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .lean(),
      Subscription.countDocuments(filter),
    ]);

    res.json({ items, total, page: q.page, pages: Math.ceil(total / q.limit) || 1 });
  })
);

/** POST /api/v1/subscriptions — derives billingDay + nextInvoiceDate. */
subscriptionsRouter.post(
  "/",
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const { clientId, planId, startDate } = req.body as z.infer<typeof createSchema>;

    const [client, plan] = await Promise.all([Client.findById(clientId), Plan.findById(planId)]);
    if (!client) throw AppError.notFound("Client not found");
    if (!plan || plan.status !== "active") throw AppError.notFound("Active plan not found");

    const duplicate = await Subscription.findOne({
      clientId,
      planId,
      status: { $in: ["active", "grace", "suspended"] },
    });
    if (duplicate) {
      throw AppError.conflict("Client already has an active subscription for this plan");
    }

    const billingDay = clampBillingDay(startDate);
    const nextInvoiceDate = addMonthsClamped(startDate, CYCLE_MONTHS[plan.billingCycle]);

    const subscription = await Subscription.create({
      clientId,
      planId,
      applicationId: plan.applicationId,
      startDate,
      billingDay,
      nextInvoiceDate,
      status: "active",
    });

    await logActivity({
      type: "subscription.created",
      clientId,
      applicationId: plan.applicationId,
      userId: req.user!.id,
      message: `${client.businessName} subscribed to ${plan.name}`,
      metadata: { subscriptionId: String(subscription._id), nextInvoiceDate },
    });

    res.status(201).json({ subscription });
  })
);

/** PUT /api/v1/subscriptions/:id — change plan and/or start date. */
subscriptionsRouter.put(
  "/:id",
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    const sub = await Subscription.findById(req.params.id);
    if (!sub) throw AppError.notFound("Subscription not found");
    if (sub.status === "cancelled") throw AppError.conflict("Cancelled subscriptions cannot be edited");

    const body = req.body as z.infer<typeof updateSchema>;
    if (body.planId && body.planId !== String(sub.planId)) {
      const plan = await Plan.findById(body.planId);
      if (!plan) throw AppError.notFound("Plan not found");
      sub.planId = plan._id as typeof sub.planId;
      sub.applicationId = plan.applicationId as typeof sub.applicationId;
      sub.nextInvoiceDate = addMonthsClamped(
        body.startDate ?? new Date(sub.startDate),
        CYCLE_MONTHS[plan.billingCycle]
      );
    }
    if (body.startDate) {
      sub.startDate = body.startDate;
      sub.billingDay = clampBillingDay(body.startDate);
    }
    await sub.save();
    const populated = await sub.populate(populateRefs);
    res.json({ subscription: populated });
  })
);

async function transition(
  id: string,
  action: "suspend" | "resume" | "cancel",
  reason: string | undefined,
  userId?: string
) {
  const sub = await Subscription.findById(id);
  if (!sub) throw AppError.notFound("Subscription not found");

  const now = new Date();

  if (action === "suspend") {
    if (sub.status === "cancelled") throw AppError.conflict("Subscription is cancelled");
    if (sub.status === "suspended") throw AppError.conflict("Already suspended");
    sub.status = "suspended";
    sub.suspendedAt = now;
    sub.suspendReason = reason ?? "Manual suspension";
    await sub.save();
    await logActivity({
      type: "subscription.suspended",
      clientId: sub.clientId,
      applicationId: sub.applicationId,
      userId,
      message: `Subscription manually suspended${reason ? ` — ${reason}` : ""}`,
    });
    await dispatchWebhooks(sub.applicationId, "subscription.suspended", {
      subscriptionId: String(sub._id),
      clientId: String(sub.clientId),
      reason: reason ?? "manual",
    });
  }

  if (action === "resume") {
    if (sub.status === "cancelled") throw AppError.conflict("Subscription is cancelled");
    if (sub.status === "active") throw AppError.conflict("Already active");
    sub.status = "active";
    sub.suspendReason = undefined;
    sub.suspendedAt = undefined;
    if (sub.nextInvoiceDate < now) {
      const next = addMonthsClamped(now, 1);
      next.setUTCDate(Math.min(sub.billingDay, 28));
      sub.nextInvoiceDate = next;
    }
    await sub.save();
    await logActivity({
      type: "subscription.resumed",
      clientId: sub.clientId,
      applicationId: sub.applicationId,
      userId,
      message: "Subscription resumed",
    });
    await dispatchWebhooks(sub.applicationId, "subscription.resumed", {
      subscriptionId: String(sub._id),
      clientId: String(sub.clientId),
    });
  }

  if (action === "cancel") {
    if (sub.status === "cancelled") throw AppError.conflict("Already cancelled");
    sub.status = "cancelled";
    sub.cancelledAt = now;
    sub.suspendReason = reason;
    await sub.save();

    // Cancel any invoices still open for this subscription.
    await Invoice.updateMany(
      { subscriptionId: sub._id, status: { $in: ["pending", "overdue"] } },
      { $set: { status: "cancelled" } }
    );

    await logActivity({
      type: "subscription.cancelled",
      clientId: sub.clientId,
      applicationId: sub.applicationId,
      userId,
      message: `Subscription cancelled${reason ? ` — ${reason}` : ""}`,
    });
    await dispatchWebhooks(sub.applicationId, "subscription.cancelled", {
      subscriptionId: String(sub._id),
      clientId: String(sub.clientId),
    });
  }

  return sub.populate(populateRefs);
}

const reasonSchema = z.object({ reason: z.string().trim().max(500).optional() });

/** POST /api/v1/subscriptions/:id/suspend */
subscriptionsRouter.post(
  "/:id/suspend",
  validate(reasonSchema),
  asyncHandler(async (req, res) => {
    const sub = await transition(req.params.id, "suspend", req.body.reason, req.user!.id);
    res.json({ subscription: sub });
  })
);

/** POST /api/v1/subscriptions/:id/resume */
subscriptionsRouter.post(
  "/:id/resume",
  asyncHandler(async (req, res) => {
    const sub = await transition(req.params.id, "resume", undefined, req.user!.id);
    res.json({ subscription: sub });
  })
);

/** POST /api/v1/subscriptions/:id/cancel */
subscriptionsRouter.post(
  "/:id/cancel",
  validate(reasonSchema),
  asyncHandler(async (req, res) => {
    const sub = await transition(req.params.id, "cancel", req.body.reason, req.user!.id);
    res.json({ subscription: sub });
  })
);
