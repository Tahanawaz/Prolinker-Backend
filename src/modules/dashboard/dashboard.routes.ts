import { Router } from 'express';

import { sendSuccess } from '../../lib/apiResponse';
import { handler } from '../../lib/handler';
import { authenticate } from '../../middleware/authenticate';
import { getAuth } from '../../middleware/requireRole';
import { dashboardService } from './dashboard.service';

/** /dashboard: the signed-in user's home screen data, shaped by role. */
export const dashboardRouter = Router();

dashboardRouter.get(
  '/',
  authenticate,
  handler({}, async ({ req, res }) => {
    res.setHeader('Cache-Control', 'private, no-store');
    sendSuccess(res, await dashboardService.forUser(getAuth(req)));
  }),
);
