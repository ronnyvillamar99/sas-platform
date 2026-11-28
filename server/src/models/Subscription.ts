import { Schema, model, type InferSchemaType, type Model } from "mongoose";

export const SUBSCRIPTION_STATUSES = ["active", "grace", "suspended", "cancelled"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/**
 * Links a client to a plan. `billingDay` is derived from `startDate` (clamped
 * to 28 so February invoices always exist) and drives invoice generation.
 */
const subscriptionSchema = new Schema(
  {
    clientId: { type: Schema.Types.ObjectId, ref: "Client", required: true, index: true },
    planId: { type: Schema.Types.ObjectId, ref: "Plan", required: true, index: true },
    applicationId: { type: Schema.Types.ObjectId, ref: "Application", required: true, index: true },
    startDate: { type: Date, required: true },
    billingDay: { type: Number, required: true, min: 1, max: 28 },
    nextInvoiceDate: { type: Date, required: true, index: true },
    status: { type: String, enum: SUBSCRIPTION_STATUSES, default: "active", index: true },
    suspendReason: { type: String },
    suspendedAt: { type: Date },
    cancelledAt: { type: Date },
    /** Invoice that put the subscription into grace/suspension. */
    openInvoiceId: { type: Schema.Types.ObjectId, ref: "Invoice" },
  },
  { timestamps: true }
);

subscriptionSchema.index({ applicationId: 1, status: 1 });

export type SubscriptionDoc = InferSchemaType<typeof subscriptionSchema>;
export const Subscription = model<SubscriptionDoc>("Subscription", subscriptionSchema) as Model<SubscriptionDoc>;

/** Clamp a day-of-month to 28 so the date is valid in every month (incl. February). */
export function clampBillingDay(date: Date): number {
  return Math.min(Math.max(date.getUTCDate(), 1), 28);
}

/** Move an ISO date forward `months`, preserving the billing day (clamped). */
export function addMonthsClamped(date: Date, months: number): Date {
  const day = clampBillingDay(date);
  const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const daysInTargetMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)
  ).getUTCDate();
  result.setUTCDate(Math.min(day, daysInTargetMonth));
  return result;
}
