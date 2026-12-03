import type { AuthSession } from '@prolinker/shared';
import { isAuthError, type AuthError, type Session } from '@supabase/supabase-js';

import { env } from '../../config/env';
import { createAuthClient, supabaseAdmin } from '../../config/supabase';
import { AppError } from '../../lib/AppError';
import { logger } from '../../lib/logger';

/**
 * Thin adapter over Supabase Auth. Everything identity-provider specific lives
 * here, so services stay provider-agnostic and tests can stub one object.
 */

const BANNED_FOREVER = '876000h'; // ~100 years

export function toAuthSession(session: Session): AuthSession {
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at ?? Math.floor(Date.now() / 1000) + session.expires_in,
    tokenType: 'bearer',
  };
}

/** Map Supabase Auth errors to safe, stable API errors (no provider details leak). */
export function toAuthAppError(error: AuthError, context: string): AppError {
  switch (error.code) {
    case 'invalid_credentials':
      return new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    case 'email_not_confirmed':
      return new AppError(403, 'EMAIL_NOT_CONFIRMED', 'Please confirm your email address first');
    case 'user_banned':
      return new AppError(403, 'ACCOUNT_DISABLED', 'Your account has been deactivated');
    case 'user_already_exists':
    case 'email_exists':
      return AppError.conflict('An account with this email already exists');
    case 'weak_password':
      return AppError.validation({ password: ['Password is too weak'] });
    case 'refresh_token_not_found':
    case 'refresh_token_already_used':
    case 'session_not_found':
    case 'session_expired':
      return AppError.unauthorized('Session expired, please log in again');
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return new AppError(429, 'RATE_LIMITED', 'Too many attempts, please try again later');
    default:
      logger.warn({ code: error.code, status: error.status, context }, 'Unhandled auth error');
      return error.status && error.status >= 500
        ? AppError.serviceUnavailable('Authentication service unavailable')
        : AppError.badRequest('Authentication request failed');
  }
}

function fail(error: unknown, context: string): never {
  if (isAuthError(error)) throw toAuthAppError(error, context);
  throw AppError.internal(`Auth error during ${context}`, error);
}

export interface SignUpParams {
  email: string;
  password: string;
  metadata: { full_name: string; role: string; city: string; phone?: string };
}

export const authGateway = {
  async signUp(
    params: SignUpParams,
  ): Promise<{ userId: string; isNewUser: boolean; session: Session | null }> {
    const { data, error } = await createAuthClient().auth.signUp({
      email: params.email,
      password: params.password,
      options: { data: params.metadata, emailRedirectTo: `${env.APP_URL}/login?confirmed=1` },
    });
    if (error) fail(error, 'sign-up');
    if (!data.user) throw AppError.internal('Sign-up returned no user');
    // With email confirmation on, Supabase returns an obfuscated user (no
    // identities) for an existing email instead of an error: anti-enumeration.
    const isNewUser = (data.user.identities?.length ?? 0) > 0;
    return { userId: data.user.id, isNewUser, session: data.session };
  },

  /** Confirm a sign-up with the code emailed to the user; returns a signed-in session. */
  async verifySignupCode(
    email: string,
    code: string,
  ): Promise<{ userId: string; session: Session }> {
    const { data, error } = await createAuthClient().auth.verifyOtp({
      email,
      token: code,
      type: 'email',
    });
    if (error) {
      if (error.code === 'otp_expired' || error.status === 403 || error.status === 400) {
        throw AppError.badRequest('Invalid or expired verification code');
      }
      fail(error, 'verify-code');
    }
    if (!data.user || !data.session)
      throw AppError.badRequest('Invalid or expired verification code');
    return { userId: data.user.id, session: data.session };
  },

  async resendSignupCode(email: string): Promise<void> {
    const { error } = await createAuthClient().auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: `${env.APP_URL}/login?confirmed=1` },
    });
    // Never reveal whether the email exists: log and carry on (rate limits still surface).
    if (error) {
      if (error.code === 'over_request_rate_limit' || error.code === 'over_email_send_rate_limit') {
        throw toAuthAppError(error, 'resend-code');
      }
      logger.warn({ code: error.code }, 'Verification code not resent');
    }
  },

  async signIn(email: string, password: string): Promise<{ userId: string; session: Session }> {
    const { data, error } = await createAuthClient().auth.signInWithPassword({ email, password });
    if (error) fail(error, 'sign-in');
    return { userId: data.user.id, session: data.session };
  },

  async refresh(refreshToken: string): Promise<{ userId: string; session: Session }> {
    const { data, error } = await createAuthClient().auth.refreshSession({
      refresh_token: refreshToken,
    });
    if (error) fail(error, 'refresh');
    if (!data.session || !data.user)
      throw AppError.unauthorized('Session expired, please log in again');
    return { userId: data.user.id, session: data.session };
  },

  /** Revoke the session behind this access token (and its refresh token). */
  async signOut(accessToken: string): Promise<void> {
    const { error } = await supabaseAdmin.auth.admin.signOut(accessToken, 'local');
    if (error) logger.warn({ code: error.code }, 'Sign-out failed (token may already be invalid)');
  },

  async sendPasswordReset(email: string): Promise<void> {
    const { error } = await createAuthClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${env.APP_URL}/reset-password`,
    });
    // Never reveal whether the email exists: log and carry on.
    if (error) logger.warn({ code: error.code }, 'Password reset email not sent');
  },

  async setPassword(userId: string, password: string): Promise<void> {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });
    if (error) fail(error, 'set-password');
  },

  async createConfirmedUser(params: {
    email: string;
    password: string;
    fullName: string;
  }): Promise<string> {
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: params.email,
      password: params.password,
      email_confirm: true,
      user_metadata: { full_name: params.fullName },
    });
    if (error) fail(error, 'create-user');
    return data.user.id;
  },

  async deleteUser(userId: string): Promise<void> {
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) logger.error({ code: error.code, userId }, 'Failed to delete auth user');
  },

  /** Block (or unblock) sign-in and token refresh for a user at the provider level. */
  async setBanned(userId: string, banned: boolean): Promise<void> {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      ban_duration: banned ? BANNED_FOREVER : 'none',
    });
    if (error) fail(error, 'ban-user');
  },
};
