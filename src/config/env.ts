import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

// Tests must never pick up a developer's real backend/.env (or its secrets).
if (process.env.NODE_ENV !== 'test') loadDotenv();

function firstSet(...values: (string | undefined)[]): string | undefined {
  return values.find((value) => value !== undefined && value.trim() !== '');
}

const csv = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  /**
   * Direct Postgres connection string (Supabase → Connect → Session pooler).
   * Used only by the migration / type-generation scripts, never by the API at
   * runtime (the API goes through Supabase with RLS).
   */
  DATABASE_URL: z
    .string()
    .optional()
    .transform((value) => (value === '' ? undefined : value))
    .refine(
      (value) => value === undefined || /^postgres(ql)?:\/\//.test(value),
      'must start with postgresql://',
    ),

  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SUPABASE_JWT_SECRET: z
    .string()
    .optional()
    .transform((value) => (value === '' ? undefined : value))
    .refine((value) => value === undefined || value.length >= 32, 'must be at least 32 chars'),

  CORS_ORIGINS: csv.pipe(z.array(z.url()).min(1, 'at least one origin is required')),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),

  /** Public web app URL: used for email confirmation and password-reset links. */
  APP_URL: z.url().default('http://localhost:5173'),

  RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  /** Per-IP attempts on login / register / forgot-password per 15 minutes. */
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),

  /** Verification-code attempts (verify + resend) per IP+email per 15 minutes. */
  OTP_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(8),

  /** How long a user's role/active flag is cached per instance (0 disables). */
  AUTH_CACHE_TTL_MS: z.coerce.number().int().min(0).max(300_000).default(30_000),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  // Accept Supabase's current key names and the legacy ones; an empty value
  // (e.g. `SUPABASE_SECRET_KEY=` left blank in .env) counts as "not set".
  const source = {
    ...process.env,
    SUPABASE_ANON_KEY: firstSet(
      process.env.SUPABASE_PUBLISHABLE_KEY,
      process.env.SUPABASE_ANON_KEY,
    ),
    SUPABASE_SERVICE_ROLE_KEY: firstSet(
      process.env.SUPABASE_SECRET_KEY,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
    ),
  };
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    // Print field names + reasons only, never values (they may be secrets).
    const aliases: Record<string, string> = {
      SUPABASE_SERVICE_ROLE_KEY: 'SUPABASE_SECRET_KEY (Supabase → Project Settings → API Keys)',
      SUPABASE_ANON_KEY: 'SUPABASE_PUBLISHABLE_KEY (Supabase → Project Settings → API Keys)',
    };
    const issues = parsed.error.issues
      .map((issue) => {
        const name = issue.path.join('.');
        return `  - ${aliases[name] ?? name}: ${issue.message}`;
      })
      .join('\n');
    console.error(`Invalid server environment configuration:\n${issues}`);
    process.exit(1);
  }
  return parsed.data;
}

export const env = loadEnv();
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
