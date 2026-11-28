import { createApp } from "./app";
import { env } from "./config/env";
import { connectDb, disconnectDb } from "./db/connection";
import { registerJobs } from "./jobs/billing";

async function main(): Promise<void> {
  await connectDb();
  registerJobs();

  const server = createApp().listen(env.port, () => {
    // eslint-disable-next-line no-console
    console.log(`[api] SAS Platform listening on http://localhost:${env.port}/api/v1`);
    // eslint-disable-next-line no-console
    console.log(`[api] health check → http://localhost:${env.port}/health`);
  });

  const shutdown = async (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(`\n[api] ${signal} received — shutting down…`);
    server.close(() => {
      void disconnectDb().then(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("[api] fatal startup error:", err);
  process.exit(1);
});
