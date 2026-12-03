import {
  BOOKING_STATUSES,
  USER_ROLES,
  VERIFICATION_STATUSES,
  type AdminAnalytics,
  type AdminStats,
  type AnalyticsQuery,
  type AdminUser,
  type AdminUserDetail,
  type AdminUserListQuery,
  type AdminWorker,
  type AdminWorkerListQuery,
  type AssignableRole,
  type AuditLogEntry,
  type AuditLogQuery,
  type CreateAdminInput,
  type Paginated,
  type PlatformSettings,
  type PlatformSettingsInput,
  type SignedDocumentUrl,
  type TablesUpdate,
  type UpdateUserStatusInput,
  type VerifyWorkerInput,
  type WorkerDocumentType,
} from '@prolinker/shared';
import { z } from 'zod';

import { supabaseAdmin } from '../../config/supabase';
import { AppError } from '../../lib/AppError';
import { recordAudit } from '../../lib/audit';
import { logger } from '../../lib/logger';
import { paginated, toRange } from '../../lib/pagination';
import { invalidateAuthCache } from '../../middleware/authenticate';
import type { AuthContext } from '../../types/express';
import { authGateway } from '../auth/auth.gateway';
import { documentsStorage } from '../storage/documents.storage';
import { isProfileComplete, toAdminWorker, toWorkerProfile } from '../workers/workers.mapper';
import { workersRepository } from '../workers/workers.repository';
import { adminPolicy } from './admin.policy';
import { adminRepository, type ProfileRow } from './admin.repository';

const count = z.coerce.number().catch(0);
const adminStatsSchema = z.object({
  usersByRole: z.partialRecord(z.enum(USER_ROLES), count).catch({}),
  activeUsers: count,
  newUsersLast30Days: count,
  workersByVerification: z.partialRecord(z.enum(VERIFICATION_STATUSES), count).catch({}),
  tevtaCertifiedWorkers: count,
  bookingsByStatus: z.partialRecord(z.enum(BOOKING_STATUSES), count).catch({}),
  revenue: z
    .object({
      gross: count,
      commission: count,
      workerPayouts: count,
      emergencyFundContributions: count,
    })
    .catch({ gross: 0, commission: 0, workerPayouts: 0, emergencyFundContributions: 0 }),
  emergencyFundBalance: count,
  pendingFundRequests: count,
  openComplaints: count,
});

function toAdminUser(row: ProfileRow): AdminUser {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    role: row.role,
    city: row.city,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

async function requireUser(id: string): Promise<ProfileRow> {
  const user = await adminRepository.findUser(id);
  if (!user) throw AppError.notFound('User');
  return user;
}

const DAY_MS = 86_400_000;
const dayKey = (value: string | Date): string => new Date(value).toISOString().slice(0, 10);

/** Every UTC day in the window, oldest first, so charts have no gaps. */
function buildDays(days: number): string[] {
  const today = Date.now();
  return Array.from({ length: days }, (_, i) => dayKey(new Date(today - (days - 1 - i) * DAY_MS)));
}

export const adminService = {
  async analytics(query: AnalyticsQuery): Promise<AdminAnalytics> {
    const dates = buildDays(query.days);
    const since = new Date(`${dates[0] ?? dayKey(new Date())}T00:00:00.000Z`).toISOString();
    const rows = await adminRepository.analyticsRows(since);

    const signups = new Map(dates.map((d) => [d, { customers: 0, workers: 0 }]));
    for (const row of rows.profiles) {
      const bucket = signups.get(dayKey(row.created_at));
      if (!bucket) continue;
      if (row.role === 'customer') bucket.customers += 1;
      else if (row.role === 'worker') bucket.workers += 1;
    }

    const bookings = new Map(dates.map((d) => [d, { total: 0, completed: 0 }]));
    for (const row of rows.bookings) {
      const bucket = bookings.get(dayKey(row.created_at));
      if (!bucket) continue;
      bucket.total += 1;
      if (row.status === 'completed') bucket.completed += 1;
    }

    const revenue = new Map(dates.map((d) => [d, { gross: 0, commission: 0 }]));
    for (const row of rows.payments) {
      if (!row.paid_at) continue;
      const bucket = revenue.get(dayKey(row.paid_at));
      if (!bucket) continue;
      bucket.gross += row.amount;
      bucket.commission += row.commission_amount;
    }

    const perCategory = new Map<string, number>();
    for (const row of rows.workerCategories) {
      perCategory.set(row.category_id, (perCategory.get(row.category_id) ?? 0) + 1);
    }
    const perCity = new Map<string, number>();
    for (const row of rows.cities) {
      if (row.city) perCity.set(row.city, (perCity.get(row.city) ?? 0) + 1);
    }
    const profileById = new Map(rows.topProfiles.map((p) => [p.id, p]));

    return {
      days: query.days,
      signups: dates.map((date) => ({
        date,
        ...(signups.get(date) ?? { customers: 0, workers: 0 }),
      })),
      bookings: dates.map((date) => ({
        date,
        ...(bookings.get(date) ?? { total: 0, completed: 0 }),
      })),
      revenue: dates.map((date) => ({
        date,
        ...(revenue.get(date) ?? { gross: 0, commission: 0 }),
      })),
      workersByCategory: rows.categories
        .map((c) => ({ categoryId: c.id, name: c.name, workers: perCategory.get(c.id) ?? 0 }))
        .sort((a, b) => b.workers - a.workers),
      topWorkers: rows.topWorkers.map((w) => ({
        id: w.profile_id,
        fullName: profileById.get(w.profile_id)?.full_name ?? 'Unknown',
        city: profileById.get(w.profile_id)?.city ?? null,
        avgRating: w.avg_rating,
        totalJobs: w.total_jobs,
      })),
      usersByCity: [...perCity.entries()]
        .map(([city, users]) => ({ city, users }))
        .sort((a, b) => b.users - a.users)
        .slice(0, 8),
    };
  },

  async stats(): Promise<AdminStats> {
    return adminStatsSchema.parse(await adminRepository.stats());
  },

  // ---- Users ----------------------------------------------------------------
  async listUsers(query: AdminUserListQuery): Promise<Paginated<AdminUser>> {
    const { from, to } = toRange(query.page, query.pageSize);
    const { rows, total } = await adminRepository.listUsers({
      role: query.role,
      isActive: query.isActive,
      q: query.q,
      from,
      to,
    });
    return paginated(rows.map(toAdminUser), total, query.page, query.pageSize);
  },

  async getUser(id: string): Promise<AdminUserDetail> {
    const user = await requireUser(id);
    let worker: AdminUserDetail['worker'] = null;
    if (user.role === 'worker') {
      const [row, categoryIds] = await Promise.all([
        workersRepository.findByIdAdmin(id),
        workersRepository.categoryIds(supabaseAdmin, id),
      ]);
      worker = row ? toWorkerProfile(row, categoryIds) : null;
    }
    return { ...toAdminUser(user), worker };
  },

  async setUserStatus(
    auth: AuthContext,
    id: string,
    input: UpdateUserStatusInput,
    ip?: string,
  ): Promise<AdminUser> {
    const target = await requireUser(id);
    adminPolicy.assertCanManageUser(auth, target);
    if (target.is_active === input.isActive) return toAdminUser(target);

    // Block at the identity provider first (stops login AND token refresh),
    // then flip the flag; undo the ban if the DB write fails.
    await authGateway.setBanned(id, !input.isActive);
    let updated: ProfileRow;
    try {
      updated = await adminRepository.updateUser(id, { is_active: input.isActive });
    } catch (error) {
      await authGateway.setBanned(id, input.isActive).catch((undoError: unknown) => {
        logger.error({ err: undoError, userId: id }, 'Failed to roll back auth ban');
      });
      throw error;
    }
    if (!input.isActive) {
      await workersRepository.updateAdmin(id, { is_available: false }).catch(() => undefined);
    }
    invalidateAuthCache(id);

    await recordAudit({
      actorId: auth.userId,
      action: input.isActive ? 'user.activated' : 'user.deactivated',
      targetType: 'user',
      targetId: id,
      metadata: { reason: input.reason, role: target.role },
      ip,
    });
    return toAdminUser(updated);
  },

  async setUserRole(
    auth: AuthContext,
    id: string,
    role: AssignableRole,
    ip?: string,
  ): Promise<AdminUser> {
    const target = await requireUser(id);
    adminPolicy.assertCanChangeRole(auth, target);
    if (target.role === role) return toAdminUser(target);

    if (role === 'worker') await workersRepository.ensureWorkerRow(id);
    const updated = await adminRepository.setRole(id, role);
    invalidateAuthCache(id);

    await recordAudit({
      actorId: auth.userId,
      action: 'user.role_changed',
      targetType: 'user',
      targetId: id,
      metadata: { from: target.role, to: role },
      ip,
    });
    return toAdminUser(updated);
  },

  /** Super admin creates an admin account (email pre-confirmed). */
  async createAdmin(auth: AuthContext, input: CreateAdminInput, ip?: string): Promise<AdminUser> {
    const userId = await authGateway.createConfirmedUser({
      email: input.email,
      password: input.password,
      fullName: input.fullName,
    });
    let user: ProfileRow;
    try {
      user = await adminRepository.setRole(userId, 'admin');
    } catch (error) {
      await authGateway.deleteUser(userId); // compensate: no half-created admin
      throw error;
    }
    await recordAudit({
      actorId: auth.userId,
      action: 'admin.created',
      targetType: 'user',
      targetId: userId,
      metadata: { email: input.email },
      ip,
    });
    return toAdminUser(user);
  },

  // ---- Workers --------------------------------------------------------------
  async listWorkers(query: AdminWorkerListQuery): Promise<Paginated<AdminWorker>> {
    const { from, to } = toRange(query.page, query.pageSize);
    const { rows, total } = await workersRepository.listForAdmin({
      verificationStatus: query.verificationStatus,
      tevta: query.tevta,
      from,
      to,
    });
    return paginated(rows.map(toAdminWorker), total, query.page, query.pageSize);
  },

  async verifyWorker(
    auth: AuthContext,
    id: string,
    input: VerifyWorkerInput,
    ip?: string,
  ): Promise<AdminWorker> {
    const worker = await workersRepository.findByIdAdmin(id);
    if (!worker) throw AppError.notFound('Worker');

    if (input.status === 'approved') {
      const categoryIds = await workersRepository.categoryIds(supabaseAdmin, id);
      if (!isProfileComplete(worker, categoryIds.length)) {
        throw new AppError(
          422,
          'PROFILE_INCOMPLETE',
          'The worker has not completed their profile yet',
        );
      }
    }

    const patch: TablesUpdate<'workers'> = {
      verification_status: input.status,
      verification_note: input.note ?? null,
      verified_at: input.status === 'approved' ? new Date().toISOString() : null,
    };
    if (input.status === 'rejected') {
      patch.is_available = false;
      patch.tevta_certified = false;
    }
    await workersRepository.updateAdmin(id, patch);

    await adminRepository.notify(id, {
      type: 'verification',
      title: input.status === 'approved' ? 'Profile approved' : 'Profile not approved',
      body:
        input.status === 'approved'
          ? 'Your ProLinker profile is verified. You can now go online and accept jobs.'
          : `Your profile was not approved${input.note ? `: ${input.note}` : '.'}`,
      data: { status: input.status },
    });
    await recordAudit({
      actorId: auth.userId,
      action: input.status === 'approved' ? 'worker.approved' : 'worker.rejected',
      targetType: 'worker',
      targetId: id,
      metadata: { note: input.note },
      ip,
    });

    const updated = await workersRepository.findByIdAdmin(id);
    if (!updated) throw AppError.notFound('Worker');
    return toAdminWorker(updated);
  },

  async setTevta(
    auth: AuthContext,
    id: string,
    certified: boolean,
    ip?: string,
  ): Promise<AdminWorker> {
    const worker = await workersRepository.findByIdAdmin(id);
    if (!worker) throw AppError.notFound('Worker');
    if (certified) {
      if (worker.verification_status !== 'approved') {
        throw new AppError(
          422,
          'WORKER_NOT_VERIFIED',
          'Approve the worker before granting the TEVTA badge',
        );
      }
      if (!worker.tevta_certificate_path) {
        throw new AppError(
          422,
          'CERTIFICATE_MISSING',
          'The worker has not uploaded a TEVTA certificate',
        );
      }
    }
    await workersRepository.updateAdmin(id, { tevta_certified: certified });
    if (certified) {
      await adminRepository.notify(id, {
        type: 'verification',
        title: 'TEVTA badge granted',
        body: 'Your TEVTA certificate is verified. Your profile now shows the TEVTA badge.',
      });
    }
    await recordAudit({
      actorId: auth.userId,
      action: certified ? 'worker.tevta_granted' : 'worker.tevta_revoked',
      targetType: 'worker',
      targetId: id,
      ip,
    });
    const updated = await workersRepository.findByIdAdmin(id);
    if (!updated) throw AppError.notFound('Worker');
    return toAdminWorker(updated);
  },

  /** Short-lived link to a private document. Every view is audited. */
  async getWorkerDocument(
    auth: AuthContext,
    id: string,
    type: WorkerDocumentType,
    ip?: string,
  ): Promise<SignedDocumentUrl> {
    const worker = await workersRepository.findByIdAdmin(id);
    if (!worker) throw AppError.notFound('Worker');
    const path = type === 'cnic' ? worker.cnic_document_path : worker.tevta_certificate_path;
    if (!path) throw AppError.notFound('Document');
    const url = await documentsStorage.createViewUrl(path);
    await recordAudit({
      actorId: auth.userId,
      action: 'worker.document_viewed',
      targetType: 'worker',
      targetId: id,
      metadata: { type },
      ip,
    });
    return url;
  },

  // ---- Platform settings ----------------------------------------------------
  async getSettings(): Promise<PlatformSettings> {
    const row = await adminRepository.getSettings();
    return {
      commissionRate: row.commission_rate,
      emergencyFundRate: row.emergency_fund_rate,
      updatedAt: row.updated_at,
    };
  },

  async updateSettings(
    auth: AuthContext,
    input: PlatformSettingsInput,
    ip?: string,
  ): Promise<PlatformSettings> {
    const before = await adminRepository.getSettings();
    const patch: TablesUpdate<'platform_settings'> = { updated_by: auth.userId };
    if (input.commissionRate !== undefined) patch.commission_rate = input.commissionRate;
    if (input.emergencyFundRate !== undefined) patch.emergency_fund_rate = input.emergencyFundRate;
    const row = await adminRepository.updateSettings(patch);
    await recordAudit({
      actorId: auth.userId,
      action: 'settings.updated',
      targetType: 'settings',
      metadata: {
        before: {
          commissionRate: before.commission_rate,
          emergencyFundRate: before.emergency_fund_rate,
        },
        after: { commissionRate: row.commission_rate, emergencyFundRate: row.emergency_fund_rate },
      },
      ip,
    });
    return {
      commissionRate: row.commission_rate,
      emergencyFundRate: row.emergency_fund_rate,
      updatedAt: row.updated_at,
    };
  },

  async listAuditLogs(query: AuditLogQuery): Promise<Paginated<AuditLogEntry>> {
    const { from, to } = toRange(query.page, query.pageSize);
    const { rows, total } = await adminRepository.listAuditLogs({ action: query.action, from, to });
    const items = rows.map((row) => ({
      id: row.id,
      actorId: row.actor_id,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      metadata:
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? row.metadata
          : {},
      createdAt: row.created_at,
    }));
    return paginated(items, total, query.page, query.pageSize);
  },
};
