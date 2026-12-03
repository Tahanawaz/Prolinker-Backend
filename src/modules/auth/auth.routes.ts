import { Router } from 'express';

import { authenticate } from '../../middleware/authenticate';
import { authLimiter, otpLimiter, refreshLimiter } from '../../middleware/rateLimiters';
import { authController } from './auth.controller';

/**
 * /auth: identity endpoints. Credential endpoints are brute-force limited
 * per IP; Supabase Auth rate limits apply as a second layer.
 */
export const authRouter = Router();

// Public
authRouter.post('/register', authLimiter, authController.register);
authRouter.post('/verify-email', authLimiter, otpLimiter, authController.verifyEmail);
authRouter.post('/resend-code', authLimiter, otpLimiter, authController.resendCode);
authRouter.post('/login', authLimiter, authController.login);
authRouter.post('/forgot-password', authLimiter, authController.forgotPassword);
authRouter.post('/refresh', refreshLimiter, authController.refresh);

// Authenticated
authRouter.post('/logout', authenticate, authController.logout);
authRouter.patch('/password', authLimiter, authenticate, authController.changePassword);
authRouter.get('/me', authenticate, authController.getMe);
authRouter.patch('/me', authenticate, authController.updateMe);
