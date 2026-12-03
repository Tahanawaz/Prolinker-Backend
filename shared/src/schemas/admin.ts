import { z } from 'zod';

import { ASSIGNABLE_ROLES, USER_ROLES, VERIFICATION_STATUSES } from '../enums';
import { emailSchema, passwordSchema } from './auth';
import {
  paginationQuerySchema,
  personNameSchema,
  queryBooleanSchema,
  searchTermSchema,
} from './common';

export const adminUserListQuerySchema = paginationQuerySchema.extend({
  role: z.enum(USER_ROLES).optional(),
  isActive: queryBooleanSchema.optional(),
  q: searchTermSchema.optional(),
});
export type AdminUserListQuery = z.infer<typeof adminUserListQuerySchema>;

export const updateUserStatusSchema = z.strictObject({
  isActive: z.boolean(),
  reason: z.string().trim().min(3).max(500).optional(),
});
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;

export const updateUserRoleSchema = z.strictObject({ role: z.enum(ASSIGNABLE_ROLES) });
export type UpdateUserRoleInput = z.infer<typeof updateUserRoleSchema>;

export const createAdminSchema = z.strictObject({
  fullName: personNameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type CreateAdminInput = z.infer<typeof createAdminSchema>;

export const adminWorkerListQuerySchema = paginationQuerySchema.extend({
  verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
  tevta: queryBooleanSchema.optional(),
});
export type AdminWorkerListQuery = z.infer<typeof adminWorkerListQuerySchema>;

export const verifyWorkerSchema = z
  .strictObject({
    status: z.enum(['approved', 'rejected']),
    note: z.string().trim().max(1000).optional(),
  })
  .refine((data) => data.status === 'approved' || (data.note?.length ?? 0) >= 5, {
    path: ['note'],
    error: 'Please explain why the worker was rejected',
  });
export type VerifyWorkerInput = z.infer<typeof verifyWorkerSchema>;

export const setTevtaSchema = z.strictObject({ certified: z.boolean() });
export type SetTevtaInput = z.infer<typeof setTevtaSchema>;

export const documentParamsSchema = z.object({
  id: z.uuid(),
  type: z.enum(['cnic', 'tevta']),
});
export type DocumentParams = z.infer<typeof documentParamsSchema>;

export const platformSettingsSchema = z
  .strictObject({
    commissionRate: z.number().min(0).max(0.5).multipleOf(0.0001),
    emergencyFundRate: z.number().min(0).max(1).multipleOf(0.0001),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { error: 'Nothing to update' });
export type PlatformSettingsInput = z.infer<typeof platformSettingsSchema>;

export const categoryCreateSchema = z.strictObject({
  name: z.string().trim().min(2).max(60),
  nameUr: z.string().trim().max(60).optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes'),
  icon: z.string().trim().max(60).optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});
export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>;

export const categoryUpdateSchema = categoryCreateSchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { error: 'Nothing to update' });
export type CategoryUpdateInput = z.infer<typeof categoryUpdateSchema>;

export const auditLogQuerySchema = paginationQuerySchema.extend({
  action: z
    .string()
    .regex(/^[a-z_]+\.[a-z_]+$/)
    .optional(),
});
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

export const analyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(90).default(30),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
