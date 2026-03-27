/**
 * AppError — Base custom error hierarchy for AuthBox Platform.
 *
 * All operational errors extend AppError so that error-handling middleware
 * can distinguish between expected domain failures (isOperational = true) and
 * unexpected programmer errors (isOperational = false), and respond
 * accordingly without leaking stack traces to clients.
 */

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  /** True for expected, recoverable errors (validation, auth, not-found, etc.).
   *  False for unexpected programmer errors or infrastructure failures. */
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    isOperational = true,
  ) {
    super(message);

    // Restore prototype chain broken by extending built-in Error in ES5 targets.
    Object.setPrototypeOf(this, new.target.prototype);

    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = isOperational;

    // Capture a clean stack trace that starts at the call site, not here.
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, new.target);
    }
  }

  /**
   * Serializes the error into the standard API error envelope.
   * Never include the stack trace in the serialized output.
   */
  toJSON(): { code: string; message: string } {
    return { code: this.code, message: this.message };
  }
}

// ---------------------------------------------------------------------------
// 400 Bad Request — input failed schema / business-rule validation
// ---------------------------------------------------------------------------
export class ValidationError extends AppError {
  public readonly details: Record<string, string[]> | undefined;

  constructor(
    message = "Validation failed",
    details?: Record<string, string[]>,
  ) {
    super(message, 400, "VALIDATION_ERROR");
    this.details = details;
  }

  toJSON(): { code: string; message: string; details?: Record<string, string[]> } {
    return { code: this.code, message: this.message, details: this.details };
  }
}

// ---------------------------------------------------------------------------
// 401 Unauthorized — missing or invalid credentials / expired token
// ---------------------------------------------------------------------------
export class AuthenticationError extends AppError {
  constructor(message = "Authentication required") {
    super(message, 401, "AUTHENTICATION_ERROR");
  }
}

// ---------------------------------------------------------------------------
// 403 Forbidden — authenticated but lacking permission
// ---------------------------------------------------------------------------
export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action") {
    super(message, 403, "FORBIDDEN");
  }
}

// ---------------------------------------------------------------------------
// 404 Not Found — resource does not exist (or is not visible to this caller)
// ---------------------------------------------------------------------------
export class NotFoundError extends AppError {
  constructor(resource = "Resource", id?: string) {
    const msg = id ? `${resource} '${id}' not found` : `${resource} not found`;
    super(msg, 404, "NOT_FOUND");
  }
}

// ---------------------------------------------------------------------------
// 409 Conflict — state conflict, e.g. duplicate unique key
// ---------------------------------------------------------------------------
export class ConflictError extends AppError {
  constructor(message = "A resource with this identifier already exists") {
    super(message, 409, "CONFLICT");
  }
}

// ---------------------------------------------------------------------------
// 429 Too Many Requests — rate limit exceeded
// ---------------------------------------------------------------------------
export class RateLimitError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(
    message = "Too many requests. Please slow down.",
    retryAfterSeconds = 60,
  ) {
    super(message, 429, "RATE_LIMIT_EXCEEDED");
    this.retryAfterSeconds = retryAfterSeconds;
  }

  toJSON(): { code: string; message: string; retryAfterSeconds: number } {
    return {
      code: this.code,
      message: this.message,
      retryAfterSeconds: this.retryAfterSeconds,
    };
  }
}

// ---------------------------------------------------------------------------
// 500 Internal Server Error — unexpected failure, not operational
// ---------------------------------------------------------------------------
export class InternalError extends AppError {
  /**
   * @param internalMessage  Full message logged server-side (may contain details).
   * @param publicMessage    Safe message returned to the client.
   */
  constructor(
    internalMessage = "An unexpected error occurred",
    publicMessage = "An internal server error occurred. Please try again later.",
  ) {
    // Mark as non-operational so the global handler knows to alert/page.
    super(publicMessage, 500, "INTERNAL_SERVER_ERROR", false);
    // Preserve the full internal message in a separate property for logging.
    // Do NOT expose this to clients.
    Object.defineProperty(this, "internalMessage", {
      value: internalMessage,
      enumerable: false, // excluded from JSON serialization
    });
  }
}
