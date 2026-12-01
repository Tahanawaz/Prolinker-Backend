import type { Json } from '@prolinker/shared';

import { supabaseAdmin } from '../config/supabase';
import { logger } from './logger';

export interface AuditEntry {
  actorId: string;
  /** "<area>.<verb>", e.g. "user.deactivated", "worker.approved". */
  action: string;
  targetType: 'user' | 'worker' | 'category' | 'settings' | 'booking';
  targetId?: string | null;
  metadata?: Record<string, Json | undefined>;
  ip?: string | undefined;
}

/**
 * Append a privileged action to `audit_logs`.
 * The action itself has already succeeded, so a logging failure must not
 * turn it into an error for the caller: it is reported loudly instead.
 */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  const { error } = await supabaseAdmin.from('audit_logs').insert({
    actor_id: entry.actorId,
    action: entry.action,
    target_type: entry.targetType,
    target_id: entry.targetId ?? null,
    metadata: (entry.metadata ?? {}) as Json,
    ip_address: entry.ip ?? null,
  });
  if (error) {
    logger.error(
      { err: error, action: entry.action, actorId: entry.actorId },
      'Audit log write failed',
    );
  }
}
