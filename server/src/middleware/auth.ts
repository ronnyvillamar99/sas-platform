import type { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/errors";
import { verifyAccessToken, type AuthenticatedUser } from "../utils/jwt";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      applicationId?: string;
      apiKeyId?: string;
    }
  }
}

/** Requires a valid `Authorization: Bearer <accessToken>` header. */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    next(AppError.unauthorized("Missing bearer token"));
    return;
  }
  try {
    req.user = verifyAccessToken(header.slice(7));
    next();
  } catch {
    next(AppError.unauthorized("Invalid or expired token"));
  }
}

/** Convenience guard for admin-only mutations. */
export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    next(AppError.unauthorized());
    return;
  }
  if (req.user.role !== "admin") {
    next(AppError.forbidden("Administrator role required"));
    return;
  }
  next();
}
