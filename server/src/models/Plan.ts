import { Schema, model, type InferSchemaType, type Model } from "mongoose";

export const BILLING_CYCLES = ["monthly", "quarterly", "semiannual", "annual"] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

/** Cycle length in months — used to advance `nextInvoiceDate`. */
export const CYCLE_MONTHS: Record<BillingCycle, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

/**
 * A plan belongs to exactly one application. `graceDays` is the number of days
 * after the invoice due date before the subscription is auto-suspended.
 */
const planSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: "Application", required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    description: { type: String, trim: true },
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: "USD", uppercase: true },
    billingCycle: { type: String, enum: BILLING_CYCLES, default: "monthly" },
    graceDays: { type: Number, required: true, default: 7, min: 0, max: 60 },
    trialDays: { type: Number, default: 0, min: 0, max: 365 },
    features: { type: [String], default: [] },
    limits: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ["active", "archived"], default: "active", index: true },
  },
  { timestamps: true }
);

planSchema.index({ applicationId: 1, code: 1 }, { unique: true });

export type PlanDoc = InferSchemaType<typeof planSchema>;
export const Plan = model<PlanDoc>("Plan", planSchema) as Model<PlanDoc>;
