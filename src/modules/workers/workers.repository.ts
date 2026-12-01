import type { Tables, TablesUpdate, VerificationStatus } from '@prolinker/shared';
import { z } from 'zod';

import { supabaseAdmin, supabasePublic, type DbClient } from '../../config/supabase';
import { AppError } from '../../lib/AppError';
import { toAppError } from '../../lib/dbError';

export type WorkerRow = Tables<'workers'>;
export type PublicWorkerRow = z.infer<typeof publicWorkerRowSchema>;

type ProfileFields = Pick<
  Tables<'profiles'>,
  'full_name' | 'email' | 'phone' | 'avatar_url' | 'city' | 'created_at'
>;
export type WorkerWithProfile = WorkerRow & { profile: ProfileFields | null };

const WORKER_WITH_PROFILE =
  '*, profile:profiles!workers_profile_id_fkey(full_name, email, phone, avatar_url, city, created_at)';

/** Runtime shape check for rows coming back from the search RPC / public view. */
const publicWorkerRowSchema = z.object({
  profile_id: z.string(),
  full_name: z.string().nullable(),
  avatar_url: z.string().nullable(),
  city: z.string().nullable(),
  skills: z.array(z.string()).nullable(),
  experience_years: z.number().nullable(),
  hourly_rate: z.number().nullable(),
  service_area: z.string().nullable(),
  bio: z.string().nullable(),
  is_available: z.boolean().nullable(),
  tevta_certified: z.boolean().nullable(),
  avg_rating: z.number().nullable(),
  total_jobs: z.number().nullable(),
  category_ids: z.array(z.string()).nullable(),
});

const searchResultSchema = z.object({
  total: z.number(),
  items: z.array(publicWorkerRowSchema),
});

export interface WorkerSearchParams {
  categoryId?: string | undefined;
  city?: string | undefined;
  minRating?: number | undefined;
  tevtaOnly?: boolean | undefined;
  availableOnly?: boolean | undefined;
  search?: string | undefined;
  limit: number;
  offset: number;
}

export const workersRepository = {
  /** Public directory search: one RPC round trip, approved + active workers only. */
  async search(params: WorkerSearchParams): Promise<{ total: number; items: PublicWorkerRow[] }> {
    const { data, error } = await supabasePublic.rpc('search_workers', {
      ...(params.categoryId ? { p_category_id: params.categoryId } : {}),
      ...(params.city ? { p_city: params.city } : {}),
      ...(params.minRating !== undefined ? { p_min_rating: params.minRating } : {}),
      p_tevta_only: params.tevtaOnly ?? false,
      p_available_only: params.availableOnly ?? false,
      ...(params.search ? { p_search: params.search } : {}),
      p_limit: params.limit,
      p_offset: params.offset,
    });
    if (error) throw toAppError(error, 'searching workers');
    const parsed = searchResultSchema.safeParse(data);
    if (!parsed.success) throw AppError.internal('Unexpected worker search result', parsed.error);
    return parsed.data;
  },

  async findPublicById(id: string): Promise<PublicWorkerRow | null> {
    const { data, error } = await supabasePublic
      .from('worker_public_profiles')
      .select('*')
      .eq('profile_id', id)
      .maybeSingle();
    if (error) throw toAppError(error, 'loading worker');
    if (!data) return null;
    return publicWorkerRowSchema.parse(data);
  },

  /** Worker's own row (RLS: only the owner or an admin can read it). */
  async findOwn(db: DbClient, userId: string): Promise<WorkerWithProfile | null> {
    const { data, error } = await db
      .from('workers')
      .select(WORKER_WITH_PROFILE)
      .eq('profile_id', userId)
      .maybeSingle();
    if (error) throw toAppError(error, 'loading worker profile');
    return data;
  },

  async findByIdAdmin(id: string): Promise<WorkerWithProfile | null> {
    const { data, error } = await supabaseAdmin
      .from('workers')
      .select(WORKER_WITH_PROFILE)
      .eq('profile_id', id)
      .maybeSingle();
    if (error) throw toAppError(error, 'loading worker');
    return data;
  },

  async categoryIds(db: DbClient, workerId: string): Promise<string[]> {
    const { data, error } = await db
      .from('worker_categories')
      .select('category_id')
      .eq('worker_id', workerId);
    if (error) throw toAppError(error, 'loading worker categories');
    return data.map((row) => row.category_id);
  },

  async servesCategory(workerId: string, categoryId: string): Promise<boolean> {
    const { count, error } = await supabaseAdmin
      .from('worker_categories')
      .select('worker_id', { head: true, count: 'exact' })
      .eq('worker_id', workerId)
      .eq('category_id', categoryId);
    if (error) throw toAppError(error, 'checking worker category');
    return (count ?? 0) > 0;
  },

  /** RLS + column GRANTs + guard trigger decide what a worker may change. */
  async updateOwn(db: DbClient, userId: string, patch: TablesUpdate<'workers'>): Promise<void> {
    if (Object.keys(patch).length === 0) return;
    const { error, count } = await db
      .from('workers')
      .update(patch, { count: 'exact' })
      .eq('profile_id', userId);
    if (error) throw toAppError(error, 'updating worker profile');
    if (count === 0) throw AppError.notFound('Worker profile');
  },

  /** Replace the worker's categories with `ids` (own rows only, via RLS). */
  async replaceCategories(db: DbClient, userId: string, ids: string[]): Promise<void> {
    const { error: deleteError } = await db
      .from('worker_categories')
      .delete()
      .eq('worker_id', userId)
      .not('category_id', 'in', `(${ids.join(',')})`);
    if (deleteError) throw toAppError(deleteError, 'updating worker categories');

    const { error: insertError } = await db.from('worker_categories').upsert(
      ids.map((categoryId) => ({ worker_id: userId, category_id: categoryId })),
      { onConflict: 'worker_id,category_id', ignoreDuplicates: true },
    );
    if (insertError) throw toAppError(insertError, 'updating worker categories');
  },

  async ensureWorkerRow(userId: string): Promise<void> {
    const { error } = await supabaseAdmin
      .from('workers')
      .upsert({ profile_id: userId }, { onConflict: 'profile_id', ignoreDuplicates: true });
    if (error) throw toAppError(error, 'creating worker profile');
  },

  async updateAdmin(id: string, patch: TablesUpdate<'workers'>): Promise<WorkerRow> {
    const { data, error } = await supabaseAdmin
      .from('workers')
      .update(patch)
      .eq('profile_id', id)
      .select('*')
      .maybeSingle();
    if (error) throw toAppError(error, 'updating worker');
    if (!data) throw AppError.notFound('Worker');
    return data;
  },

  async listForAdmin(params: {
    verificationStatus?: VerificationStatus | undefined;
    tevta?: boolean | undefined;
    from: number;
    to: number;
  }): Promise<{ rows: WorkerWithProfile[]; total: number }> {
    let query = supabaseAdmin
      .from('workers')
      .select(WORKER_WITH_PROFILE, { count: 'exact' })
      .order('created_at', { ascending: true }) // oldest first: a fair verification queue
      .range(params.from, params.to);
    if (params.verificationStatus)
      query = query.eq('verification_status', params.verificationStatus);
    if (params.tevta !== undefined) query = query.eq('tevta_certified', params.tevta);
    const { data, error, count } = await query;
    if (error) throw toAppError(error, 'listing workers');
    return { rows: data, total: count ?? 0 };
  },
};
