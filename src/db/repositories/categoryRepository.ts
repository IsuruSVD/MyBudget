import {
  AppDatabaseError,
  type Category,
  type CategoryKind,
  type ICategoryRepository,
  type UUID,
} from '@/types';
import { appDbAdapter, type DbAdapter } from '../client';
import {
  assertNonEmptyString,
  generateUuid,
  mapSyncMetadata,
  utcNowIso,
  type SyncRowColumns,
} from '../utils';

interface CategoryRow extends SyncRowColumns {
  id: string;
  name: string;
  kind: CategoryKind;
  parent_category_id: string | null;
  icon_name: string;
  color_token: string;
  is_system: number;
  is_archived: number;
  sort_order: number;
}

function mapCategoryRow(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    parentCategoryId: row.parent_category_id,
    iconName: row.icon_name,
    colorToken: row.color_token,
    isSystem: row.is_system === 1,
    isArchived: row.is_archived === 1,
    sortOrder: row.sort_order,
    ...mapSyncMetadata(row),
  };
}

export function createCategoryRepository(adapter: DbAdapter = appDbAdapter): ICategoryRepository {
  return {
    async list(options) {
      return adapter.read(async (db) => {
        const clauses = ['deleted_at IS NULL'];
        const params: (string | number)[] = [];

        if (options?.kind) {
          if (options.kind !== 'income' && options.kind !== 'expense') {
            throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid category kind: ${String(options.kind)}.`);
          }
          clauses.push('kind = ?');
          params.push(options.kind);
        }

        if (!options?.includeArchived) {
          clauses.push('is_archived = 0');
        }

        const rows = await db.getAllAsync<CategoryRow>(
          `SELECT * FROM categories WHERE ${clauses.join(' AND ')} ORDER BY kind ASC, is_archived ASC, sort_order ASC, name ASC;`,
          params,
        );
        return rows.map(mapCategoryRow);
      });
    },

    async getById(id: UUID) {
      return adapter.read(async (db) => {
        const row = await db.getFirstAsync<CategoryRow>(
          'SELECT * FROM categories WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        return row ? mapCategoryRow(row) : null;
      });
    },

    async create(input) {
      const name = assertNonEmptyString(input.name, 'Category name');
      if (input.kind !== 'income' && input.kind !== 'expense') {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid category kind: ${String(input.kind)}.`);
      }
      const iconName = assertNonEmptyString(input.iconName, 'Category iconName');
      const colorToken = assertNonEmptyString(input.colorToken, 'Category colorToken');
      const sortOrder = input.sortOrder ?? 100;
      const id = generateUuid();
      const now = utcNowIso();

      return adapter.write(async (txn) => {
        const duplicate = await txn.getFirstAsync<{ id: string }>(
          'SELECT id FROM categories WHERE lower(trim(name)) = lower(trim(?)) AND kind = ? AND deleted_at IS NULL;',
          [name, input.kind],
        );
        if (duplicate) {
          throw new AppDatabaseError(
            'DB_CONSTRAINT_VIOLATION',
            `A ${input.kind} category named "${name}" already exists.`,
          );
        }

        if (input.parentCategoryId) {
          const parent = await txn.getFirstAsync<{ id: string; kind: CategoryKind }>(
            'SELECT id, kind FROM categories WHERE id = ? AND deleted_at IS NULL;',
            [input.parentCategoryId],
          );
          if (!parent) {
            throw new AppDatabaseError('DB_NOT_FOUND', `Parent category ${input.parentCategoryId} not found.`);
          }
          if (parent.kind !== input.kind) {
            throw new AppDatabaseError(
              'DB_CATEGORY_KIND_MISMATCH',
              'Parent category kind must match child category kind.',
            );
          }
        }

        await txn.runAsync(
          `INSERT INTO categories (
            id, name, kind, parent_category_id, icon_name, color_token,
            is_system, is_archived, sort_order,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [id, name, input.kind, input.parentCategoryId ?? null, iconName, colorToken, sortOrder, now, now],
        );

        const created = await txn.getFirstAsync<CategoryRow>(
          'SELECT * FROM categories WHERE id = ?;',
          [id],
        );
        if (!created) {
          throw new AppDatabaseError('DB_TRANSACTION_FAILED', 'Created category could not be read back.');
        }
        return mapCategoryRow(created);
      });
    },

    async update(id, patch) {
      return adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<CategoryRow>(
          'SELECT * FROM categories WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Category ${id} not found.`);
        }

        const nextName =
          patch.name !== undefined ? assertNonEmptyString(patch.name, 'Category name') : existing.name;
        if (nextName.toLowerCase() !== existing.name.trim().toLowerCase()) {
          const duplicate = await txn.getFirstAsync<{ id: string }>(
            'SELECT id FROM categories WHERE lower(trim(name)) = lower(trim(?)) AND kind = ? AND id != ? AND deleted_at IS NULL;',
            [nextName, existing.kind, id],
          );
          if (duplicate) {
            throw new AppDatabaseError(
              'DB_CONSTRAINT_VIOLATION',
              `A ${existing.kind} category named "${nextName}" already exists.`,
            );
          }
        }

        const nextIcon =
          patch.iconName !== undefined
            ? assertNonEmptyString(patch.iconName, 'Category iconName')
            : existing.icon_name;
        const nextColor =
          patch.colorToken !== undefined
            ? assertNonEmptyString(patch.colorToken, 'Category colorToken')
            : existing.color_token;
        const nextArchived =
          patch.isArchived !== undefined ? (patch.isArchived ? 1 : 0) : existing.is_archived;
        const nextSort = patch.sortOrder ?? existing.sort_order;
        const now = utcNowIso();

        await txn.runAsync(
          `UPDATE categories SET
            name = ?, icon_name = ?, color_token = ?, is_archived = ?, sort_order = ?,
            updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
          WHERE id = ? AND deleted_at IS NULL;`,
          [nextName, nextIcon, nextColor, nextArchived, nextSort, now, id],
        );

        const updated = await txn.getFirstAsync<CategoryRow>(
          'SELECT * FROM categories WHERE id = ?;',
          [id],
        );
        if (!updated) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Category ${id} not found after update.`);
        }
        return mapCategoryRow(updated);
      });
    },

    async softDelete(id: UUID) {
      await adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<CategoryRow>(
          'SELECT * FROM categories WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Category ${id} not found.`);
        }
        if (existing.is_system === 1) {
          throw new AppDatabaseError(
            'DB_CONSTRAINT_VIOLATION',
            'System categories cannot be deleted; archive the category instead.',
          );
        }

        const childRef = await txn.getFirstAsync<{ cnt: number }>(
          'SELECT COUNT(1) AS cnt FROM categories WHERE parent_category_id = ? AND deleted_at IS NULL;',
          [id],
        );
        if ((childRef?.cnt ?? 0) > 0) {
          throw new AppDatabaseError(
            'DB_CONSTRAINT_VIOLATION',
            'Cannot delete a category that has child categories.',
          );
        }

        const txRef = await txn.getFirstAsync<{ cnt: number }>(
          'SELECT COUNT(1) AS cnt FROM transactions WHERE category_id = ? AND deleted_at IS NULL;',
          [id],
        );
        if ((txRef?.cnt ?? 0) > 0) {
          throw new AppDatabaseError(
            'DB_CONSTRAINT_VIOLATION',
            'Cannot delete a category with existing transactions; archive it instead.',
          );
        }

        const ruleRef = await txn.getFirstAsync<{ cnt: number }>(
          'SELECT COUNT(1) AS cnt FROM recurring_rules WHERE category_id = ? AND deleted_at IS NULL;',
          [id],
        );
        if ((ruleRef?.cnt ?? 0) > 0) {
          throw new AppDatabaseError(
            'DB_CONSTRAINT_VIOLATION',
            'Cannot delete a category referenced by recurring rules; archive it instead.',
          );
        }

        const budgetRef = await txn.getFirstAsync<{ cnt: number }>(
          'SELECT COUNT(1) AS cnt FROM budgets WHERE category_id = ? AND deleted_at IS NULL;',
          [id],
        );
        if ((budgetRef?.cnt ?? 0) > 0) {
          throw new AppDatabaseError(
            'DB_CONSTRAINT_VIOLATION',
            'Cannot delete a category referenced by budgets; archive it instead.',
          );
        }

        const now = utcNowIso();
        await txn.runAsync(
          `UPDATE categories SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1 WHERE id = ?;`,
          [now, now, id],
        );
      });
    },
  };
}

export const categoryRepository: ICategoryRepository = createCategoryRepository();