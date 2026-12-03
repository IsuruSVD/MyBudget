import type { SqliteExecutor } from '../client';

export interface MigrationDefinition {
  version: number;
  name: string;
  checksum: string;
  up: (txn: SqliteExecutor) => Promise<void>;
}

/**
 * Phase 1 infrastructure bootstrap: creates local migration & sync checkpoint metadata tables.
 * Domain tables (accounts, categories, transactions, etc.) are registered in MB-009.
 */
export const v000BootstrapMigration: MigrationDefinition = {
  version: 0,
  name: 'v000_infrastructure_bootstrap',
  checksum: 'mb-005-v000-bootstrap-v1',
  up: async (txn) => {
    await txn.execAsync(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version     INTEGER PRIMARY KEY NOT NULL,
        name        TEXT NOT NULL,
        checksum    TEXT NOT NULL,
        applied_at  TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_checkpoints (
        key         TEXT PRIMARY KEY NOT NULL,
        value       TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );
    `);
  },
};