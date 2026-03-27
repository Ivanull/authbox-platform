/**
 * Request validation middleware factory
 *
 * Wraps Zod schemas into Express middleware that validates and coerces
 * the specified part of the request (body, query, or params).
 *
 * On success:
 *   - req[source] is replaced with the parsed (coerced) Zod output.
 *   - This means downstream handlers receive typed, sanitized data,
 *     not raw strings.
 *   - next() is called.
 *
 * On failure:
 *   - A ValidationError is thrown with per-field details.
 *   - The global errorHandler middleware converts this to a 400 response.
 *
 * Usage example:
 *
 *   import { z } from 'zod';
 *   import { validate } from '../middleware/validators.js';
 *
 *   const CreateOtpSchema = z.object({
 *     destination: z.string().email(),
 *     channel: z.enum(['EMAIL', 'SMS']),
 *   });
 *
 *   router.post(
 *     '/otp/send',
 *     validate(CreateOtpSchema),          // validates req.body
 *     otpController.send,
 *   );
 *
 *   router.get(
 *     '/tenants/:id',
 *     validate(z.object({ id: z.string().uuid() }), 'params'),
 *     tenantController.getById,
 *   );
 *
 * Security notes:
 *   - Zod's safeParse never throws, so this middleware never forwards
 *     a Zod internal error to the global handler accidentally.
 *   - The parsed output (result.data) replaces the raw input so that
 *     downstream code always works with schema-validated types.
 *   - Unknown keys are stripped by default when using z.object().
 *     Add .passthrough() explicitly only when you need to allow extras.
 */

import { type ZodSchema } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { ValidationError } from '../shared/errors/AppError.js';


type RequestSource = 'body' | 'query' | 'params';

/**
 * Create an Express middleware that validates req[source] against schema.
 *
 * @param schema  A Zod schema. Use z.object() for structured input.
 * @param source  Which part of the request to validate. Defaults to 'body'.
 */
export function validate(
  schema: ZodSchema,
  source: RequestSource = 'body',
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const result = schema.safeParse(req[source]);

      if (!result.success) {
        const details: Record<string, string[]> = {};
        for (const issue of result.error.issues) {
          const field = issue.path.length > 0 ? issue.path.join('.') : '_root';
          const existing = details[field];
          if (existing !== undefined) {
            existing.push(issue.message);
          } else {
            details[field] = [issue.message];
          }
        }

        next(new ValidationError('Validation failed', details));
        return;
      }

      (req as unknown as Record<string, unknown>)[source] = result.data;
      next();
    } catch (err) {
      next(err);
    }
  };
}
