import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { AppError } from '../src/lib/AppError';
import { authGateway } from '../src/modules/auth/auth.gateway';
import { authRepository } from '../src/modules/auth/auth.repository';
import { errorCode, IDS, loginAs, profileRow, dataOf, messageOf } from './helpers';

vi.mock('../src/lib/audit', () => ({ recordAudit: vi.fn(() => Promise.resolve()) }));

const app = createApp();

const validRegistration = {
  fullName: 'Ali Raza',
  email: 'ALI@Example.com ',
  password: 'Str0ngPassw0rd',
  role: 'worker',
  city: 'Lahore',
  phone: '03001234567',
};

const fakeSession = {
  access_token: 'access',
  refresh_token: 'refresh',
  expires_at: 1_900_000_000,
  expires_in: 3600,
  token_type: 'bearer',
  user: {},
} as never;

describe('POST /auth/register', () => {
  it.each(['admin', 'super_admin'])('refuses self-registration as %s', async (role) => {
    const signUp = vi.spyOn(authGateway, 'signUp');
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ ...validRegistration, role });

    expect(res.status).toBe(422);
    expect(errorCode(res.body)).toBe('VALIDATION_ERROR');
    expect(signUp).not.toHaveBeenCalled();
  });

  it('rejects unexpected fields (no mass assignment)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ ...validRegistration, isActive: true, verificationStatus: 'approved' });
    expect(res.status).toBe(422);
  });

  it('enforces the password policy', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ ...validRegistration, password: 'password' });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('body.password');
  });

  it('registers a worker, normalising email and phone', async () => {
    vi.spyOn(authRepository, 'isPhoneTaken').mockResolvedValue(false);
    const signUp = vi
      .spyOn(authGateway, 'signUp')
      .mockResolvedValue({ userId: IDS.worker, isNewUser: true, session: null });

    const res = await request(app).post('/api/v1/auth/register').send(validRegistration);

    expect(res.status).toBe(201);
    expect(dataOf(res)).toMatchObject({
      userId: IDS.worker,
      email: 'ali@example.com',
      role: 'worker',
      requiresEmailConfirmation: true,
      session: null,
    });
    expect(signUp).toHaveBeenCalledWith({
      email: 'ali@example.com',
      password: 'Str0ngPassw0rd',
      metadata: { full_name: 'Ali Raza', role: 'worker', city: 'Lahore', phone: '+923001234567' },
    });
  });

  it('rejects a phone number that is already registered', async () => {
    vi.spyOn(authRepository, 'isPhoneTaken').mockResolvedValue(true);
    const signUp = vi.spyOn(authGateway, 'signUp');
    const res = await request(app).post('/api/v1/auth/register').send(validRegistration);
    expect(res.status).toBe(409);
    expect(signUp).not.toHaveBeenCalled();
  });
});

describe('POST /auth/login', () => {
  it('returns 401 for wrong credentials without revealing which part was wrong', async () => {
    vi.spyOn(authGateway, 'signIn').mockRejectedValue(
      new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'),
    );
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'a@b.co', password: 'nope' });
    expect(res.status).toBe(401);
    expect(messageOf(res)).toBe('Invalid email or password');
  });

  it('refuses deactivated accounts and revokes the new session', async () => {
    vi.spyOn(authGateway, 'signIn').mockResolvedValue({
      userId: IDS.customer,
      session: fakeSession,
    });
    vi.spyOn(authRepository, 'findProfileByIdAdmin').mockResolvedValue(
      profileRow({ is_active: false }),
    );
    const signOut = vi.spyOn(authGateway, 'signOut').mockResolvedValue();

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'a@b.co', password: 'Str0ngPassw0rd' });

    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe('ACCOUNT_DISABLED');
    expect(signOut).toHaveBeenCalledWith('access');
  });

  it('returns the session and the role stored in the database', async () => {
    vi.spyOn(authGateway, 'signIn').mockResolvedValue({ userId: IDS.admin, session: fakeSession });
    vi.spyOn(authRepository, 'findProfileByIdAdmin').mockResolvedValue(
      profileRow({ id: IDS.admin, role: 'admin' }),
    );

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'a@b.co', password: 'Str0ngPassw0rd' });

    expect(res.status).toBe(200);
    expect(dataOf(res).session).toEqual({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: 1_900_000_000,
      tokenType: 'bearer',
    });
    expect(dataOf(res).user).toMatchObject({ id: IDS.admin, role: 'admin' });
  });
});

describe('account endpoints', () => {
  it('forgot-password always answers the same way (no account enumeration)', async () => {
    vi.spyOn(authGateway, 'sendPasswordReset').mockResolvedValue();
    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nobody@example.com' });
    expect(res.status).toBe(200);
    expect(dataOf(res).message).toMatch(/if an account exists/i);
  });

  it('requires the current password before changing it', async () => {
    const auth = await loginAs('customer');
    vi.spyOn(authRepository, 'findProfileByIdAdmin').mockResolvedValue(profileRow());
    vi.spyOn(authGateway, 'signIn').mockRejectedValue(
      new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'),
    );
    const setPassword = vi.spyOn(authGateway, 'setPassword');

    const res = await request(app)
      .patch('/api/v1/auth/password')
      .set('Authorization', auth)
      .send({ currentPassword: 'Wrong1234', newPassword: 'N3wPassword!' });

    expect(res.status).toBe(401);
    expect(messageOf(res)).toBe('Current password is incorrect');
    expect(setPassword).not.toHaveBeenCalled();
  });

  it('cannot change role through PATCH /auth/me', async () => {
    const auth = await loginAs('customer');
    const res = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', auth)
      .send({ role: 'super_admin' });
    expect(res.status).toBe(422);
  });

  it('logout revokes the current session', async () => {
    const auth = await loginAs('worker');
    const signOut = vi.spyOn(authGateway, 'signOut').mockResolvedValue();
    const res = await request(app).post('/api/v1/auth/logout').set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(signOut).toHaveBeenCalledWith(auth.replace('Bearer ', ''));
  });
});
