import type {
  Category,
  CategoryCreateInput,
  CategoryUpdateInput,
  TablesUpdate,
} from '@prolinker/shared';

import { recordAudit } from '../../lib/audit';
import type { AuthContext } from '../../types/express';
import { categoriesRepository, type CategoryRow } from './categories.repository';

export function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    nameUr: row.name_ur,
    slug: row.slug,
    icon: row.icon,
    sortOrder: row.sort_order,
    isActive: row.is_active,
  };
}

export const categoriesService = {
  async listPublic(): Promise<Category[]> {
    return (await categoriesRepository.listActive()).map(toCategory);
  },

  async listAll(): Promise<Category[]> {
    return (await categoriesRepository.listAll()).map(toCategory);
  },

  async create(auth: AuthContext, input: CategoryCreateInput, ip?: string): Promise<Category> {
    const row = await categoriesRepository.create({
      name: input.name,
      slug: input.slug,
      name_ur: input.nameUr ?? null,
      icon: input.icon ?? null,
      sort_order: input.sortOrder ?? 0,
    });
    await recordAudit({
      actorId: auth.userId,
      action: 'category.created',
      targetType: 'category',
      targetId: row.id,
      metadata: { slug: row.slug },
      ip,
    });
    return toCategory(row);
  },

  async update(
    auth: AuthContext,
    id: string,
    input: CategoryUpdateInput,
    ip?: string,
  ): Promise<Category> {
    const patch: TablesUpdate<'categories'> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.nameUr !== undefined) patch.name_ur = input.nameUr;
    if (input.slug !== undefined) patch.slug = input.slug;
    if (input.icon !== undefined) patch.icon = input.icon;
    if (input.sortOrder !== undefined) patch.sort_order = input.sortOrder;
    if (input.isActive !== undefined) patch.is_active = input.isActive;

    const row = await categoriesRepository.update(id, patch);
    await recordAudit({
      actorId: auth.userId,
      action: 'category.updated',
      targetType: 'category',
      targetId: id,
      metadata: { changes: Object.keys(patch) },
      ip,
    });
    return toCategory(row);
  },
};
