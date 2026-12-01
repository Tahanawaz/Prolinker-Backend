import type { Tables, TablesUpdate } from '@prolinker/shared';

import { supabaseAdmin, type DbClient } from '../../config/supabase';
import { AppError } from '../../lib/AppError';
import { toAppError } from '../../lib/dbError';

export type ProfileRow = Tables<'profiles'>;
export type AuthProfile = Pick<ProfileRow, 'id' | 'role' | 'is_active'>;

export const authRepository = {
  /** Minimal lookup used by the auth middleware (service role, cached by caller). */
  async findAuthProfile(userId: string): Promise<AuthProfile | null> {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, role, is_active')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw toAppError(error, 'loading auth profile');
    return data;
  },

  /** Trusted lookup (service role) used during login/refresh before a user client exists. */
  async findProfileByIdAdmin(userId: string): Promise<ProfileRow | null> {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw toAppError(error, 'loading profile');
    return data;
  },

  async findProfileById(db: DbClient, userId: string): Promise<ProfileRow | null> {
    const { data, error } = await db.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error) throw toAppError(error, 'loading profile');
    return data;
  },

  async isPhoneTaken(phone: string, exceptUserId?: string): Promise<boolean> {
    let query = supabaseAdmin
      .from('profiles')
      .select('id', { head: true, count: 'exact' })
      .eq('phone', phone);
    if (exceptUserId) query = query.neq('id', exceptUserId);
    const { count, error } = await query;
    if (error) throw toAppError(error, 'checking phone');
    return (count ?? 0) > 0;
  },

  /** Runs with the user's RLS client: column GRANTs limit what can change. */
  async updateProfile(
    db: DbClient,
    userId: string,
    patch: TablesUpdate<'profiles'>,
  ): Promise<ProfileRow> {
    const { data, error } = await db
      .from('profiles')
      .update(patch)
      .eq('id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw toAppError(error, 'updating profile');
    if (!data) throw AppError.notFound('Profile');
    return data;
  },
};
