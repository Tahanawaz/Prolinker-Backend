import type { UserRole } from '@prolinker/shared';

import type { DbClient } from '../config/supabase';

export interface AuthContext {
  userId: string;
  email: string | null;
  role: UserRole;
  /** The verified bearer token (needed for logout). Never log it. */
  accessToken: string;
  /** Supabase client acting as this user (RLS enforced). Created lazily. */
  db: () => DbClient;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export {};
