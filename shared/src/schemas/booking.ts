import { z } from 'zod';

import { BOOKING_STATUSES } from '../enums';
import {
  amountSchema,
  citySchema,
  paginationQuerySchema,
  reasonSchema,
  uuidSchema,
} from './common';

const MAX_DAYS_AHEAD = 90;

export const createBookingSchema = z.strictObject({
  workerId: uuidSchema,
  categoryId: uuidSchema,
  description: z.string().trim().min(10).max(2000),
  address: z.string().trim().min(5).max(300),
  city: citySchema.optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  scheduledAt: z.iso
    .datetime({ offset: true })
    .refine((value) => new Date(value).getTime() > Date.now(), 'Choose a time in the future')
    .refine(
      (value) => new Date(value).getTime() < Date.now() + MAX_DAYS_AHEAD * 86_400_000,
      `Bookings can be made up to ${MAX_DAYS_AHEAD} days ahead`,
    ),
});
export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export const bookingListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(BOOKING_STATUSES).optional(),
});
export type BookingListQuery = z.infer<typeof bookingListQuerySchema>;

export const acceptBookingSchema = z.strictObject({ quotedAmount: amountSchema.optional() });
export type AcceptBookingInput = z.infer<typeof acceptBookingSchema>;

export const completeBookingSchema = z.strictObject({ finalAmount: amountSchema });
export type CompleteBookingInput = z.infer<typeof completeBookingSchema>;

export const reasonBodySchema = z.strictObject({ reason: reasonSchema.optional() });
export type ReasonBodyInput = z.infer<typeof reasonBodySchema>;
