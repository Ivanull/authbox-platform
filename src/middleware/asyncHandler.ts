/**
 * asyncHandler.ts — Wraps async Express handlers so rejected promises are
 * forwarded to the global error handler instead of crashing the process.
 *
 * Express 4 does not catch promise rejections from async route handlers.
 * This wrapper closes that gap. Express 5 does this natively but we are on v4.
 */

import type { Request, Response, NextFunction, RequestHandler } from "express";

type AsyncRequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<void>;

export function asyncHandler(fn: AsyncRequestHandler): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
