import { Invoice } from "../models/Invoice";
import { Plan } from "../models/Plan";
import { Subscription, type SubscriptionStatus } from "../models/Subscription";
import { logActivity } from "../models/Activity";
import { dispatchWebhooks } from "./webhook";

export interface SuspensionReport {
  checked: number;
  movedToGrace: number;
  suspended: number;
  overdueMarked: number;
}

/**
 * Daily enforcement of grace periods:
 *
 *  1. Pending invoice past `dueDate` but within `dueDate + plan.graceDays`
 *     → subscription enters `grace`, invoice becomes `overdue`.
 *  2. Invoice still unpaid after `dueDate + plan.graceDays`
 *     → subscription is `suspended`, webhook `subscription.suspended` fires.
 *
 * Only one open invoice per subscription is considered (the oldest unpaid).
 */
export async function enforceGracePeriods(now = new Date()): Promise<SuspensionReport> {
  const report: SuspensionReport = { checked: 0, movedToGrace: 0, suspended: 0, overdueMarked: 0 };
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const unpaid = await Invoice.find({
    status: { $in: ["pending", "overdue"] },
    dueDate: { $lte: today },
  }).sort({ dueDate: 1 });

  for (const invoice of unpaid) {
    report.checked += 1;
    const sub = await Subscription.findById(invoice.subscriptionId);
    if (!sub || sub.status === "cancelled") continue;

    const plan = await Plan.findById(invoice.planId).lean();
    const graceDays = plan?.graceDays ?? 7;
    const graceEndDate = addDays(new Date(invoice.dueDate), graceDays);
    const pastGrace = today > graceEndDate;

    // Past dueDate (that's what the query selected) → the invoice is overdue,
    // regardless of how many other open invoices the subscription has.
    if (invoice.status !== "overdue") {
      invoice.status = "overdue";
      await invoice.save();
      report.overdueMarked += 1;
    }

    // Already cut: no further state changes for sibling invoices.
    if (sub.status === "suspended") continue;

    if (pastGrace) {
      // ── CUT THE SERVICE ──────────────────────────────────────────────
      sub.status = "suspended";
      sub.suspendedAt = now;
      sub.suspendReason = `Grace period expired for invoice ${invoice.number}`;
      sub.openInvoiceId = invoice._id;
      await sub.save();
      report.suspended += 1;

      await logActivity({
        type: "subscription.suspended",
        clientId: sub.clientId,
        applicationId: sub.applicationId,
        message: `Subscription suspended — grace period expired (invoice ${invoice.number})`,
        metadata: { invoiceId: String(invoice._id), invoiceNumber: invoice.number },
      });
      await dispatchWebhooks(sub.applicationId, "subscription.suspended", {
        subscriptionId: String(sub._id),
        clientId: String(sub.clientId),
        reason: "grace_period_expired",
        invoiceNumber: invoice.number,
      });
      await dispatchWebhooks(sub.applicationId, "invoice.overdue", {
        invoiceId: String(invoice._id),
        number: invoice.number,
        total: invoice.total,
        dueDate: new Date(invoice.dueDate).toISOString(),
      });
    } else if (sub.status === "active") {
      // ── WARN: enter grace ────────────────────────────────────────────
      sub.status = "grace";
      sub.openInvoiceId = invoice._id;
      await sub.save();
      report.movedToGrace += 1;

      await logActivity({
        type: "invoice.overdue",
        clientId: sub.clientId,
        applicationId: sub.applicationId,
        message: `Invoice ${invoice.number} overdue — subscription in grace period`,
        metadata: { invoiceId: String(invoice._id), daysLeft: graceDays },
      });
      await dispatchWebhooks(sub.applicationId, "invoice.overdue", {
        invoiceId: String(invoice._id),
        number: invoice.number,
        total: invoice.total,
        dueDate: new Date(invoice.dueDate).toISOString(),
        graceDays,
      });
    }
  }

  return report;
}

/**
 * Called when an invoice is marked as paid: brings the subscription back to
 * `active` (if it was in grace/suspended) and resets `nextInvoiceDate`.
 */
export async function resumeAfterPayment(invoiceId: unknown): Promise<void> {
  const sub = await Subscription.findOne({ openInvoiceId: invoiceId });
  if (!sub) return;
  if (sub.status !== "grace" && sub.status !== "suspended") return;

  sub.status = "active";
  sub.suspendReason = undefined;
  sub.suspendedAt = undefined;
  sub.openInvoiceId = undefined;

  const now = new Date();
  if (sub.nextInvoiceDate < now) {
    // Resume billing from today, keeping the original billing day.
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    next.setUTCDate(Math.min(sub.billingDay, daysInMonth(next)));
    if (next <= now) {
      const following = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
      following.setUTCDate(Math.min(sub.billingDay, daysInMonth(following)));
      sub.nextInvoiceDate = following;
    } else {
      sub.nextInvoiceDate = next;
    }
  }
  await sub.save();

  await logActivity({
    type: "subscription.resumed",
    clientId: sub.clientId,
    applicationId: sub.applicationId,
    message: "Subscription resumed after payment",
    metadata: { subscriptionId: String(sub._id) },
  });
  await dispatchWebhooks(sub.applicationId, "subscription.resumed", {
    subscriptionId: String(sub._id),
    clientId: String(sub.clientId),
  });
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function daysInMonth(date: Date): number {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
}

export type { SubscriptionStatus };
