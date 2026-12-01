import type { BookingStatus, Tables, TablesInsert } from '@prolinker/shared';

import { supabaseAdmin, type DbClient } from '../../config/supabase';
import { toAppError } from '../../lib/dbError';

export type BookingRow = Tables<'bookings'> & {
  category: Pick<Tables<'categories'>, 'id' | 'name' | 'slug'> | null;
};
export type PartyRow = Pick<
  Tables<'profiles'>,
  'id' | 'full_name' | 'phone' | 'avatar_url' | 'city'
>;

const BOOKING_SELECT = '*, category:categories(id, name, slug)';

export interface BookingListFilter {
  customerId?: string | undefined;
  workerId?: string | undefined;
  status?: BookingStatus | undefined;
  from: number;
  to: number;
}

export const bookingsRepository = {
  /** Insert as the customer: RLS + column GRANTs decide what is allowed. */
  async insert(db: DbClient, row: TablesInsert<'bookings'>): Promise<BookingRow> {
    const { data, error } = await db.from('bookings').insert(row).select(BOOKING_SELECT).single();
    if (error) throw toAppError(error, 'creating booking');
    return data;
  },

  /** Runs with the caller's RLS client, so rows outside their scope never come back. */
  async list(
    db: DbClient,
    filter: BookingListFilter,
  ): Promise<{ rows: BookingRow[]; total: number }> {
    let query = db
      .from('bookings')
      .select(BOOKING_SELECT, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(filter.from, filter.to);
    if (filter.customerId) query = query.eq('customer_id', filter.customerId);
    if (filter.workerId) query = query.eq('worker_id', filter.workerId);
    if (filter.status) query = query.eq('status', filter.status);
    const { data, error, count } = await query;
    if (error) throw toAppError(error, 'listing bookings');
    return { rows: data, total: count ?? 0 };
  },

  async findById(db: DbClient, id: string): Promise<BookingRow | null> {
    const { data, error } = await db
      .from('bookings')
      .select(BOOKING_SELECT)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toAppError(error, 'loading booking');
    return data;
  },

  /**
   * Display details for booking participants. Called only with ids taken from
   * bookings the caller is already allowed to see (checked via RLS above).
   */
  async findParties(ids: string[]): Promise<PartyRow[]> {
    if (ids.length === 0) return [];
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, phone, avatar_url, city')
      .in('id', ids);
    if (error) throw toAppError(error, 'loading booking participants');
    return data;
  },

  /** Atomic, row-locked state change with actor authorisation in Postgres. */
  async transition(params: {
    bookingId: string;
    actorId: string;
    status: BookingStatus;
    quotedAmount?: number | undefined;
    finalAmount?: number | undefined;
    reason?: string | undefined;
  }): Promise<void> {
    const { error } = await supabaseAdmin.rpc('transition_booking', {
      p_booking_id: params.bookingId,
      p_actor_id: params.actorId,
      p_status: params.status,
      ...(params.quotedAmount !== undefined ? { p_quoted_amount: params.quotedAmount } : {}),
      ...(params.finalAmount !== undefined ? { p_final_amount: params.finalAmount } : {}),
      ...(params.reason !== undefined ? { p_reason: params.reason } : {}),
    });
    if (error) throw toAppError(error, 'updating booking status');
  },

  async statusCounts(userId: string, as: 'customer' | 'worker'): Promise<unknown> {
    const { data, error } = await supabaseAdmin.rpc('user_booking_stats', {
      p_user_id: userId,
      p_as: as,
    });
    if (error) throw toAppError(error, 'loading booking stats');
    return data;
  },
};
