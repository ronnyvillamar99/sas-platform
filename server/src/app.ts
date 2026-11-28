import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env";
import { globalLimiter } from "./middleware/security";
import { errorHandler, notFoundHandler } from "./middleware/error";
import { authRouter } from "./routes/auth";
import { clientsRouter } from "./routes/clients";
import { applicationsRouter } from "./routes/applications";
import { plansRouter } from "./routes/plans";
import { subscriptionsRouter } from "./routes/subscriptions";
import { invoicesRouter } from "./routes/invoices";
import { statsRouter } from "./routes/stats";
import { settingsRouter } from "./routes/settings";
import { integrationsRouter } from "./routes/integrations";

export function createApp(): express.Express {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.clientUrl,
      credentials: true,
      methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(globalLimiter);

  // Liveness probe (no auth, no rate limit accounting issues).
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", uptime: process.uptime(), time: new Date().toISOString() });
  });

  const v1 = express.Router();
  v1.use("/auth", authRouter);
  v1.use("/clients", clientsRouter);
  v1.use("/applications", applicationsRouter);
  v1.use("/plans", plansRouter);
  v1.use("/subscriptions", subscriptionsRouter);
  v1.use("/invoices", invoicesRouter);
  v1.use("/stats", statsRouter);
  v1.use("/settings", settingsRouter);
  v1.use("/integrations", integrationsRouter);

  app.use("/api/v1", v1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
