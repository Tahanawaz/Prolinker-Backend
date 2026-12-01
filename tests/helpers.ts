import type { ApiFailure, Tables, UserRole } from '@prolinker/shared';
import { SignJWT } from 'jose';
import { vi } from 'vitest';

import { authRepository } from '../src/modules/auth/auth.repository';

const JWT_SECRET = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET);
const ISSUER = `${process.env.SUPABASE_URL ?? ''}/auth/v1`;

export const IDS = {
  customer: '11111111-1111-4111-8111-111111111111',
  worker: '22222222-2222-4222-8222-222222222222',
  admin: '33333333-3333-4333-8333-333333333333',
  superAdmin: '44444444-4444-4444-8444-444444444444',
  otherAdmin: '55555555-5555-4555-8555-555555555555',
  category: '66666666-6666-4666-8666-666666666666',
  booking: '77777777-7777-4777-8777-777777777777',
} as const;

const ROLE_IDS: Record<UserRole, string> = {
  customer: IDS.customer,
  worker: IDS.worker,
  admin: IDS.admin,
  super_admin: IDS.superAdmin,
};

export async function signToken(
  overrides: { sub?: string; role?: string; issuer?: string; expiresIn?: string } = {},
): Promise<string> {
  return new SignJWT({ role: overrides.role ?? 'authenticated', email: 'user@example.com' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(overrides.sub ?? IDS.customer)
    .setIssuer(overrides.issuer ?? ISSUER)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime(overrides.expiresIn ?? '1h')
    .sign(JWT_SECRET);
}

/**
 * Sign in as `role` for the rest of the test: the auth middleware will load an
 * active profile with that role. Returns the Authorization header value.
 */
export async function loginAs(role: UserRole, options: { active?: boolean } = {}): Promise<string> {
  const id = ROLE_IDS[role];
  vi.spyOn(authRepository, 'findAuthProfile').mockImplementation((userId: string) =>
    Promise.resolve(userId === id ? { id, role, is_active: options.active ?? true } : null),
  );
  return `Bearer ${await signToken({ sub: id })}`;
}

export function errorCode(body: unknown): string {
  return (body as ApiFailure).error.code;
}

const NOW = '2026-01-01T00:00:00.000Z';

export function profileRow(overrides: Partial<Tables<'profiles'>> = {}): Tables<'profiles'> {
  return {
    id: IDS.customer,
    full_name: 'Test User',
    email: 'user@example.com',
    phone: null,
    role: 'customer',
    avatar_url: null,
    city: 'Lahore',
    is_active: true,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

export function workerRow(overrides: Partial<Tables<'workers'>> = {}): Tables<'workers'> {
  return {
    profile_id: IDS.worker,
    cnic_number: null,
    cnic_document_path: null,
    skills: [],
    experience_years: 0,
    hourly_rate: null,
    service_area: null,
    bio: null,
    is_available: false,
    verification_status: 'pending',
    verification_note: null,
    verified_at: null,
    tevta_certified: false,
    tevta_certificate_path: null,
    avg_rating: 0,
    total_jobs: 0,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

/** Typed access to the `{ success, data, error }` envelope in tests. */
export function dataOf(res: { body: unknown }): Record<string, unknown> {
  return (res.body as { data: Record<string, unknown> }).data;
}

export function messageOf(res: { body: unknown }): string {
  return (res.body as ApiFailure).error.message;
}
