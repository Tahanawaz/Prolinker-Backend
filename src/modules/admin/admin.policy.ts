import type { UserRole } from '@prolinker/shared';

import { AppError } from '../../lib/AppError';

interface Actor {
  userId: string;
  role: UserRole;
}

interface Target {
  id: string;
  role: UserRole;
}

/**
 * Who may act on whom. Pure functions, so the rules are easy to read and test.
 *
 *  - Nobody can change their own status or role (no self-lockout / self-promotion).
 *  - Nobody can modify a super admin through the API.
 *  - Only a super admin can act on another admin.
 */
export const adminPolicy = {
  assertCanManageUser(actor: Actor, target: Target): void {
    if (actor.userId === target.id) {
      throw AppError.forbidden('You cannot change your own account this way');
    }
    if (target.role === 'super_admin') {
      throw AppError.forbidden('Super admin accounts cannot be modified');
    }
    if (target.role === 'admin' && actor.role !== 'super_admin') {
      throw AppError.forbidden('Only a super admin can manage admin accounts');
    }
  },

  assertCanChangeRole(actor: Actor, target: Target): void {
    if (actor.role !== 'super_admin') {
      throw AppError.forbidden('Only a super admin can change roles');
    }
    this.assertCanManageUser(actor, target);
  },
};
