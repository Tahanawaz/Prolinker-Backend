import type { CurrentUser } from '@prolinker/shared';

import type { ProfileRow } from './auth.repository';

export function toCurrentUser(profile: ProfileRow): CurrentUser {
  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    phone: profile.phone,
    role: profile.role,
    avatarUrl: profile.avatar_url,
    city: profile.city,
    isActive: profile.is_active,
    createdAt: profile.created_at,
  };
}
