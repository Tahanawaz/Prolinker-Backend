/**
 * API response shapes (camelCase DTOs). The server maps DB rows to these;
 * the client consumes them. Never expose raw rows.
 */
import type { BookingStatus, UserRole, VerificationStatus } from '../enums';

export interface CurrentUser {
  id: string;
  email: string | null;
  fullName: string;
  phone: string | null;
  role: UserRole;
  avatarUrl: string | null;
  city: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  /** Unix seconds. */
  expiresAt: number;
  tokenType: 'bearer';
}

export interface LoginResult {
  session: AuthSession;
  user: CurrentUser;
}

export interface RegisterResult {
  userId: string;
  email: string;
  role: UserRole;
  /** True when the project requires email confirmation before first login. */
  requiresEmailConfirmation: boolean;
  /** Present only when confirmation is disabled (e.g. local development). */
  session: AuthSession | null;
}

export interface HealthStatus {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  timestamp: string;
  checks?: Record<string, 'ok' | 'fail'>;
}

export interface Category {
  id: string;
  name: string;
  nameUr: string | null;
  slug: string;
  icon: string | null;
  sortOrder: number;
  isActive: boolean;
}

/** Safe public projection (no CNIC, no documents). */
export interface PublicWorker {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  city: string | null;
  skills: string[];
  experienceYears: number;
  hourlyRate: number | null;
  serviceArea: string | null;
  bio: string | null;
  isAvailable: boolean;
  tevtaCertified: boolean;
  avgRating: number;
  totalJobs: number;
  categoryIds: string[];
}

/** The worker's own full profile (includes private fields). */
export interface WorkerProfile extends PublicWorker {
  email: string | null;
  phone: string | null;
  cnicNumber: string | null;
  hasCnicDocument: boolean;
  hasTevtaCertificate: boolean;
  verificationStatus: VerificationStatus;
  verificationNote: string | null;
  verifiedAt: string | null;
  profileComplete: boolean;
}

export interface DocumentUploadTarget {
  path: string;
  signedUrl: string;
  token: string;
  expiresInSeconds: number;
}

export interface SignedDocumentUrl {
  url: string;
  expiresInSeconds: number;
}

export interface BookingParty {
  id: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  city: string | null;
}

export interface Booking {
  id: string;
  status: BookingStatus;
  description: string;
  address: string;
  city: string | null;
  lat: number | null;
  lng: number | null;
  scheduledAt: string;
  quotedAmount: number | null;
  finalAmount: number | null;
  cancelReason: string | null;
  category: { id: string; name: string; slug: string } | null;
  customer: BookingParty | null;
  worker: BookingParty | null;
  timeline: {
    createdAt: string;
    acceptedAt: string | null;
    rejectedAt: string | null;
    startedAt: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
  };
}

export type StatusCounts = Partial<Record<BookingStatus, number>>;

export interface CustomerDashboard {
  role: 'customer';
  bookingsByStatus: StatusCounts;
  totalBookings: number;
  recentBookings: Booking[];
}

export interface WorkerDashboard {
  role: 'worker';
  verificationStatus: VerificationStatus;
  profileComplete: boolean;
  isAvailable: boolean;
  tevtaCertified: boolean;
  avgRating: number;
  totalJobs: number;
  jobsByStatus: StatusCounts;
  recentJobs: Booking[];
}

export interface AdminStats {
  usersByRole: Partial<Record<UserRole, number>>;
  activeUsers: number;
  newUsersLast30Days: number;
  workersByVerification: Partial<Record<VerificationStatus, number>>;
  tevtaCertifiedWorkers: number;
  bookingsByStatus: StatusCounts;
  revenue: {
    gross: number;
    commission: number;
    workerPayouts: number;
    emergencyFundContributions: number;
  };
  emergencyFundBalance: number;
  pendingFundRequests: number;
  openComplaints: number;
}

export interface AdminDashboard {
  role: 'admin' | 'super_admin';
  stats: AdminStats;
}

export type Dashboard = CustomerDashboard | WorkerDashboard | AdminDashboard;

export interface AdminUser {
  id: string;
  email: string | null;
  fullName: string;
  phone: string | null;
  role: UserRole;
  city: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface AdminUserDetail extends AdminUser {
  worker: WorkerProfile | null;
}

export interface AdminWorker {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  cnicNumber: string | null;
  skills: string[];
  experienceYears: number;
  verificationStatus: VerificationStatus;
  verificationNote: string | null;
  tevtaCertified: boolean;
  hasCnicDocument: boolean;
  hasTevtaCertificate: boolean;
  avgRating: number;
  totalJobs: number;
  createdAt: string;
}

export interface PlatformSettings {
  commissionRate: number;
  emergencyFundRate: number;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

/** Time-series and breakdowns for the admin analytics dashboard. */
export interface AdminAnalytics {
  days: number;
  /** One entry per day (UTC), oldest first, zero-filled. */
  signups: { date: string; customers: number; workers: number }[];
  bookings: { date: string; total: number; completed: number }[];
  revenue: { date: string; gross: number; commission: number }[];
  workersByCategory: { categoryId: string; name: string; workers: number }[];
  topWorkers: {
    id: string;
    fullName: string;
    city: string | null;
    avgRating: number;
    totalJobs: number;
  }[];
  usersByCity: { city: string; users: number }[];
}
