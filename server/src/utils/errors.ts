/**
 * Application-wide error type. Thrown from handlers, converted to a JSON
 * problem response by `errorHandler`.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }

  static badRequest(message: string, details?: unknown) {
    return new AppError(400, "bad_request", message, details);
  }
  static unauthorized(message = "Unauthorized") {
    return new AppError(401, "unauthorized", message);
  }
  static forbidden(message = "Forbidden") {
    return new AppError(403, "forbidden", message);
  }
  static notFound(message = "Resource not found") {
    return new AppError(404, "not_found", message);
  }
  static conflict(message: string, details?: unknown) {
    return new AppError(409, "conflict", message, details);
  }
  static tooMany(message = "Too many requests") {
    return new AppError(429, "rate_limited", message);
  }
  static internal(message = "Internal server error") {
    return new AppError(500, "internal_error", message);
  }
}
