import type { AssignableRole, Tables, TablesUpdate, UserRole } from '@prolinker/shared';

import { supabaseAdmin } from '../../config/supabase';
import { AppError } from '../../lib/AppError';
import { toAppError } from '../../lib/dbError';
import { toIlikeTerm } from '../../lib/pagination';

export type ProfileRow = Tables<'profiles'>;
export type SettingsRow = Tables<'platform_settings'>;
export type AuditLogRow = Tables<'audit_logs'>;

/** Admin data access. Service-role client: callers MUST have checked permissions. */
export const adminRepository = {
  async stats(): Promise<unknown> {
    const { data, error } = await supabaseAdmin.rpc('admin_dashboard_stats');
    if (error) throw toAppError(error, 'loading dashboard stats');
    return data;
  },

  async listUsers(params: {
    role?: UserRole | undefined;
    isActive?: boolean | undefined;
    q?: string | undefined;
    from: number;
    to: number;
  }): Promise<{ rows: ProfileRow[]; total: number }> {
    let query = supabaseAdmin
      .from('profiles')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(params.from, params.to);
    if (params.role) query = query.eq('role', params.role);
    if (params.isActive !== undefined) query = query.eq('is_active', params.isActive);
    if (params.q) {
      const term = toIlikeTerm(params.q);
      if (term)
        query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`);
    }
    const { data, error, count } = await query;
    if (error) throw toAppError(error, 'listing users');
    return { rows: data, total: count ?? 0 };
  },

  async findUser(id: string): Promise<ProfileRow | null> {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw toAppError(error, 'loading user');
    return data;
  },

  async updateUser(id: string, patch: TablesUpdate<'profiles'>): Promise<ProfileRow> {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw toAppError(error, 'updating user');
    if (!data) throw AppError.notFound('User');
    return data;
  },

  async setRole(id: string, role: AssignableRole): Promise<ProfileRow> {
    return this.updateUser(id, { role });
  },

  async notify(
    userId: string,
    notification: {
      title: string;
      body: string;
      type: 'verification' | 'system';
      data?: Record<string, string>;
    },
  ): Promise<void> {
    const { error } = await supabaseAdmin.from('notifications').insert({
      user_id: userId,
      title: notification.title,
      body: notification.body,
      type: notification.type,
      data: notification.data ?? {},
    });
    if (error) throw toAppError(error, 'creating notification');
  },

  async getSettings(): Promise<SettingsRow> {
    const { data, error } = await supabaseAdmin
      .from('platform_settings')
      .select('*')
      .eq('id', true)
      .single();
    if (error) throw toAppError(error, 'loading settings');
    return data;
  },

  async updateSettings(patch: TablesUpdate<'platform_settings'>): Promise<SettingsRow> {
    const { data, error } = await supabaseAdmin
      .from('platform_settings')
      .update(patch)
      .eq('id', true)
      .select('*')
      .single();
    if (error) throw toAppError(error, 'updating settings');
    return data;
  },

  async listAuditLogs(params: {
    action?: string | undefined;
    from: number;
    to: number;
  }): Promise<{ rows: AuditLogRow[]; total: number }> {
    let query = supabaseAdmin
      .from('audit_logs')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(params.from, params.to);
    if (params.action) query = query.eq('action', params.action);
    const { data, error, count } = await query;
    if (error) throw toAppError(error, 'listing audit logs');
    return { rows: data, total: count ?? 0 };
  },
};
