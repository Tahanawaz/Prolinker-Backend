import { ERROR_CODES, type ApiFailure } from '@prolinker/shared';
import type { RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';

import { env } from '../config/env';
import { requestIdOf } from '../lib/requestId';

const onLimitReached: Options['handler'] = (req, res, _next, options) => {
  const requestId = requestIdOf(req);
  const body: ApiFailure = {
    success: false,
    data: null,
    error: {
      code: ERROR_CODES.RATE_LIMITED,
      message: 'Too many requests, please try again later',
      ...(requestId ? { requestId } : {}),
    },
  };
  res.status(options.statusCode).json(body);
};

/**
 * NOTE (scaling): the default store is in-memory, i.e. per instance. When
 * running more than one API instance, plug in a shared store
 * (e.g. `rate-limit-redis`) via the `store` option here.
 */
function createLimiter(windowMs: number, limit: number): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: onLimitReached,
  });
}

/** Baseline limit for every API route. */
export const globalLimiter = createLimiter(env.RATE_LIMIT_WINDOW_MS, env.RATE_LIMIT_MAX);

/** Stricter limit for abuse-prone endpoints (uploads, OTP, AI). */
export const sensitiveLimiter = createLimiter(15 * 60 * 1000, 20);

/**
 * Brute-force protection for credential endpoints (login, register,
 * forgot-password). Supabase Auth applies its own limits as a second layer.
 */
export const authLimiter = createLimiter(15 * 60 * 1000, env.AUTH_RATE_LIMIT_MAX);

/**
 * Verification-code endpoints: keyed by IP *and* target email, so a 6-digit
 * code cannot be brute-forced by rotating IPs against one mailbox, nor can
 * one IP lock out everybody else's mailboxes.
 */
export function createOtpLimiter(limit: number): RequestHandler {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: onLimitReached,
    keyGenerator: (req) => {
      const body: unknown = req.body;
      const email =
        typeof body === 'object' &&
        body !== null &&
        'email' in body &&
        typeof body.email === 'string'
          ? body.email.trim().toLowerCase().slice(0, 254)
          : '';
      return `${ipKeyGenerator(req.ip ?? '')}|${email}`;
    },
  });
}
export const otpLimiter = createOtpLimiter(env.OTP_RATE_LIMIT_MAX);

/** Token refresh happens routinely, so it gets a roomier budget. */
export const refreshLimiter = createLimiter(15 * 60 * 1000, 60);
