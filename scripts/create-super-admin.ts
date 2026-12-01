/**
 * Bootstrap (or re-assert) the platform owner account.
 *
 *   SUPER_ADMIN_EMAIL=owner@example.com \
 *   SUPER_ADMIN_PASSWORD='a-long-unique-passphrase' \
 *   SUPER_ADMIN_NAME='Platform Owner' \
 *   npm run create:super-admin
 *
 * - Idempotent: if the email already exists, that user is promoted.
 * - super_admin can never be granted through the API; this script (run by
 *   someone with the service-role key) is the only way.
 * - Credentials come from the environment only; nothing is hard-coded or logged.
 */
import { z } from 'zod';

import { supabaseAdmin } from '../src/config/supabase';

const input = z
  .object({
    SUPER_ADMIN_EMAIL: z.email({ error: 'SUPER_ADMIN_EMAIL must be a valid email' }),
    SUPER_ADMIN_PASSWORD: z
      .string({ error: 'SUPER_ADMIN_PASSWORD is required' })
      .min(14, 'SUPER_ADMIN_PASSWORD must be at least 14 characters')
      .regex(/[a-z]/, 'SUPER_ADMIN_PASSWORD needs a lowercase letter')
      .regex(/[A-Z]/, 'SUPER_ADMIN_PASSWORD needs an uppercase letter')
      .regex(/\d/, 'SUPER_ADMIN_PASSWORD needs a digit')
      .regex(/[^A-Za-z0-9]/, 'SUPER_ADMIN_PASSWORD needs a symbol'),
    SUPER_ADMIN_NAME: z.string().trim().min(2).max(120).default('Platform Owner'),
  })
  .safeParse(process.env);

if (!input.success) {
  console.error(input.error.issues.map((issue) => `- ${issue.message}`).join('\n'));
  process.exit(1);
}

const { SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD, SUPER_ADMIN_NAME } = input.data;
const email = SUPER_ADMIN_EMAIL.toLowerCase();

async function findUserId(): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('email', email)
    .maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

async function main(): Promise<void> {
  let userId = await findUserId();

  if (userId) {
    console.log(`Found existing account for ${email}; promoting to super_admin.`);
  } else {
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: SUPER_ADMIN_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: SUPER_ADMIN_NAME },
    });
    if (error) throw error;
    userId = data.user.id;
    console.log(`Created account for ${email}.`);
  }

  const { error: roleError } = await supabaseAdmin
    .from('profiles')
    .update({ role: 'super_admin', is_active: true })
    .eq('id', userId);
  if (roleError) throw roleError;

  await supabaseAdmin.from('audit_logs').insert({
    actor_id: userId,
    action: 'admin.super_admin_bootstrapped',
    target_type: 'user',
    target_id: userId,
    metadata: { via: 'create-super-admin script' },
  });

  console.log('Done. This account now has super_admin access. Store the password safely.');
}

main().catch((error: unknown) => {
  console.error('Failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
