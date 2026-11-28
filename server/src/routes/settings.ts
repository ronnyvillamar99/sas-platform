import { Router } from "express";
import { z } from "zod";
import { getSettings } from "../models/Setting";
import { requireAuth } from "../middleware/auth";
import { asyncHandler, validate } from "../middleware/validate";

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

const settingsSchema = z.object({
  companyName: z.string().trim().min(1).max(200),
  companyRuc: z.string().trim().max(40),
  companyAddress: z.string().trim().max(300),
  currency: z.string().trim().length(3),
  invoicePrefix: z
    .string()
    .trim()
    .min(1)
    .max(10)
    .regex(/^[A-Za-z0-9-]+$/, "Prefix must be alphanumeric"),
  invoiceTaxRate: z.number().min(0).max(100),
  invoiceDueDays: z.number().int().min(0).max(60),
});

/** GET /api/v1/settings */
settingsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json({ settings: await getSettings() });
  })
);

/** PUT /api/v1/settings */
settingsRouter.put(
  "/",
  validate(settingsSchema),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    Object.assign(settings, req.body);
    await settings.save();
    res.json({ settings });
  })
);
