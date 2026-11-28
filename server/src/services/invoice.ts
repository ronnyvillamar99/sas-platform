import type { Types } from "mongoose";
import { Invoice, formatInvoiceNumber, type InvoiceItem } from "../models/Invoice";
import { Plan, CYCLE_MONTHS } from "../models/Plan";
import { Settings, nextSequence } from "../models/Setting";
import { Subscription, addMonthsClamped } from "../models/Subscription";
import { logActivity } from "../models/Activity";
import { dispatchWebhooks } from "./webhook";

/** Minimal structural view of a subscription (works for lean() results too). */
export interface SubscriptionLike {
  _id: unknown;
  clientId: unknown;
  planId: unknown;
  applicationId: unknown;
  nextInvoiceDate: Date;
  billingDay: number;
}

export interface GenerationResult {
  created: number;
  skipped: number;
  errors: string[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Generates the invoice for every subscription whose `nextInvoiceDate` is due
 * today or in the past (status `active` only — grace/suspended/cancelled are
 * handled by the suspension service).
 *
 * Called by the daily cron, and safe to run manually (idempotent thanks to the
 * unique `periodKey`).
 */
export async function generateDueInvoices(now = new Date()): Promise<GenerationResult> {
  const result: GenerationResult = { created: 0, skipped: 0, errors: [] };
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const due = await Subscription.find({
    status: { $in: ["active", "grace"] },
    nextInvoiceDate: { $lte: today },
  }).lean();

  for (const sub of due) {
    try {
      // Catch up: generate every missed period in this run (capped to avoid
      // runaway loops on corrupt data), advancing until nextInvoiceDate > today.
      let iterations = 0;
      while (iterations < 36) {
        iterations += 1;
        const current = await Subscription.findById(sub._id).lean();
        if (!current) break;
        if (new Date(current.nextInvoiceDate) > today) break;

        const before = new Date(current.nextInvoiceDate).getTime();
        const created = await createInvoiceForSubscription(
          current as unknown as SubscriptionLike,
          today
        );
        if (created) result.created += 1;
        else result.skipped += 1;

        const after = await Subscription.findById(sub._id).select("nextInvoiceDate").lean();
        const progressed = after && new Date(after.nextInvoiceDate).getTime() > before;
        if (!progressed) break; // no forward movement → stop to prevent a loop
      }
    } catch (err) {
      result.errors.push(
        `subscription ${String(sub._id)}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return result;
}

/**
 * Creates the invoice for one subscription and advances `nextInvoiceDate`.
 * Returns `false` when the invoice already exists for the period.
 */
export async function createInvoiceForSubscription(
  sub: SubscriptionLike,
  now = new Date()
): Promise<boolean> {
  const plan = await Plan.findById(sub.planId);
  if (!plan) throw new Error(`Plan ${String(sub.planId)} not found`);

  const settings = await getSettingsSafe();
  const issueDate = new Date(sub.nextInvoiceDate);
  const periodStart = new Date(issueDate);
  const periodEnd = addMonthsClamped(issueDate, CYCLE_MONTHS[plan.billingCycle]);
  const dueDate = new Date(
    issueDate.getTime() + settings.invoiceDueDays * 24 * 60 * 60 * 1000
  );

  const periodKey = `${String(sub._id)}:${issueDate.toISOString().slice(0, 10)}`;
  const exists = await Invoice.exists({ periodKey });
  if (exists) {
    // Period already billed — make sure nextInvoiceDate keeps moving forward.
    await advanceNextInvoiceDate(sub, now);
    return false;
  }

  const item: InvoiceItem = {
    description: `${plan.name} (${plan.billingCycle}) — ${plan.code}`,
    quantity: 1,
    unitPrice: plan.price,
    amount: round2(plan.price),
  };
  const subtotal = item.amount;
  const tax = round2((subtotal * settings.invoiceTaxRate) / 100);

  const seq = await nextSequence(`invoice:${issueDate.getUTCFullYear()}`);
  const number = formatInvoiceNumber(settings.invoicePrefix, issueDate.getUTCFullYear(), seq);

  const invoice = await Invoice.create({
    number,
    year: issueDate.getUTCFullYear(),
    clientId: sub.clientId,
    applicationId: sub.applicationId,
    subscriptionId: sub._id,
    planId: plan._id,
    planName: plan.name,
    issueDate,
    dueDate,
    periodStart,
    periodEnd,
    items: [item],
    subtotal,
    taxRate: settings.invoiceTaxRate,
    tax,
    total: round2(subtotal + tax),
    currency: plan.currency || settings.currency,
    status: "pending",
    periodKey,
  });

  // Keep the open invoice reference so the grace/suspension job can find it.
  await Subscription.updateOne(
    { _id: sub._id },
    { $set: { openInvoiceId: invoice._id, status: "active" } }
  );
  await advanceNextInvoiceDate(sub, now);

  await logActivity({
    type: "invoice.created",
    clientId: sub.clientId,
    applicationId: sub.applicationId,
    message: `Invoice ${number} generated for ${plan.name}`,
    metadata: { invoiceId: String(invoice._id), total: invoice.total, currency: invoice.currency },
  });

  await dispatchWebhooks(sub.applicationId as Types.ObjectId, "invoice.created", {
    invoiceId: String(invoice._id),
    number,
    total: invoice.total,
    currency: invoice.currency,
    dueDate: dueDate.toISOString(),
    clientId: String(sub.clientId),
  });

  return true;
}

/** Advances `nextInvoiceDate` by one billing cycle from the current value. */
async function advanceNextInvoiceDate(
  sub: SubscriptionLike,
  _now: Date
): Promise<void> {
  const plan = await Plan.findById(sub.planId).lean();
  const months = plan ? CYCLE_MONTHS[plan.billingCycle] : 1;
  const next = addMonthsClamped(new Date(sub.nextInvoiceDate), months);
  await Subscription.updateOne({ _id: sub._id }, { $set: { nextInvoiceDate: next } });
}

async function getSettingsSafe() {
  const existing = await Settings.findOne({ key: "global" });
  if (existing) return existing;
  return Settings.create({ key: "global" });
}
