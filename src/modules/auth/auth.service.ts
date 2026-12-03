import type {
  ChangePasswordInput,
  CurrentUser,
  ForgotPasswordInput,
  LoginInput,
  LoginResult,
  RegisterInput,
  RegisterResult,
  ResendCodeInput,
  TablesUpdate,
  UpdateProfileInput,
  VerifyEmailInput,
} from '@prolinker/shared';

import { AppError } from '../../lib/AppError';
import { logger } from '../../lib/logger';
import type { AuthContext } from '../../types/express';
import { authGateway, toAuthSession } from './auth.gateway';
import { toCurrentUser } from './auth.mapper';
import { authRepository } from './auth.repository';

function toProfilePatch(input: UpdateProfileInput): TablesUpdate<'profiles'> {
  const patch: TablesUpdate<'profiles'> = {};
  if (input.fullName !== undefined) patch.full_name = input.fullName;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.city !== undefined) patch.city = input.city;
  if (input.avatarUrl !== undefined) patch.avatar_url = input.avatarUrl;
  return patch;
}

/** Load the profile behind a fresh session and refuse disabled accounts. */
async function requireActiveProfile(userId: string, accessToken: string) {
  const profile = await authRepository.findProfileByIdAdmin(userId);
  if (!profile) {
    await authGateway.signOut(accessToken);
    throw AppError.unauthorized('Account not found');
  }
  if (!profile.is_active) {
    await authGateway.signOut(accessToken);
    throw new AppError(403, 'ACCOUNT_DISABLED', 'Your account has been deactivated');
  }
  return profile;
}

export const authService = {
  /**
   * Self-registration for customers and workers only. The role is validated
   * here AND clamped again by the `handle_new_user` DB trigger.
   */
  async register(input: RegisterInput): Promise<RegisterResult> {
    if (input.phone && (await authRepository.isPhoneTaken(input.phone))) {
      throw AppError.conflict('This phone number is already registered');
    }

    const { userId, session } = await authGateway.signUp({
      email: input.email,
      password: input.password,
      metadata: {
        full_name: input.fullName,
        role: input.role,
        city: input.city,
        ...(input.phone ? { phone: input.phone } : {}),
      },
    });

    // For an already-registered email (confirmation on) Supabase returns the
    // same shape as success; we mirror that so emails cannot be enumerated.
    return {
      userId,
      email: input.email,
      role: input.role,
      requiresEmailConfirmation: session === null,
      session: session ? toAuthSession(session) : null,
    };
  },

  /** Confirm the email with the emailed code and sign the user straight in. */
  async verifyEmail(input: VerifyEmailInput): Promise<LoginResult> {
    const { userId, session } = await authGateway.verifySignupCode(input.email, input.code);
    const profile = await requireActiveProfile(userId, session.access_token);
    return { session: toAuthSession(session), user: toCurrentUser(profile) };
  },

  async resendCode(input: ResendCodeInput): Promise<void> {
    await authGateway.resendSignupCode(input.email);
  },

  async login(input: LoginInput): Promise<LoginResult> {
    const { userId, session } = await authGateway.signIn(input.email, input.password);
    const profile = await requireActiveProfile(userId, session.access_token);
    return { session: toAuthSession(session), user: toCurrentUser(profile) };
  },

  async refresh(refreshToken: string): Promise<LoginResult> {
    const { userId, session } = await authGateway.refresh(refreshToken);
    const profile = await requireActiveProfile(userId, session.access_token);
    return { session: toAuthSession(session), user: toCurrentUser(profile) };
  },

  async logout(auth: AuthContext): Promise<void> {
    await authGateway.signOut(auth.accessToken);
  },

  /** Always succeeds from the caller's point of view (no account enumeration). */
  async forgotPassword(input: ForgotPasswordInput): Promise<void> {
    await authGateway.sendPasswordReset(input.email);
  },

  async changePassword(auth: AuthContext, input: ChangePasswordInput): Promise<void> {
    const profile = await authRepository.findProfileByIdAdmin(auth.userId);
    if (!profile?.email) throw AppError.badRequest('Password login is not set up for this account');

    // Re-authenticate with the current password before allowing the change.
    let verification: { session: { access_token: string } };
    try {
      verification = await authGateway.signIn(profile.email, input.currentPassword);
    } catch (error) {
      if (error instanceof AppError && error.code === 'INVALID_CREDENTIALS') {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
      }
      throw error;
    }
    // Discard the throwaway session created only to verify the password.
    await authGateway.signOut(verification.session.access_token);

    await authGateway.setPassword(auth.userId, input.newPassword);
    logger.info({ userId: auth.userId }, 'Password changed');
  },

  async getCurrentUser(auth: AuthContext): Promise<CurrentUser> {
    const profile = await authRepository.findProfileById(auth.db(), auth.userId);
    if (!profile) throw AppError.notFound('Profile');
    return toCurrentUser(profile);
  },

  async updateCurrentUser(auth: AuthContext, input: UpdateProfileInput): Promise<CurrentUser> {
    if (input.phone && (await authRepository.isPhoneTaken(input.phone, auth.userId))) {
      throw AppError.conflict('This phone number is already registered');
    }
    const profile = await authRepository.updateProfile(
      auth.db(),
      auth.userId,
      toProfilePatch(input),
    );
    return toCurrentUser(profile);
  },
};
