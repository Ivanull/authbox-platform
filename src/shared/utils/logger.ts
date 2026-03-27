/**
 * Structured logger for AuthBox Platform.
 *
 * Uses Winston under the hood with JSON output in production and
 * pretty-printed output in development. Never log raw request bodies
 * or sensitive fields (passwords, OTPs, tokens).
 *
 * Usage:
 *   import { logger } from '../shared/utils/logger.js';
 *   logger.info('User authenticated', { userId, tenantId });
 */

import winston from 'winston';

const { combine, timestamp, json, colorize, simple } = winston.format;

const isProduction = process.env.NODE_ENV === 'production';

const productionFormat = combine(
  timestamp(),
  json(),
);

const developmentFormat = combine(
  timestamp({ format: 'HH:mm:ss' }),
  colorize(),
  simple(),
);

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL ?? (isProduction ? 'info' : 'debug'),
  format: isProduction ? productionFormat : developmentFormat,
  defaultMeta: { service: 'authbox-platform' },
  transports: [
    new winston.transports.Console({
      silent: process.env.NODE_ENV === 'test',
    }),
  ],
});
