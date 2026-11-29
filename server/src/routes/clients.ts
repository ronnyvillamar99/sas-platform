import { Router } from "express";
import { z } from "zod";
import { Client } from "../models/Client";
import { Invoice } from "../models/Invoice";
import { Subscription } from "../models/Subscription";
import { logActivity } from "../models/Activity";
import { requireAuth } from "../middleware/auth";
import { asyncHandler, validate } from "../middleware/validate";
import { AppError } from "../utils/errors";

export const clientsRouter = Router();
clientsRouter.use(requireAuth);

const clientSchema = z.object({
  rucOrCedula: z
    .string()
    .trim()
    .min(8, "RUC/CÉDULA must be at least 8 characters")
    .max(13, "RUC/CÉDULA must be at most 13 characters")
    .regex(/^[0-9A-Za-z-]+$/, "Only digits, letters and dashes allowed"),
  externalId: z
    .string()
    .trim()
    .min(2)
    .max(128, "Business code must be at most 128 characters (UUIDs fit)")
    .regex(
      /^[A-Za-z0-9._:@-]+$/,
      "Letters, digits, dot, underscore, colon, @ or dash — UUID/ULID/prefixed ids are valid"
    )
    .optional()
    .or(z.literal("")),
  businessName: z.string().trim().min(2).max(200),
  tradeName: z.string().trim().max(200).optional().or(z.literal("")),
  email: z.string().trim().email().max(200).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  address: z.string().trim().max(300).optional().or(z.literal("")),
  postalCode: z.string().trim().max(20).optional().or(z.literal("")),
  city: z.string().trim().max(100).optional().or(z.literal("")),
  country: z.string().trim().max(100).optional().or(z.literal("")),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
  status: z.enum(["active", "inactive", "archived"]).optional(),
});

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(200).optional(),
  status: z.enum(["active", "inactive", "archived"]).optional(),
});

/** GET /api/v1/clients */
clientsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = listQuery.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.status) filter.status = q.status;
    if (q.search) {
      const rx = new RegExp(q.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [
        { businessName: rx },
        { tradeName: rx },
        { rucOrCedula: rx },
        { email: rx },
        { externalId: rx },
      ];
    }

    const [items, total] = await Promise.all([
      Client.find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .lean(),
      Client.countDocuments(filter),
    ]);

    res.json({ items, total, page: q.page, pages: Math.ceil(total / q.limit) || 1 });
  })
);

/** GET /api/v1/clients/:id — with subscriptions and recent invoices. */
clientsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const client = await Client.findById(req.params.id).lean();
    if (!client) throw AppError.notFound("Client not found");

    const [subscriptions, invoices] = await Promise.all([
      Subscription.find({ clientId: client._id })
        .populate("planId", "name code price currency billingCycle graceDays status")
        .populate("applicationId", "name")
        .sort({ createdAt: -1 })
        .lean(),
      Invoice.find({ clientId: client._id }).sort({ issueDate: -1 }).limit(20).lean(),
    ]);

    res.json({ client, subscriptions, invoices });
  })
);

/** Asserts `externalId` is not already used by another client (case-insensitive). */
async function assertExternalIdFree(externalId: string | undefined, excludeId?: string): Promise<void> {
  if (!externalId) return;
  const rx = new RegExp(`^${externalId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  const filter: Record<string, unknown> = { externalId: rx };
  if (excludeId) filter._id = { $ne: excludeId };
  const dup = await Client.findOne(filter);
  if (dup) {
    throw AppError.conflict(`Business code "${externalId}" is already assigned to another client`, {
      externalId,
    });
  }
}

/** POST /api/v1/clients */
clientsRouter.post(
  "/",
  validate(clientSchema),
  asyncHandler(async (req, res) => {
    const dup = await Client.findOne({ rucOrCedula: req.body.rucOrCedula });
    if (dup) throw AppError.conflict("A client with this RUC/CÉDULA already exists");
    await assertExternalIdFree(req.body.externalId);

    const payload = { ...req.body, externalId: req.body.externalId || undefined };
    const client = await Client.create(payload);
    await logActivity({
      type: "client.created",
      clientId: client._id,
      userId: req.user!.id,
      message: `Client ${client.businessName} created`,
    });
    res.status(201).json({ client });
  })
);

/** PUT /api/v1/clients/:id */
clientsRouter.put(
  "/:id",
  validate(clientSchema.partial()),
  asyncHandler(async (req, res) => {
    if (req.body.rucOrCedula) {
      const dup = await Client.findOne({
        rucOrCedula: req.body.rucOrCedula,
        _id: { $ne: req.params.id },
      });
      if (dup) throw AppError.conflict("Another client already uses this RUC/CÉDULA");
    }
    if (req.body.externalId !== undefined) {
      await assertExternalIdFree(req.body.externalId, req.params.id);
      req.body.externalId = req.body.externalId || undefined; // empty string clears it
    }
    const client = await Client.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!client) throw AppError.notFound("Client not found");
    await logActivity({
      type: "client.updated",
      clientId: client._id,
      userId: req.user!.id,
      message: `Client ${client.businessName} updated`,
    });
    res.json({ client });
  })
);

/** DELETE /api/v1/clients/:id — soft delete (archive). */
clientsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const activeSubs = await Subscription.countDocuments({
      clientId: req.params.id,
      status: { $in: ["active", "grace"] },
    });
    if (activeSubs > 0) {
      throw AppError.conflict("Client has active subscriptions — cancel them first", {
        activeSubscriptions: activeSubs,
      });
    }
    const client = await Client.findByIdAndUpdate(
      req.params.id,
      { status: "archived" },
      { new: true }
    );
    if (!client) throw AppError.notFound("Client not found");
    res.json({ client });
  })
);
