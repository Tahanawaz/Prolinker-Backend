import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@prolinker/shared';

import { env } from './env';

export type DbClient = SupabaseClient<Database>;

const serverAuthOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
} as const;

/**
 * Service-role client: BYPASSES RLS. Use only inside services for trusted,
 * server-authorised operations (admin actions, money movement, notifications).
 */
export const supabaseAdmin: DbClient = createClient<Database>(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  serverAuthOptions,
);

/**
 * Anonymous client for PUBLIC reads (categories, worker directory).
 * RLS applies with the `anon` role. Never used for sign-in (see createAuthClient).
 */
export const supabasePublic: DbClient = createClient<Database>(
  env.SUPABASE_URL,
  env.SUPABASE_ANON_KEY,
  serverAuthOptions,
);

/**
 * Per-request client acting as the end user, so Postgres RLS still applies.
 * Prefer this for user-scoped reads/writes (defence in depth).
 */
export function createUserClient(accessToken: string): DbClient {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    ...serverAuthOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/**
 * A FRESH client for each sign-up / sign-in / refresh.
 * SECURITY: GoTrue keeps the signed-in session in memory on the client
 * instance; sharing one instance across requests could leak one user's
 * session into another user's request. Never cache the result.
 */
export function createAuthClient(): DbClient {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, serverAuthOptions);
}
