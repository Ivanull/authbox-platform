/**
 * Global error-handling middleware
 *
 * This must be the last middleware registered with app.use() and must
 * have the four-argument signature (err, req, res, next) so Express
 * recognises it as an error handler.
 *
 * Error classification and response strategy:
 *
 *   AppError (isOperational = true)
 *     → Use statusCode and code from the error; safe to surface.
 *     → Include structured details when available (ValidationError).
 *
 *   Zod ZodError (raw, not wrapped in ValidationError)
 *     → 400 with per-field validation details.
 *
 *   Prisma known request errors (PrismaClientKnownRequestError)
 *     → P2002 unique constraint violation → 409 CONFLICT
 *     → P2025 record not found → 404 NOT_FOUND
 *     → all others → 500 (Prisma errors are not fully safe to surface)
 *
 *   AppError (isOperational = false) or unknown Error
 *     → 500 with a generic public message.
 *     → Log the full error including stack trace server-side.
 *     → Never include stack traces or internal details in responses.
 *
 * Security notes:
 *   - Stack traces are NEVER included in responses regardless of environment.
 *   - Internal error messages for non-operational errors are NEVER surfaced.
 *   - Prisma error metadata (e.g. field names from P2002) is logged but
 *     not returned to callers to prevent schema enumeration.
 */

import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { AppError, ValidationError, RateLimitError } from '../shared/errors/AppError.js';
import { logger } from '../config/logger.js';

// ---------------------------------------------------------------------------
// Response shape helpers
// ---------------------------------------------------------------------------

interface ErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
    retryAfterSeconds?: number;
  };
}

function buildResponse(
  code: string,
  message: string,
  extras?: Partial<Omit<ErrorResponse['error'], 'code' | 'message'>>,
): ErrorResponse {
  return {
    success: false,
    error: { code, message, ...extras },
  };
}

// ---------------------------------------------------------------------------
// Prisma error mapping
// ---------------------------------------------------------------------------

interface PrismaHandlerResult {
  statusCode: number;
  body: ErrorResponse;
}

function handlePrismaError(
  err: Prisma.PrismaClientKnownRequestError,
  req: Request,
): PrismaHandlerResult {
  switch (err.code) {
    case 'P2002':
      // Unique constraint violation — log the field(s) internally but do
      // not surface them in the response (could reveal schema details).
      logger.warn('Prisma unique constraint violation', {
        requestId: req.requestId,
        prismaCode: err.code,
        meta: err.meta,
      });
      return {
        statusCode: 409,
        body: buildResponse('CONFLICT', 'A resource with this identifier already exists'),
      };

    case 'P2025':
      // Record required for the operation was not found.
      return {
        statusCode: 404,
        body: buildResponse('NOT_FOUND', 'The requested resource was not found'),
      };

    default:
      logger.error('Prisma known request error', {
        requestId: req.requestId,
        prismaCode: err.code,
        message: err.message,
        meta: err.meta,
      });
      return {
        statusCode: 500,
        body: buildResponse(
          'INTERNAL_SERVER_ERROR',
          'An internal server error occurred. Please try again later.',
        ),
      };
  }
}

// ---------------------------------------------------------------------------
// Global error handler
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  // ---- AppError (operational) ----
  if (err instanceof AppError && err.isOperational) {
    // ValidationError carries field-level details.
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json(
        buildResponse(err.code, err.message, { details: err.details }),
      );
      return;
    }

    // RateLimitError carries retryAfterSeconds.
    if (err instanceof RateLimitError) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
      res.status(err.statusCode).json(
        buildResponse(err.code, err.message, {
          retryAfterSeconds: err.retryAfterSeconds,
        }),
      );
      return;
    }

    // All other operational AppErrors.
    res.status(err.statusCode).json(buildResponse(err.code, err.message));
    return;
  }

  // ---- Zod validation error (thrown directly, not wrapped) ----
  if (err instanceof ZodError) {
    // Group messages by field path to match the ValidationError.details shape
    // (Record<string, string[]>) so clients always see the same structure.
    const details: Record<string, string[]> = {};
    for (const issue of err.issues) {
      const field = issue.path.length > 0 ? issue.path.join('.') : '_root';
      const existing = details[field];
      if (existing !== undefined) {
        existing.push(issue.message);
      } else {
        details[field] = [issue.message];
      }
    }
    res.status(400).json(
      buildResponse('VALIDATION_ERROR', 'Validation failed', { details }),
    );
    return;
  }

  // ---- Prisma known request errors ----
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const { statusCode, body } = handlePrismaError(err, req);
    res.status(statusCode).json(body);
    return;
  }

  // ---- AppError (non-operational) or unknown Error ----
  // Log everything; reveal nothing.
  const isError = err instanceof Error;
  logger.error('Unhandled error', {
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    tenantId: req.tenantId,
    userId: req.userId,
    errorName: isError ? err.name : 'unknown',
    errorMessage: isError ? err.message : String(err),
    stack: isError ? err.stack : undefined,
  });

  // If headers are already sent, Express cannot send a new response.
  if (res.headersSent) {
    return;
  }

  res.status(500).json(
    buildResponse(
      'INTERNAL_SERVER_ERROR',
      'An internal server error occurred. Please try again later.',
    ),
  );
}
