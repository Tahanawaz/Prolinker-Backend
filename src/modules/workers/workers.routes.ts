import {
  documentUploadSchema,
  idParamsSchema,
  workerAvailabilitySchema,
  workerProfileSchema,
  workerSearchQuerySchema,
} from '@prolinker/shared';
import { Router } from 'express';

import { sendSuccess } from '../../lib/apiResponse';
import { handler } from '../../lib/handler';
import { authenticate } from '../../middleware/authenticate';
import { sensitiveLimiter } from '../../middleware/rateLimiters';
import { getAuth, requireRole } from '../../middleware/requireRole';
import { workersService } from './workers.service';

/** /workers: public directory (approved, active workers; no private fields). */
export const workersPublicRouter = Router();

workersPublicRouter.get(
  '/',
  handler({ query: workerSearchQuerySchema }, async ({ res, query }) => {
    sendSuccess(res, await workersService.search(query));
  }),
);

workersPublicRouter.get(
  '/:id',
  handler({ params: idParamsSchema }, async ({ res, params }) => {
    sendSuccess(res, await workersService.getPublic(params.id));
  }),
);

/** /worker: the signed-in worker's own account. */
export const workerSelfRouter = Router();

workerSelfRouter.use(authenticate, requireRole('worker'));

workerSelfRouter.get(
  '/profile',
  handler({}, async ({ req, res }) => {
    sendSuccess(res, await workersService.getOwn(getAuth(req)));
  }),
);

workerSelfRouter.patch(
  '/profile',
  handler({ body: workerProfileSchema }, async ({ req, res, body }) => {
    sendSuccess(res, await workersService.updateOwn(getAuth(req), body));
  }),
);

workerSelfRouter.patch(
  '/availability',
  handler({ body: workerAvailabilitySchema }, async ({ req, res, body }) => {
    sendSuccess(res, await workersService.setAvailability(getAuth(req), body.isAvailable));
  }),
);

workerSelfRouter.post(
  '/documents/upload-url',
  sensitiveLimiter,
  handler({ body: documentUploadSchema }, async ({ req, res, body }) => {
    sendSuccess(res, await workersService.createUploadTarget(getAuth(req), body), 201);
  }),
);
