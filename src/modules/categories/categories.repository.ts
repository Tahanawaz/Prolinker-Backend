import type { Tables, TablesInsert, TablesUpdate } from '@prolinker/shared';

import { supabaseAdmin, supabasePublic } from '../../config/supabase';
import { AppError } from '../../lib/AppError';
import { toAppError } from '../../lib/dbError';

export type CategoryRow = Tables<'categories'>;

export const categoriesRepository = {
  /** Public list (anon client, RLS returns active categories only). */
  async listActive(): Promise<CategoryRow[]> {
    const { data, error } = await supabasePublic
      .from('categories')
      .select('*')
      .eq('is_active', true)
      .order('sort_order')
      .order('name');
    if (error) throw toAppError(error, 'listing categories');
    return data;
  },

  async listAll(): Promise<CategoryRow[]> {
    const { data, error } = await supabaseAdmin
      .from('categories')
      .select('*')
      .order('sort_order')
      .order('name');
    if (error) throw toAppError(error, 'listing categories');
    return data;
  },

  /** How many of `ids` are existing, active categories. */
  async countActive(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const { count, error } = await supabaseAdmin
      .from('categories')
      .select('id', { head: true, count: 'exact' })
      .in('id', ids)
      .eq('is_active', true);
    if (error) throw toAppError(error, 'checking categories');
    return count ?? 0;
  },

  async create(row: TablesInsert<'categories'>): Promise<CategoryRow> {
    const { data, error } = await supabaseAdmin.from('categories').insert(row).select('*').single();
    if (error) throw toAppError(error, 'creating category');
    return data;
  },

  async update(id: string, patch: TablesUpdate<'categories'>): Promise<CategoryRow> {
    const { data, error } = await supabaseAdmin
      .from('categories')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw toAppError(error, 'updating category');
    if (!data) throw AppError.notFound('Category');
    return data;
  },
};
