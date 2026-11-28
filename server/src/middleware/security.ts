import type { NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env";
import { hashApiKey } from "../utils/apiKey";
import { AppError } from "../utils/errors";
import { Application } from "../models/Application";

/** Global limiter for dashboard (JWT) traffic. */
export const globalLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "rate_limited", message: "Too many requests" } },
});

/** Stricter limiter for API-key (integration) traffic — 120 req/min per key. */
export const integrationLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.integrationMax,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.headers["x-api-key"] as string) ?? req.ip ?? "unknown",
  message: { error: { code: "rate_limited", message: "Too many integration requests" } },
});

/**
 * Authenticates `X-API-Key`. The stored value is a SHA-256 digest, so we hash
 * the incoming key and look it up — the plaintext never touches the database.
 */
export function requireApiKey(req: Request, _res: Response, next: NextFunction) {
  const key = req.headers["x-api-key"];
  if (typeof key !== "string" || key.length === 0) {
    next(AppError.unauthorized("Missing X-API-Key header"));
    return;
  }
  void (async () => {
    const hash = hashApiKey(key);
    const app = await Application.findOne({ apiKeyHash: hash }).lean();
    if (!app || app.status !== "active") {
      throw AppError.unauthorized("Invalid API key");
    }
    req.applicationId = String(app._id);
    req.apiKeyId = hash;
    next();
  })().catch(next);
}
