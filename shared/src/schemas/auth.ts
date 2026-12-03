import { z } from 'zod';

import { SIGNUP_ROLES } from '../enums';
import { citySchema, personNameSchema, pkPhoneSchema } from './common';

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password is too long')
  .regex(/[a-z]/, 'Include a lowercase letter')
  .regex(/[A-Z]/, 'Include an uppercase letter')
  .regex(/\d/, 'Include a number');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address'));

export const loginSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(72),
});
export type LoginInput = z.infer<typeof loginSchema>;

/**
 * API registration payload. `role` is restricted to customer | worker:
 * admins are created only by a super admin, super admins only by script.
 * strictObject rejects any extra field (e.g. `isActive`, `verificationStatus`).
 */
export const registerSchema = z.strictObject({
  fullName: personNameSchema,
  email: emailSchema,
  password: passwordSchema,
  role: z.enum(SIGNUP_ROLES),
  city: citySchema,
  phone: pkPhoneSchema.optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

/** Client-side signup form (adds confirmation + terms on top of the API payload). */
export const signupSchema = registerSchema
  .extend({
    confirmPassword: z.string(),
    acceptTerms: z.literal(true, { error: 'You must accept the terms' }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    error: 'Passwords do not match',
  });
export type SignupInput = z.infer<typeof signupSchema>;

export const refreshSessionSchema = z.strictObject({
  refreshToken: z.string().min(10).max(2048),
});
export type RefreshSessionInput = z.infer<typeof refreshSessionSchema>;

/** Email verification code (Supabase OTP; 6 digits by default, up to 10 allowed). */
export const verifyEmailSchema = z.strictObject({
  email: emailSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6,10}$/, 'Enter the numeric code from your email'),
});
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const resendCodeSchema = z.strictObject({ email: emailSchema });
export type ResendCodeInput = z.infer<typeof resendCodeSchema>;

export const forgotPasswordSchema = z.strictObject({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const changePasswordSchema = z
  .strictObject({
    currentPassword: z.string().min(1).max(72),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ['newPassword'],
    error: 'New password must be different from the current one',
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** Fields a user may change on their own profile (role / is_active are server-only). */
export const updateProfileSchema = z
  .strictObject({
    fullName: personNameSchema,
    phone: pkPhoneSchema.nullable(),
    city: citySchema.nullable(),
    avatarUrl: z
      .url({ protocol: /^https$/ })
      .max(500)
      .nullable(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { error: 'Nothing to update' });
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
