import { Router } from "express";
import { z } from "zod";
import { Plan, BILLING_CYCLES } from "../models/Plan";
import { Application } from "../models/Application";
import { Subscription } from "../models/Subscription";
import { requireAuth } from "../middleware/auth";
import { asyncHandler, validate } from "../middleware/validate";
import { AppError } from "../utils/errors";

export const plansRouter = Router();
plansRouter.use(requireAuth);

const planSchema = z.object({
  applicationId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid application id"),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, "Code must be alphanumeric"),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  price: z.number().min(0).max(1_000_000),
  currency: z.string().trim().length(3).optional(),
  billingCycle: z.enum(BILLING_CYCLES).default("monthly"),
  graceDays: z.number().int().min(0).max(60).default(7),
  trialDays: z.number().int().min(0).max(365).default(0),
  features: z.array(z.string().trim().max(200)).max(50).default([]),
  limits: z.record(z.number()).optional(),
  status: z.enum(["active", "archived"]).optional(),
});

/** GET /api/v1/plans?applicationId=&status= */
plansRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (req.query.applicationId) filter.applicationId = req.query.applicationId;
    if (req.query.status) filter.status = req.query.status;
    else filter.status = "active";

    const plans = await Plan.find(filter)
      .populate("applicationId", "name")
      .sort({ price: 1 })
      .lean();

    // Attach live subscription counts per plan.
    const counts = await Subscription.aggregate([
      { $match: { status: { $in: ["active", "grace", "suspended"] } } },
      { $group: { _id: "$planId", count: { $sum: 1 } } },
    ]);
    const countMap = new Map(counts.map((c) => [String(c._id), c.count]));

    res.json({
      items: plans.map((p) => ({ ...p, subscriptionCount: countMap.get(String(p._id)) ?? 0 })),
    });
  })
);

/** POST /api/v1/plans */
plansRouter.post(
  "/",
  validate(planSchema),
  asyncHandler(async (req, res) => {
    const app = await Application.findById(req.body.applicationId);
    if (!app) throw AppError.notFound("Application not found");

    const dup = await Plan.findOne({
      applicationId: req.body.applicationId,
      code: req.body.code,
    });
    if (dup) throw AppError.conflict(`Plan code "${req.body.code}" already exists for this app`);

    const plan = await Plan.create(req.body);
    res.status(201).json({ plan });
  })
);

/** PUT /api/v1/plans/:id — price/grace changes affect future billing only. */
plansRouter.put(
  "/:id",
  validate(planSchema.partial().omit({ applicationId: true })),
  asyncHandler(async (req, res) => {
    const plan = await Plan.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!plan) throw AppError.notFound("Plan not found");
    res.json({ plan });
  })
);

/** DELETE /api/v1/plans/:id — archive; 409 while subscriptions reference it. */
plansRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const inUse = await Subscription.countDocuments({
      planId: req.params.id,
      status: { $in: ["active", "grace", "suspended"] },
    });
    if (inUse > 0) {
      throw AppError.conflict("Plan has active subscriptions", { subscriptions: inUse });
    }
    const plan = await Plan.findByIdAndUpdate(req.params.id, { status: "archived" }, { new: true });
    if (!plan) throw AppError.notFound("Plan not found");
    res.json({ plan });
  })
);
