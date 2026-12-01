import type {
  DocumentUploadInput,
  DocumentUploadTarget,
  Paginated,
  PublicWorker,
  TablesUpdate,
  WorkerProfile,
  WorkerProfileInput,
  WorkerSearchQuery,
} from '@prolinker/shared';

import { AppError } from '../../lib/AppError';
import { paginated } from '../../lib/pagination';
import type { AuthContext } from '../../types/express';
import { categoriesRepository } from '../categories/categories.repository';
import { documentsStorage, isOwnDocumentPath } from '../storage/documents.storage';
import { toPublicWorker, toWorkerProfile } from './workers.mapper';
import { workersRepository } from './workers.repository';

function toWorkerPatch(input: WorkerProfileInput): TablesUpdate<'workers'> {
  const patch: TablesUpdate<'workers'> = {};
  if (input.cnicNumber !== undefined) patch.cnic_number = input.cnicNumber;
  if (input.cnicDocumentPath !== undefined) patch.cnic_document_path = input.cnicDocumentPath;
  if (input.tevtaCertificatePath !== undefined) {
    patch.tevta_certificate_path = input.tevtaCertificatePath;
  }
  if (input.skills !== undefined) patch.skills = [...new Set(input.skills)];
  if (input.experienceYears !== undefined) patch.experience_years = input.experienceYears;
  if (input.hourlyRate !== undefined) patch.hourly_rate = input.hourlyRate;
  if (input.serviceArea !== undefined) patch.service_area = input.serviceArea;
  if (input.bio !== undefined) patch.bio = input.bio;
  return patch;
}

export const workersService = {
  async search(query: WorkerSearchQuery): Promise<Paginated<PublicWorker>> {
    const { total, items } = await workersRepository.search({
      categoryId: query.categoryId,
      city: query.city,
      minRating: query.minRating,
      tevtaOnly: query.tevta,
      availableOnly: query.available,
      search: query.q,
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    });
    return paginated(items.map(toPublicWorker), total, query.page, query.pageSize);
  },

  async getPublic(id: string): Promise<PublicWorker> {
    const row = await workersRepository.findPublicById(id);
    if (!row) throw AppError.notFound('Worker');
    return toPublicWorker(row);
  },

  async getOwn(auth: AuthContext): Promise<WorkerProfile> {
    const db = auth.db();
    const [row, categoryIds] = await Promise.all([
      workersRepository.findOwn(db, auth.userId),
      workersRepository.categoryIds(db, auth.userId),
    ]);
    if (!row) throw AppError.notFound('Worker profile');
    return toWorkerProfile(row, categoryIds);
  },

  async updateOwn(auth: AuthContext, input: WorkerProfileInput): Promise<WorkerProfile> {
    // A worker may only reference documents in their own folder, of the right type.
    if (input.cnicDocumentPath && !isOwnDocumentPath(input.cnicDocumentPath, auth.userId, 'cnic')) {
      throw AppError.forbidden('Invalid CNIC document reference');
    }
    if (
      input.tevtaCertificatePath &&
      !isOwnDocumentPath(input.tevtaCertificatePath, auth.userId, 'tevta')
    ) {
      throw AppError.forbidden('Invalid TEVTA certificate reference');
    }

    if (input.categoryIds) {
      const unique = [...new Set(input.categoryIds)];
      if ((await categoriesRepository.countActive(unique)) !== unique.length) {
        throw AppError.validation({ categoryIds: ['One or more categories are invalid'] });
      }
    }

    const db = auth.db();
    await workersRepository.updateOwn(db, auth.userId, toWorkerPatch(input));
    if (input.categoryIds) {
      await workersRepository.replaceCategories(db, auth.userId, [...new Set(input.categoryIds)]);
    }
    return this.getOwn(auth);
  },

  async setAvailability(auth: AuthContext, isAvailable: boolean): Promise<WorkerProfile> {
    const current = await this.getOwn(auth);
    if (isAvailable && current.verificationStatus !== 'approved') {
      throw new AppError(
        403,
        'WORKER_NOT_VERIFIED',
        'Your profile must be approved before going online',
      );
    }
    await workersRepository.updateOwn(auth.db(), auth.userId, { is_available: isAvailable });
    return { ...current, isAvailable };
  },

  async createUploadTarget(
    auth: AuthContext,
    input: DocumentUploadInput,
  ): Promise<DocumentUploadTarget> {
    return documentsStorage.createUploadTarget(auth.userId, input.type, input.contentType);
  },
};
