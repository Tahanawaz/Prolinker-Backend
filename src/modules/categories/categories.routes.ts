import { Router } from 'express';

import { sendSuccess } from '../../lib/apiResponse';
import { handler } from '../../lib/handler';
import { categoriesService } from './categories.service';

/** /categories: public catalogue. Admin CRUD lives under /admin/categories. */
export const categoriesRouter = Router();

categoriesRouter.get(
  '/',
  handler({}, async ({ res }) => {
    // Rarely changes: let browsers/CDNs cache briefly.
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    sendSuccess(res, await categoriesService.listPublic());
  }),
);
