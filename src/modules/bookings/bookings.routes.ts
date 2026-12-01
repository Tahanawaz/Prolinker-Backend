import {
  acceptBookingSchema,
  bookingListQuerySchema,
  completeBookingSchema,
  createBookingSchema,
  idParamsSchema,
  reasonBodySchema,
} from '@prolinker/shared';
import { Router } from 'express';

import { sendSuccess } from '../../lib/apiResponse';
import { handler } from '../../lib/handler';
import { authenticate } from '../../middleware/authenticate';
import { getAuth, requireRole } from '../../middleware/requireRole';
import { bookingsService } from './bookings.service';

/**
 * /bookings: one resource, three views.
 *  customer → own bookings · worker → bookings assigned to them · admins → all.
 * Scoping is enforced by the service AND by Postgres RLS.
 */
export const bookingsRouter = Router();

bookingsRouter.use(authenticate);

bookingsRouter.post(
  '/',
  requireRole('customer'),
  handler({ body: createBookingSchema }, async ({ req, res, body }) => {
    sendSuccess(res, await bookingsService.create(getAuth(req), body), 201);
  }),
);

bookingsRouter.get(
  '/',
  handler({ query: bookingListQuerySchema }, async ({ req, res, query }) => {
    sendSuccess(res, await bookingsService.list(getAuth(req), query));
  }),
);

bookingsRouter.get(
  '/:id',
  handler({ params: idParamsSchema }, async ({ req, res, params }) => {
    sendSuccess(res, await bookingsService.get(getAuth(req), params.id));
  }),
);

// ---- Worker actions --------------------------------------------------------
bookingsRouter.post(
  '/:id/accept',
  requireRole('worker'),
  handler(
    { params: idParamsSchema, body: acceptBookingSchema },
    async ({ req, res, params, body }) => {
      sendSuccess(
        res,
        await bookingsService.transition(getAuth(req), params.id, 'accepted', {
          quotedAmount: body.quotedAmount,
        }),
      );
    },
  ),
);

bookingsRouter.post(
  '/:id/reject',
  requireRole('worker'),
  handler(
    { params: idParamsSchema, body: reasonBodySchema },
    async ({ req, res, params, body }) => {
      sendSuccess(
        res,
        await bookingsService.transition(getAuth(req), params.id, 'rejected', {
          reason: body.reason,
        }),
      );
    },
  ),
);

bookingsRouter.post(
  '/:id/start',
  requireRole('worker'),
  handler({ params: idParamsSchema }, async ({ req, res, params }) => {
    sendSuccess(res, await bookingsService.transition(getAuth(req), params.id, 'in_progress'));
  }),
);

bookingsRouter.post(
  '/:id/complete',
  requireRole('worker'),
  handler(
    { params: idParamsSchema, body: completeBookingSchema },
    async ({ req, res, params, body }) => {
      sendSuccess(
        res,
        await bookingsService.transition(getAuth(req), params.id, 'completed', {
          finalAmount: body.finalAmount,
        }),
      );
    },
  ),
);

// ---- Customer / admin action ------------------------------------------------
bookingsRouter.post(
  '/:id/cancel',
  requireRole('customer', 'admin', 'super_admin'),
  handler(
    { params: idParamsSchema, body: reasonBodySchema },
    async ({ req, res, params, body }) => {
      sendSuccess(
        res,
        await bookingsService.transition(getAuth(req), params.id, 'cancelled', {
          reason: body.reason,
        }),
      );
    },
  ),
);
