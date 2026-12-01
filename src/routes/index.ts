import { Router } from 'express';

import { globalLimiter } from '../middleware/rateLimiters';
import { adminRouter } from '../modules/admin/admin.routes';
import { authRouter } from '../modules/auth/auth.routes';
import { bookingsRouter } from '../modules/bookings/bookings.routes';
import { categoriesRouter } from '../modules/categories/categories.routes';
import { dashboardRouter } from '../modules/dashboard/dashboard.routes';
import { healthRouter } from '../modules/health/health.routes';
import { workerSelfRouter, workersPublicRouter } from '../modules/workers/workers.routes';

/**
 * Mounted at /api/v1.
 *
 *   public     /health  /categories  /workers  /auth/{register,login,refresh,forgot-password}
 *   any user   /auth/{me,logout,password}  /dashboard  /bookings
 *   worker     /worker/*
 *   admin      /admin/*   (super_admin-only routes are marked inside)
 */
export function createApiRouter(): Router {
  const router = Router();

  // Health checks are polled by the platform, so they sit before the rate limiter.
  router.use('/health', healthRouter);

  router.use(globalLimiter);
  router.use('/auth', authRouter);
  router.use('/categories', categoriesRouter);
  router.use('/workers', workersPublicRouter);
  router.use('/worker', workerSelfRouter);
  router.use('/bookings', bookingsRouter);
  router.use('/dashboard', dashboardRouter);
  router.use('/admin', adminRouter);

  return router;
}
