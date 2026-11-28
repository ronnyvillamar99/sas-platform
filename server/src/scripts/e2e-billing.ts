/**
 * E2E smoke test for the billing cycle:
 *   1. creates a client + subscription with a start date 40 days ago;
 *   2. runs invoice generation → expects a pending invoice;
 *   3. runs grace enforcement → expects grace → suspension after graceDays;
 *   4. marks the invoice paid → expects auto-resume;
 *   5. cleans up.
 *
 * Run: npx tsx src/scripts/e2e-billing.ts
 */
import { connectDb, disconnectDb } from "../db/connection";
import { Client } from "../models/Client";
import { Plan } from "../models/Plan";
import { Application } from "../models/Application";
import { Subscription, addMonthsClamped, clampBillingDay } from "../models/Subscription";
import { Invoice } from "../models/Invoice";
import { generateDueInvoices } from "../services/invoice";
import { enforceGracePeriods, resumeAfterPayment } from "../services/suspension";

const results: Array<{ step: string; ok: boolean; detail: string }> = [];
function check(step: string, ok: boolean, detail = "") {
  results.push({ step, ok, detail });
  console.log(`${ok ? "✅" : "❌"} ${step}${detail ? ` — ${detail}` : ""}`);
}

async function main() {
  await connectDb();
  const day = 86400000;

  // ── Arrange ───────────────────────────────────────────────────────────
  const app = (await Application.findOne({}))!;
  const plan = (await Plan.findOne({ code: "NIM-START" }))!; // graceDays = 5

  const client = await Client.create({
    rucOrCedula: "9999999999999",
    businessName: "E2E Test Client",
    address: "Test Address 1",
    postalCode: "000000",
    status: "active",
  });

  // start 40 days ago → billingDay derived, nextInvoiceDate <= today
  const startDate = new Date(Date.now() - 40 * day);
  const sub = await Subscription.create({
    clientId: client._id,
    planId: plan._id,
    applicationId: app._id,
    startDate,
    billingDay: clampBillingDay(startDate),
    nextInvoiceDate: startDate,
    status: "active",
  });
  console.log(`\nSubscription created: billingDay=${sub.billingDay}, nextInvoice=${sub.nextInvoiceDate.toISOString().slice(0, 10)}\n`);

  // ── 1. Invoice generation ─────────────────────────────────────────────
  const gen = await generateDueInvoices();
  check("Invoice generated", gen.created >= 1, `created=${gen.created} skipped=${gen.skipped} errors=${gen.errors.join(";")}`);

  const inv1 = await Invoice.findOne({ subscriptionId: sub._id, status: { $ne: "cancelled" } }).sort({ issueDate: 1 });
  check("Invoice has number + total", Boolean(inv1?.number && inv1.total > 0), inv1 ? `${inv1.number} = ${inv1.total} ${inv1.currency}` : "missing");

  // nextInvoiceDate must have advanced past today (catch-up of missed periods)
  const subAfter = (await Subscription.findById(sub._id))!;
  check("nextInvoiceDate advanced", subAfter.nextInvoiceDate > new Date(), subAfter.nextInvoiceDate.toISOString().slice(0, 10));

  // ── 2. Grace enforcement (invoice not yet past due+grace) ─────────────
  // Force dueDate into the past but within grace window (all open invoices).
  const openBefore = await Invoice.find({ subscriptionId: sub._id, status: { $ne: "cancelled" } });
  for (const i of openBefore) {
    i.dueDate = new Date(Date.now() - 2 * day); // 2 days overdue, grace=5
    await i.save();
  }
  const r1 = await enforceGracePeriods();
  const subGrace = (await Subscription.findById(sub._id))!;
  check("Entered grace period", subGrace.status === "grace", `status=${subGrace.status}, movedToGrace=${r1.movedToGrace}`);

  // Every open invoice must now be overdue (regardless of how many periods).
  const openAfterGrace = await Invoice.find({ subscriptionId: sub._id, status: { $ne: "cancelled" } });
  check(
    "All open invoices overdue",
    openAfterGrace.every((i) => i.status === "overdue"),
    openAfterGrace.map((i) => `${i.number}:${i.status}`).join(", ")
  );

  // ── 3. Suspension after grace expires ─────────────────────────────────
  for (const i of openAfterGrace) {
    i.dueDate = new Date(Date.now() - 10 * day); // 10 days overdue > 5 grace
    await i.save();
  }
  const r2 = await enforceGracePeriods();
  const subSusp = (await Subscription.findById(sub._id))!;
  check("Service suspended after grace", subSusp.status === "suspended", `status=${subSusp.status}, suspended=${r2.suspended}`);
  check("Suspend reason recorded", Boolean(subSusp.suspendReason), subSusp.suspendReason ?? "");

  // ── 4. Access check reflects the cut ──────────────────────────────────
  const stillDue = await Invoice.find({ subscriptionId: sub._id, status: { $in: ["pending", "overdue"] } });
  check(
    "No new invoice while suspended",
    stillDue.length === openBefore.length && stillDue.every((i) => i.status === "overdue"),
    `open invoices=${stillDue.length} (expected ${openBefore.length})`
  );

  // ── 5. Payment → auto resume ──────────────────────────────────────────
  inv1!.status = "paid";
  inv1!.paidAt = new Date();
  await inv1!.save();
  await resumeAfterPayment(inv1!._id);
  const subPaid = (await Subscription.findById(sub._id))!;
  check("Auto-resumed after payment", subPaid.status === "active", `status=${subPaid.status}`);

  // ── 6. Idempotency: running generation again doesn't duplicate ───────
  const gen2 = await generateDueInvoices();
  const count = await Invoice.countDocuments({ subscriptionId: sub._id, status: { $ne: "cancelled" } });
  check("Idempotent generation", count === openBefore.length && gen2.errors.length === 0, `invoices=${count}, errors=${gen2.errors.length}`);

  // ── Cleanup ───────────────────────────────────────────────────────────
  await Invoice.deleteMany({ subscriptionId: sub._id });
  await Subscription.deleteOne({ _id: sub._id });
  await Client.deleteOne({ _id: client._id });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${failed.length === 0 ? "🎉 ALL PASSED" : "💥 FAILURES"}: ${results.length - failed.length}/${results.length}`);
  await disconnectDb();
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await disconnectDb();
  process.exit(1);
});
