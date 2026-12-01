import {
  BOOKING_STATUSES,
  isAdminRole,
  type Booking,
  type BookingListQuery,
  type BookingParty,
  type BookingStatus,
  type CreateBookingInput,
  type Paginated,
  type StatusCounts,
} from '@prolinker/shared';
import { z } from 'zod';

import { AppError } from '../../lib/AppError';
import { paginated, toRange } from '../../lib/pagination';
import type { AuthContext } from '../../types/express';
import { workersRepository } from '../workers/workers.repository';
import { bookingsRepository, type BookingRow, type PartyRow } from './bookings.repository';

const statusCountsSchema = z.partialRecord(z.enum(BOOKING_STATUSES), z.number());

function toParty(row: PartyRow | undefined): BookingParty | null {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    avatarUrl: row.avatar_url,
    city: row.city,
  };
}

function toBooking(row: BookingRow, parties: Map<string, PartyRow>): Booking {
  return {
    id: row.id,
    status: row.status,
    description: row.description,
    address: row.address,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    scheduledAt: row.scheduled_at,
    quotedAmount: row.quoted_amount,
    finalAmount: row.final_amount,
    cancelReason: row.cancel_reason,
    category: row.category,
    customer: toParty(parties.get(row.customer_id)),
    worker: toParty(parties.get(row.worker_id)),
    timeline: {
      createdAt: row.created_at,
      acceptedAt: row.accepted_at,
      rejectedAt: row.rejected_at,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      cancelledAt: row.cancelled_at,
    },
  };
}

async function withParties(rows: BookingRow[]): Promise<Booking[]> {
  const ids = [...new Set(rows.flatMap((row) => [row.customer_id, row.worker_id]))];
  const parties = new Map((await bookingsRepository.findParties(ids)).map((p) => [p.id, p]));
  return rows.map((row) => toBooking(row, parties));
}

/** Scope a booking query to what the caller is meant to see (RLS enforces it again). */
function scopeFor(auth: AuthContext): { customerId?: string; workerId?: string } {
  if (auth.role === 'customer') return { customerId: auth.userId };
  if (auth.role === 'worker') return { workerId: auth.userId };
  return {}; // admins: everything
}

export const bookingsService = {
  async create(auth: AuthContext, input: CreateBookingInput): Promise<Booking> {
    if (!(await workersRepository.servesCategory(input.workerId, input.categoryId))) {
      throw AppError.validation({ categoryId: ['This worker does not offer that service'] });
    }

    let row: BookingRow;
    try {
      row = await bookingsRepository.insert(auth.db(), {
        customer_id: auth.userId,
        worker_id: input.workerId,
        category_id: input.categoryId,
        description: input.description,
        address: input.address,
        city: input.city ?? null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        scheduled_at: input.scheduledAt,
      });
    } catch (error) {
      // RLS rejects bookings for unverified / offline / deactivated workers.
      if (error instanceof AppError && error.statusCode === 403) {
        throw new AppError(
          409,
          'WORKER_UNAVAILABLE',
          'This worker is not available for booking right now',
        );
      }
      throw error;
    }
    const [booking] = await withParties([row]);
    if (!booking) throw AppError.internal('Booking was not returned after insert');
    return booking;
  },

  async list(auth: AuthContext, query: BookingListQuery): Promise<Paginated<Booking>> {
    const { from, to } = toRange(query.page, query.pageSize);
    const { rows, total } = await bookingsRepository.list(auth.db(), {
      ...scopeFor(auth),
      status: query.status,
      from,
      to,
    });
    return paginated(await withParties(rows), total, query.page, query.pageSize);
  },

  async get(auth: AuthContext, id: string): Promise<Booking> {
    const row = await bookingsRepository.findById(auth.db(), id);
    // Not found and not yours look the same: no existence leak.
    if (!row) throw AppError.notFound('Booking');
    const [booking] = await withParties([row]);
    if (!booking) throw AppError.notFound('Booking');
    return booking;
  },

  async transition(
    auth: AuthContext,
    id: string,
    status: BookingStatus,
    extra: {
      quotedAmount?: number | undefined;
      finalAmount?: number | undefined;
      reason?: string | undefined;
    } = {},
  ): Promise<Booking> {
    // Visibility check first (RLS), so strangers get 404 rather than 403.
    await this.get(auth, id);
    await bookingsRepository.transition({ bookingId: id, actorId: auth.userId, status, ...extra });
    return this.get(auth, id);
  },

  async statusCounts(auth: AuthContext): Promise<StatusCounts> {
    if (isAdminRole(auth.role)) return {};
    const raw = await bookingsRepository.statusCounts(
      auth.userId,
      auth.role === 'worker' ? 'worker' : 'customer',
    );
    const parsed = statusCountsSchema.safeParse(raw);
    return parsed.success ? parsed.data : {};
  },
};
