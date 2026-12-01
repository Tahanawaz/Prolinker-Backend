import type { Dashboard, StatusCounts } from '@prolinker/shared';

import { AppError } from '../../lib/AppError';
import type { AuthContext } from '../../types/express';
import { adminService } from '../admin/admin.service';
import { bookingsService } from '../bookings/bookings.service';
import { workersService } from '../workers/workers.service';

const RECENT = { page: 1, pageSize: 5 } as const;

function sum(counts: StatusCounts): number {
  return Object.values(counts).reduce((total, value) => total + value, 0);
}

/** One endpoint, role-shaped payload: each role only ever receives its own data. */
export const dashboardService = {
  async forUser(auth: AuthContext): Promise<Dashboard> {
    switch (auth.role) {
      case 'customer': {
        const [counts, recent] = await Promise.all([
          bookingsService.statusCounts(auth),
          bookingsService.list(auth, RECENT),
        ]);
        return {
          role: 'customer',
          bookingsByStatus: counts,
          totalBookings: sum(counts),
          recentBookings: recent.items,
        };
      }
      case 'worker': {
        const [profile, counts, recent] = await Promise.all([
          workersService.getOwn(auth),
          bookingsService.statusCounts(auth),
          bookingsService.list(auth, RECENT),
        ]);
        return {
          role: 'worker',
          verificationStatus: profile.verificationStatus,
          profileComplete: profile.profileComplete,
          isAvailable: profile.isAvailable,
          tevtaCertified: profile.tevtaCertified,
          avgRating: profile.avgRating,
          totalJobs: profile.totalJobs,
          jobsByStatus: counts,
          recentJobs: recent.items,
        };
      }
      case 'admin':
      case 'super_admin':
        return { role: auth.role, stats: await adminService.stats() };
      default:
        throw AppError.forbidden();
    }
  },
};
