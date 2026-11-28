import type { NextFunction, Request, Response } from "express";
import { ZodError, type ZodSchema } from "zod";
import { AppError } from "../utils/errors";

/** Validates `req.body` against a Zod schema; replaces it with the parsed value. */
export function validate(schema: ZodSchema) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      req.body = schema.parse(req.body ?? {});
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        next(
          AppError.badRequest("Validation failed", err.errors.map((e) => ({
            path: e.path.join("."),
            message: e.message,
          })))
        );
        return;
      }
      next(err);
    }
  };
}

/** Wraps async handlers so rejections reach the error middleware. */
export function asyncHandler<
  H extends (req: Request, res: Response, next: NextFunction) => Promise<unknown>
>(fn: H) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}
