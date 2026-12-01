import { z } from 'zod';

import { UPLOAD_CONTENT_TYPES, WORKER_DOCUMENT_TYPES } from '../enums';
import {
  citySchema,
  cnicSchema,
  paginationQuerySchema,
  queryBooleanSchema,
  searchTermSchema,
  uuidSchema,
} from './common';

/**
 * Storage paths are always "<userId>/<type>-<timestamp>.<ext>". The server
 * additionally checks the prefix matches the caller, so a worker can never
 * point their profile at someone else's document.
 */
export const workerDocumentPathSchema = z
  .string()
  .max(300)
  .regex(
    /^[0-9a-f-]{36}\/(cnic|tevta)-\d{10,16}\.(jpg|png|webp|pdf)$/,
    'Invalid document reference',
  );

export const workerProfileSchema = z
  .strictObject({
    cnicNumber: cnicSchema,
    cnicDocumentPath: workerDocumentPathSchema,
    tevtaCertificatePath: workerDocumentPathSchema.nullable(),
    skills: z.array(z.string().trim().min(2).max(40)).min(1).max(30),
    categoryIds: z.array(uuidSchema).min(1).max(8),
    experienceYears: z.number().int().min(0).max(60),
    hourlyRate: z.number().min(0).max(100_000).multipleOf(0.01).nullable(),
    serviceArea: z.string().trim().min(2).max(200),
    bio: z.string().trim().max(1000).nullable(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { message: 'Nothing to update' });
export type WorkerProfileInput = z.infer<typeof workerProfileSchema>;

export const workerAvailabilitySchema = z.strictObject({ isAvailable: z.boolean() });
export type WorkerAvailabilityInput = z.infer<typeof workerAvailabilitySchema>;

export const documentUploadSchema = z.strictObject({
  type: z.enum(WORKER_DOCUMENT_TYPES),
  contentType: z.enum(UPLOAD_CONTENT_TYPES),
});
export type DocumentUploadInput = z.infer<typeof documentUploadSchema>;

export const workerSearchQuerySchema = paginationQuerySchema.extend({
  categoryId: uuidSchema.optional(),
  city: citySchema.optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  tevta: queryBooleanSchema.optional(),
  available: queryBooleanSchema.optional(),
  q: searchTermSchema.optional(),
});
export type WorkerSearchQuery = z.infer<typeof workerSearchQuerySchema>;
