import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { createOtpLimiter } from '../src/middleware/rateLimiters';
import { authGateway } from '../src/modules/auth/auth.gateway';
import { AppError } from '../src/lib/AppError';
import { authRepository } from '../src/modules/auth/auth.repository';
import { dataOf, errorCode, IDS, profileRow } from './helpers';

const app = createApp();
const session = {
  access_token: 'access',
  refresh_token: 'refresh',
  expires_at: 1_900_000_000,
  expires_in: 3600,
  token_type: 'bearer',
  user: {},
} as never;

describe('POST /auth/verify-email', () => {
  it.each(['12345', 'abcdef', '', '1234567890123'])('rejects malformed code %j', async (code) => {
    const verify = vi.spyOn(authGateway, 'verifySignupCode');
    const res = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'a@example.com', code });
    expect(res.status).toBe(422);
    expect(verify).not.toHaveBeenCalled();
  });

  it('rejects unexpected fields', async () => {
    const res = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'a@example.com', code: '123456', role: 'admin' });
    expect(res.status).toBe(422);
  });

  it('verifies a valid code and returns a signed-in session', async () => {
    const verify = vi
      .spyOn(authGateway, 'verifySignupCode')
      .mockResolvedValue({ userId: IDS.customer, session });
    vi.spyOn(authRepository, 'findProfileByIdAdmin').mockResolvedValue(profileRow());

    const res = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: ' User@Example.com ', code: '123456' });

    expect(res.status).toBe(200);
    expect(verify).toHaveBeenCalledWith('user@example.com', '123456');
    expect(dataOf(res)).toMatchObject({
      session: { accessToken: 'access', refreshToken: 'refresh' },
      user: { id: IDS.customer },
    });
  });

  it('returns a safe error for a wrong or expired code', async () => {
    vi.spyOn(authGateway, 'verifySignupCode').mockRejectedValue(
      AppError.badRequest('Invalid or expired verification code'),
    );
    const res = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'a@example.com', code: '000000' });
    expect(res.status).toBe(400);
    expect(errorCode(res.body)).toBe('BAD_REQUEST');
  });

  it('refuses to sign in a deactivated account even with a valid code', async () => {
    vi.spyOn(authGateway, 'verifySignupCode').mockResolvedValue({ userId: IDS.customer, session });
    vi.spyOn(authRepository, 'findProfileByIdAdmin').mockResolvedValue(
      profileRow({ is_active: false }),
    );
    vi.spyOn(authGateway, 'signOut').mockResolvedValue();
    const res = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'a@example.com', code: '123456' });
    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe('ACCOUNT_DISABLED');
  });
});

describe('POST /auth/resend-code', () => {
  it('always answers with the same message (no account enumeration)', async () => {
    const resend = vi.spyOn(authGateway, 'resendSignupCode').mockResolvedValue();
    const res = await request(app)
      .post('/api/v1/auth/resend-code')
      .send({ email: 'nobody@example.com' });
    expect(res.status).toBe(200);
    expect(resend).toHaveBeenCalledWith('nobody@example.com');
  });

  it('rejects an invalid email', async () => {
    const res = await request(app).post('/api/v1/auth/resend-code').send({ email: 'nope' });
    expect(res.status).toBe(422);
  });
});

describe('OTP rate limiter', () => {
  const limited = express();
  limited.use(express.json());
  limited.post('/otp', createOtpLimiter(3), (_req, res) => {
    res.json({ ok: true });
  });

  it('limits attempts per IP + email, independently for other mailboxes', async () => {
    for (let i = 0; i < 3; i++) {
      const ok = await request(limited).post('/otp').send({ email: 'victim@example.com' });
      expect(ok.status).toBe(200);
    }
    const blocked = await request(limited).post('/otp').send({ email: 'Victim@Example.com ' });
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked.body)).toBe('RATE_LIMITED');

    const other = await request(limited).post('/otp').send({ email: 'other@example.com' });
    expect(other.status).toBe(200);
  });
});
