/** One-off: assign business codes (NEG-xxxx) to clients that lack one. */
import { connectDb, disconnectDb } from "../db/connection";
import { Client } from "../models/Client";

async function main() {
  await connectDb();
  const clients = await Client.find().sort({ createdAt: 1 });
  let i = 1;
  for (const c of clients) {
    if (!c.externalId) {
      c.externalId = `NEG-${String(i).padStart(4, "0")}`;
      await c.save();
      console.log(`asignado ${c.externalId} → ${c.businessName}`);
    } else {
      console.log(`existente ${c.externalId} → ${c.businessName}`);
    }
    i++;
  }
  await disconnectDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
