import type * as SQLite from 'expo-sqlite';
import { AppDatabaseError } from '@/types';
import {
  openAppDatabase,
  withWriteTransaction,
  type SqliteDatabaseLike,
} from '../client';
import { v000BootstrapMigration, type MigrationDefinition } from './v000_bootstrap';
import { v001InitialSchemaMigration } from './v001_initial_schema';
import { v002SeedDefaultsMigration } from './v002_seed_defaults';
import { v003QueryTuningIndexesMigration } from './v003_query_tuning_indexes';

export type { MigrationDefinition };
export {
  v000BootstrapMigration,
  v001InitialSchemaMigration,
  v002SeedDefaultsMigration,
  v003QueryTuningIndexesMigration,
};

export interface MigrationStatus {
  currentVersion: number;
  appliedCount: number;
  appliedNames: string[];
}

export const CORE_MIGRATIONS: readonly MigrationDefinition[] = [
  v000BootstrapMigration,
  v001InitialSchemaMigration,
  v002SeedDefaultsMigration,
  v003QueryTuningIndexesMigration,
];

/**
 * Idempotent additive migration runner.
 * Ensures schema_migrations exists, then executes pending migrations in ascending version order.
 */
export async function runMigrations(
  extraMigrations: readonly MigrationDefinition[] = [],
  database?: SqliteDatabaseLike | SQLite.SQLiteDatabase,
): Promise<MigrationStatus> {
  const db = database ?? (await openAppDatabase());
  const allMigrations = [...CORE_MIGRATIONS, ...extraMigrations].sort(
    (a, b) => a.version - b.version,
  );

  await v000BootstrapMigration.up(db);

  const appliedRows = await db.getAllAsync<{ version: number; name: string; checksum: string }>(
    'SELECT version, name, checksum FROM schema_migrations ORDER BY version ASC;',
  );
  const appliedMap = new Map(appliedRows.map((row) => [row.version, row]));

  for (const migration of allMigrations) {
    const existing = appliedMap.get(migration.version);
    if (existing) {
      if (existing.checksum !== migration.checksum) {
        throw new AppDatabaseError(
          'DB_INTEGRITY_MISMATCH',
          `Checksum mismatch for migration v${migration.version} (${migration.name}).`,
        );
      }
      continue;
    }

    await withWriteTransaction(async (txn) => {
      await migration.up(txn);
      await txn.runAsync(
        'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?);',
        [migration.version, migration.name, migration.checksum, new Date().toISOString()],
      );
    }, db);
  }

  const finalRows = await db.getAllAsync<{ version: number; name: string }>(
    'SELECT version, name FROM schema_migrations ORDER BY version ASC;',
  );

  const lastRow = finalRows[finalRows.length - 1];
  return {
    currentVersion: lastRow ? lastRow.version : 0,
    appliedCount: finalRows.length,
    appliedNames: finalRows.map((r) => r.name),
  };
}

/**
 * Bootstraps SQLite database and runs registered migrations once at app startup.
 */
export async function bootstrapDatabase(
  extraMigrations: readonly MigrationDefinition[] = [],
): Promise<MigrationStatus> {
  const db = await openAppDatabase();
  return runMigrations(extraMigrations, db);
}