import type {
  DocumentUploadTarget,
  SignedDocumentUrl,
  UploadContentType,
  WorkerDocumentType,
} from '@prolinker/shared';

import { supabaseAdmin } from '../../config/supabase';
import { AppError } from '../../lib/AppError';
import { logger } from '../../lib/logger';

/** Private bucket for CNIC images and TEVTA certificates. */
const BUCKET = 'worker-documents';
/** Supabase signed upload URLs are valid for 2 hours. */
const UPLOAD_TTL_SECONDS = 2 * 60 * 60;
/** Admins get a short-lived link per view. */
const VIEW_TTL_SECONDS = 60;

const EXTENSIONS: Record<UploadContentType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** True when `path` is a document of `type` inside `userId`'s own folder. */
export function isOwnDocumentPath(path: string, userId: string, type: WorkerDocumentType): boolean {
  return path.startsWith(`${userId}/${type}-`);
}

export const documentsStorage = {
  /**
   * The server picks the object key (never the client), so uploads always
   * land in the caller's folder with a safe name. Size and MIME limits are
   * enforced by the bucket configuration.
   */
  async createUploadTarget(
    userId: string,
    type: WorkerDocumentType,
    contentType: UploadContentType,
  ): Promise<DocumentUploadTarget> {
    const path = `${userId}/${type}-${Date.now()}.${EXTENSIONS[contentType]}`;
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error) {
      logger.error({ err: error, userId }, 'Could not create signed upload URL');
      throw AppError.serviceUnavailable('File uploads are temporarily unavailable');
    }
    return {
      path: data.path,
      signedUrl: data.signedUrl,
      token: data.token,
      expiresInSeconds: UPLOAD_TTL_SECONDS,
    };
  },

  async createViewUrl(path: string): Promise<SignedDocumentUrl> {
    const { data, error } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUrl(path, VIEW_TTL_SECONDS);
    if (error) {
      logger.error({ err: error }, 'Could not create signed view URL');
      throw AppError.notFound('Document');
    }
    return { url: data.signedUrl, expiresInSeconds: VIEW_TTL_SECONDS };
  },
};
