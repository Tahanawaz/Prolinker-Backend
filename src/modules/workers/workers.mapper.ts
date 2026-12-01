import type { AdminWorker, PublicWorker, WorkerProfile } from '@prolinker/shared';

import type { PublicWorkerRow, WorkerRow, WorkerWithProfile } from './workers.repository';

export function toPublicWorker(row: PublicWorkerRow): PublicWorker {
  return {
    id: row.profile_id,
    fullName: row.full_name ?? '',
    avatarUrl: row.avatar_url,
    city: row.city,
    skills: row.skills ?? [],
    experienceYears: row.experience_years ?? 0,
    hourlyRate: row.hourly_rate,
    serviceArea: row.service_area,
    bio: row.bio,
    isAvailable: row.is_available ?? false,
    tevtaCertified: row.tevta_certified ?? false,
    avgRating: row.avg_rating ?? 0,
    totalJobs: row.total_jobs ?? 0,
    categoryIds: row.category_ids ?? [],
  };
}

/** Everything a worker must provide before an admin can approve them. */
export function isProfileComplete(row: WorkerRow, categoryCount: number): boolean {
  return Boolean(
    row.cnic_number &&
    row.cnic_document_path &&
    row.skills.length > 0 &&
    row.service_area &&
    categoryCount > 0,
  );
}

export function toWorkerProfile(row: WorkerWithProfile, categoryIds: string[]): WorkerProfile {
  return {
    id: row.profile_id,
    fullName: row.profile?.full_name ?? '',
    email: row.profile?.email ?? null,
    phone: row.profile?.phone ?? null,
    avatarUrl: row.profile?.avatar_url ?? null,
    city: row.profile?.city ?? null,
    skills: row.skills,
    experienceYears: row.experience_years,
    hourlyRate: row.hourly_rate,
    serviceArea: row.service_area,
    bio: row.bio,
    isAvailable: row.is_available,
    tevtaCertified: row.tevta_certified,
    avgRating: row.avg_rating,
    totalJobs: row.total_jobs,
    categoryIds,
    cnicNumber: row.cnic_number,
    hasCnicDocument: row.cnic_document_path !== null,
    hasTevtaCertificate: row.tevta_certificate_path !== null,
    verificationStatus: row.verification_status,
    verificationNote: row.verification_note,
    verifiedAt: row.verified_at,
    profileComplete: isProfileComplete(row, categoryIds.length),
  };
}

export function toAdminWorker(row: WorkerWithProfile): AdminWorker {
  return {
    id: row.profile_id,
    fullName: row.profile?.full_name ?? '',
    email: row.profile?.email ?? null,
    phone: row.profile?.phone ?? null,
    city: row.profile?.city ?? null,
    cnicNumber: row.cnic_number,
    skills: row.skills,
    experienceYears: row.experience_years,
    verificationStatus: row.verification_status,
    verificationNote: row.verification_note,
    tevtaCertified: row.tevta_certified,
    hasCnicDocument: row.cnic_document_path !== null,
    hasTevtaCertificate: row.tevta_certificate_path !== null,
    avgRating: row.avg_rating,
    totalJobs: row.total_jobs,
    createdAt: row.created_at,
  };
}
