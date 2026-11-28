import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { env } from "../config/env";
import { AppError } from "../utils/errors";

/** 404 for unknown routes. */
export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({
    error: { code: "not_found", message: `No route for ${req.method} ${req.originalUrl}` },
  });
}

/** Central error serializer — every failure comes out as `{ error: { code, message, details? } }`. */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "validation_failed",
        message: "Validation failed",
        details: err.errors.map((e) => ({ path: e.path.join("."), message: e.message })),
      },
    });
    return;
  }

  const mongoErr = err as { code?: number; name?: string; message?: string };
  if (mongoErr?.name === "ValidationError") {
    res.status(400).json({ error: { code: "validation_failed", message: mongoErr.message } });
    return;
  }
  if (mongoErr?.code === 11000) {
    res.status(409).json({
      error: { code: "duplicate", message: "Duplicate value for a unique field", details: mongoErr.message },
    });
    return;
  }

  // eslint-disable-next-line no-console
  console.error("[error]", err);
  res.status(500).json({
    error: {
      code: "internal_error",
      message: env.isProd ? "Internal server error" : String((err as Error)?.message ?? err),
    },
  });
}
