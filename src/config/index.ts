import { z } from "zod";

/**
 * Zod schema for all environment variables. Fields marked optional() are not
 * required in development but ARE expected in production — the refinement at
 * the bottom enforces that distinction.
 */
const envSchema = z.object({
  // Server
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  API_BASE_URL: z.string().url().default("http://localhost:3000"),

  // Database
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  // Redis
  REDIS_URL: z.string().min(1, "REDIS_URL is required"),

  // JWT
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_ACCESS_EXPIRY: z.string().default("15m"),
  JWT_REFRESH_EXPIRY: z.string().default("7d"),

  // Encryption
  APP_ENCRYPTION_KEY: z
    .string()
    .min(32, "APP_ENCRYPTION_KEY must be at least 32 characters"),

  // SMS — optional in dev/test, required in production
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM_NUMBER: z.string().optional(),

  // Email — optional in dev/test, required in production
  SENDGRID_API_KEY: z.string().optional(),
  SENDGRID_FROM_EMAIL: z.string().email().default("noreply@authbox.dev"),

  // OTP
  OTP_LENGTH: z.coerce.number().int().min(4).max(10).default(6),
  OTP_EXPIRY_MINUTES: z.coerce.number().int().positive().default(10),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),

  // Rate limiting
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(100),
  OTP_RATE_LIMIT_PER_DESTINATION: z.coerce
    .number()
    .int()
    .positive()
    .default(5),
  OTP_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(10),
});

/**
 * Enforce that production environments have the SMS and email credentials that
 * are optional during local development.
 */
const productionRefinement = envSchema.superRefine((data, ctx) => {
  if (data.NODE_ENV !== "production") return;

  if (!data.TWILIO_ACCOUNT_SID) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "TWILIO_ACCOUNT_SID is required in production",
      path: ["TWILIO_ACCOUNT_SID"],
    });
  }
  if (!data.TWILIO_AUTH_TOKEN) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "TWILIO_AUTH_TOKEN is required in production",
      path: ["TWILIO_AUTH_TOKEN"],
    });
  }
  if (!data.TWILIO_FROM_NUMBER) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "TWILIO_FROM_NUMBER is required in production",
      path: ["TWILIO_FROM_NUMBER"],
    });
  }
  if (!data.SENDGRID_API_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "SENDGRID_API_KEY is required in production",
      path: ["SENDGRID_API_KEY"],
    });
  }
});

const parsed = productionRefinement.safeParse(process.env);

if (!parsed.success) {
  const formatted = parsed.error.issues
    .map((i) => `  • ${i.path.join(".")}: ${i.message}`)
    .join("\n");

  // Crash fast so misconfigured deployments surface immediately rather than
  // failing silently at runtime with a cryptic downstream error.
  throw new Error(`Invalid environment configuration:\n${formatted}`);
}

const env = parsed.data;

/**
 * Typed, validated configuration object. Import this instead of reading
 * process.env directly throughout the application.
 */
export const config = {
  server: {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    apiBaseUrl: env.API_BASE_URL,
    isProduction: env.NODE_ENV === "production",
    isDevelopment: env.NODE_ENV === "development",
    isTest: env.NODE_ENV === "test",
  },

  database: {
    url: env.DATABASE_URL,
  },

  redis: {
    url: env.REDIS_URL,
  },

  jwt: {
    secret: env.JWT_SECRET,
    accessExpiry: env.JWT_ACCESS_EXPIRY,
    refreshExpiry: env.JWT_REFRESH_EXPIRY,
  },

  encryption: {
    appEncryptionKey: env.APP_ENCRYPTION_KEY,
  },

  sms: {
    twilioAccountSid: env.TWILIO_ACCOUNT_SID,
    twilioAuthToken: env.TWILIO_AUTH_TOKEN,
    twilioFromNumber: env.TWILIO_FROM_NUMBER,
  },

  email: {
    sendgridApiKey: env.SENDGRID_API_KEY,
    sendgridFromEmail: env.SENDGRID_FROM_EMAIL,
  },

  otp: {
    length: env.OTP_LENGTH,
    expiryMinutes: env.OTP_EXPIRY_MINUTES,
    maxAttempts: env.OTP_MAX_ATTEMPTS,
  },

  rateLimit: {
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    maxRequests: env.RATE_LIMIT_MAX_REQUESTS,
    otpPerDestination: env.OTP_RATE_LIMIT_PER_DESTINATION,
    otpWindowMinutes: env.OTP_RATE_LIMIT_WINDOW_MINUTES,
  },
} as const;

export type Config = typeof config;
