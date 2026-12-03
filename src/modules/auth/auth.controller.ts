import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  refreshSessionSchema,
  registerSchema,
  resendCodeSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from '@prolinker/shared';

import { sendSuccess } from '../../lib/apiResponse';
import { handler } from '../../lib/handler';
import { getAuth } from '../../middleware/requireRole';
import { authService } from './auth.service';

export const authController = {
  register: handler({ body: registerSchema }, async ({ res, body }) => {
    sendSuccess(res, await authService.register(body), 201);
  }),

  verifyEmail: handler({ body: verifyEmailSchema }, async ({ res, body }) => {
    sendSuccess(res, await authService.verifyEmail(body));
  }),

  resendCode: handler({ body: resendCodeSchema }, async ({ res, body }) => {
    await authService.resendCode(body);
    sendSuccess(res, {
      message: 'If this email is awaiting verification, a new code has been sent.',
    });
  }),

  login: handler({ body: loginSchema }, async ({ res, body }) => {
    sendSuccess(res, await authService.login(body));
  }),

  refresh: handler({ body: refreshSessionSchema }, async ({ res, body }) => {
    sendSuccess(res, await authService.refresh(body.refreshToken));
  }),

  logout: handler({}, async ({ req, res }) => {
    await authService.logout(getAuth(req));
    sendSuccess(res, { loggedOut: true });
  }),

  forgotPassword: handler({ body: forgotPasswordSchema }, async ({ res, body }) => {
    await authService.forgotPassword(body);
    sendSuccess(res, {
      message: 'If an account exists for this email, a password reset link has been sent.',
    });
  }),

  changePassword: handler({ body: changePasswordSchema }, async ({ req, res, body }) => {
    await authService.changePassword(getAuth(req), body);
    sendSuccess(res, { passwordChanged: true });
  }),

  getMe: handler({}, async ({ req, res }) => {
    sendSuccess(res, await authService.getCurrentUser(getAuth(req)));
  }),

  updateMe: handler({ body: updateProfileSchema }, async ({ req, res, body }) => {
    sendSuccess(res, await authService.updateCurrentUser(getAuth(req), body));
  }),
};
