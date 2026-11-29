/** One-off diagnostic: why are NEG-0002/NEG-0006 suspended? */
import { connectDb, disconnectDb } from "../db/connection";
import { Client } from "../models/Client";
import { Subscription } from "../models/Subscription";
import { Invoice } from "../models/Invoice";

async function main() {
  await connectDb();
  for (const code of ["NEG-0002", "NEG-0006"]) {
    const client = await Client.findOne({ externalId: code });
    if (!client) continue;
    const subs = await Subscription.find({ clientId: client._id });
    for (const s of subs) {
      console.log(
        `${code}: status=${s.status} reason="${s.suspendReason ?? "-"}" suspendedAt=${s.suspendedAt?.toISOString() ?? "-"}`
      );
      const invs = await Invoice.find({ subscriptionId: s._id, status: { $ne: "cancelled" } })
        .sort({ issueDate: -1 })
        .limit(3);
      for (const i of invs) {
        console.log(
          `   ${i.number} ${i.status} issue=${i.issueDate.toISOString().slice(0, 10)} due=${i.dueDate.toISOString().slice(0, 10)} total=${i.total}`
        );
      }
    }
  }
  // Any activity log entries for suspensions today?
  const { Activity } = await import("../models/Activity");
  const recent = await Activity.find({
    type: { $in: ["subscription.suspended", "invoice.overdue"] },
  })
    .sort({ createdAt: -1 })
    .limit(8);
  console.log("\nActividad reciente:");
  for (const a of recent) {
    console.log(`  ${a.createdAt.toISOString()} ${a.type} — ${a.message}`);
  }
  await disconnectDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
