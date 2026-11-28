/** Drops all demo data (keeps the admin user) so `seed:demo` can run fresh. */
import { connectDb, disconnectDb } from "../db/connection";

async function main() {
  await connectDb();
  const { mongoose } = await import("mongoose");
  const keep = ["users", "settings"]; // keep admin + settings
  const collections = (await mongoose.connection.db!.collections()).map((c) => c.collectionName);
  for (const name of collections) {
    if (keep.includes(name)) continue;
    await mongoose.connection.db!.collection(name).deleteMany({});
    console.log(`[reset] cleared ${name}`);
  }
  await disconnectDb();
  console.log("[reset] done — run `npm run seed:demo`");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
