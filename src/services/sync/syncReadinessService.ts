import { AppDatabaseError, type IsoDateTimeString, type SyncStatus } from '@/types';
import { appDbAdapter, type DbAdapter, type SqliteExecutor } from '@/db/client';
import { generateUuid, utcNowIso } from '@/db/utils';
import {
  SYNCABLE_TABLES,
  type ConflictResolutionDecision,
  type SyncableTableName,
  type SyncDeltaBatch,
  type SyncDeltaRecord,
  type SyncReadinessService,
  type SyncReadinessStatus,
  type SyncRecordVersionMeta,
  type TableSyncCount,
} from './types';

const CHECKPOINT_DEVICE_ID = 'device_id';
const CHECKPOINT_LAST_PREP = 'last_sync_prep_at';
const CHECKPOINT_LAST_PULL = 'firebase_last_pull_at';

function computeDeterministicChecksum(input: string): string {
  // FNV-1a 32-bit deterministic checksum (pure offline, zero external crypto dependency)
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

async function getOrCreateDeviceIdTx(txn: SqliteExecutor, now: string): Promise<string> {
  const existing = await txn.getFirstAsync<{ value: string }>(
    'SELECT value FROM sync_checkpoints WHERE key = ?;',
    [CHECKPOINT_DEVICE_ID],
  );
  if (existing && existing.value.trim().length > 0) {
    return existing.value;
  }
  const newId = generateUuid();
  await txn.runAsync(
    'INSERT OR REPLACE INTO sync_checkpoints (key, value, updated_at) VALUES (?, ?, ?);',
    [CHECKPOINT_DEVICE_ID, newId, now],
  );
  return newId;
}

export function previewConflictResolutionPure(
  localMeta: SyncRecordVersionMeta,
  remoteMeta: SyncRecordVersionMeta,
): ConflictResolutionDecision {
  if (localMeta.table !== remoteMeta.table || localMeta.id !== remoteMeta.id) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      'Conflict resolution requires matching table and record id.',
    );
  }

  const localDeleted = localMeta.deletedAt !== null;
  const remoteDeleted = remoteMeta.deletedAt !== null;

  // Tombstone precedence: soft-delete wins if at least as recent as the peer's mutation.
  if (localDeleted && !remoteDeleted) {
    if ((localMeta.deletedAt as string) >= remoteMeta.updatedAt) {
      return {
        table: localMeta.table,
        id: localMeta.id,
        winner: 'local',
        winningOperation: 'delete',
        reason: 'tombstone_precedence',
        localUpdatedAt: localMeta.updatedAt,
        remoteUpdatedAt: remoteMeta.updatedAt,
        localDeletedAt: localMeta.deletedAt,
        remoteDeletedAt: remoteMeta.deletedAt,
      };
    }
  } else if (remoteDeleted && !localDeleted) {
    if ((remoteMeta.deletedAt as string) >= localMeta.updatedAt) {
      return {
        table: localMeta.table,
        id: localMeta.id,
        winner: 'remote',
        winningOperation: 'delete',
        reason: 'tombstone_precedence',
        localUpdatedAt: localMeta.updatedAt,
        remoteUpdatedAt: remoteMeta.updatedAt,
        localDeletedAt: localMeta.deletedAt,
        remoteDeletedAt: remoteMeta.deletedAt,
      };
    }
  } else if (localDeleted && remoteDeleted) {
    const winner =
      (remoteMeta.deletedAt as string) > (localMeta.deletedAt as string) ? 'remote' : 'local';
    return {
      table: localMeta.table,
      id: localMeta.id,
      winner,
      winningOperation: 'delete',
      reason: 'tombstone_precedence',
      localUpdatedAt: localMeta.updatedAt,
      remoteUpdatedAt: remoteMeta.updatedAt,
      localDeletedAt: localMeta.deletedAt,
      remoteDeletedAt: remoteMeta.deletedAt,
    };
  }

  // Last-Write-Wins by UTC ISO-8601 updatedAt
  if (localMeta.updatedAt !== remoteMeta.updatedAt) {
    const winner = remoteMeta.updatedAt > localMeta.updatedAt ? 'remote' : 'local';
    const winningMeta = winner === 'remote' ? remoteMeta : localMeta;
    return {
      table: localMeta.table,
      id: localMeta.id,
      winner,
      winningOperation: winningMeta.deletedAt ? 'delete' : 'upsert',
      reason: 'newer_updated_at',
      localUpdatedAt: localMeta.updatedAt,
      remoteUpdatedAt: remoteMeta.updatedAt,
      localDeletedAt: localMeta.deletedAt,
      remoteDeletedAt: remoteMeta.deletedAt,
    };
  }

  // Tie-break 1: higher monotonic sync_version
  if (localMeta.syncVersion !== remoteMeta.syncVersion) {
    const winner = remoteMeta.syncVersion > localMeta.syncVersion ? 'remote' : 'local';
    const winningMeta = winner === 'remote' ? remoteMeta : localMeta;
    return {
      table: localMeta.table,
      id: localMeta.id,
      winner,
      winningOperation: winningMeta.deletedAt ? 'delete' : 'upsert',
      reason: 'higher_sync_version',
      localUpdatedAt: localMeta.updatedAt,
      remoteUpdatedAt: remoteMeta.updatedAt,
      localDeletedAt: localMeta.deletedAt,
      remoteDeletedAt: remoteMeta.deletedAt,
    };
  }

  // Tie-break 2: deterministic lexicographical deviceId
  const localDev = localMeta.deviceId ?? '';
  const remoteDev = remoteMeta.deviceId ?? '';
  const winner = remoteDev > localDev ? 'remote' : 'local';
  const winningMeta = winner === 'remote' ? remoteMeta : localMeta;
  return {
    table: localMeta.table,
    id: localMeta.id,
    winner,
    winningOperation: winningMeta.deletedAt ? 'delete' : 'upsert',
    reason: 'device_tiebreak',
    localUpdatedAt: localMeta.updatedAt,
    remoteUpdatedAt: remoteMeta.updatedAt,
    localDeletedAt: localMeta.deletedAt,
    remoteDeletedAt: remoteMeta.deletedAt,
  };
}

export function createSyncReadinessService(
  adapter: DbAdapter = appDbAdapter,
): SyncReadinessService {
  const ensureDeviceId = async (): Promise<string> => {
    const now = utcNowIso();
    return adapter.write((txn) => getOrCreateDeviceIdTx(txn, now));
  };

  const getSyncReadinessStatus = async (): Promise<SyncReadinessStatus> => {
    const deviceId = await ensureDeviceId();

    return adapter.read(async (db) => {
      const perTable: TableSyncCount[] = [];
      let totalPendingMutations = 0;
      let totalTombstones = 0;
      let totalConflicts = 0;

      for (const table of SYNCABLE_TABLES) {
        const counts = await db.getFirstAsync<{
          dirty_cnt: number;
          tombstone_cnt: number;
          conflict_cnt: number;
          synced_cnt: number;
          total_cnt: number;
        }>(
          `SELECT
             COALESCE(SUM(CASE WHEN sync_status = 'dirty' THEN 1 ELSE 0 END), 0) AS dirty_cnt,
             COALESCE(SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS tombstone_cnt,
             COALESCE(SUM(CASE WHEN sync_status = 'conflict' THEN 1 ELSE 0 END), 0) AS conflict_cnt,
             COALESCE(SUM(CASE WHEN sync_status = 'synced' THEN 1 ELSE 0 END), 0) AS synced_cnt,
             COUNT(1) AS total_cnt
           FROM ${table};`,
        );

        const dirtyCount = counts?.dirty_cnt ?? 0;
        const tombstoneCount = counts?.tombstone_cnt ?? 0;
        const conflictCount = counts?.conflict_cnt ?? 0;
        const syncedCount = counts?.synced_cnt ?? 0;
        const totalCount = counts?.total_cnt ?? 0;

        totalPendingMutations += dirtyCount;
        totalTombstones += tombstoneCount;
        totalConflicts += conflictCount;

        perTable.push({
          table,
          dirtyCount,
          tombstoneCount,
          conflictCount,
          syncedCount,
          totalCount,
        });
      }

      const lastPrepRow = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM sync_checkpoints WHERE key = ?;',
        [CHECKPOINT_LAST_PREP],
      );
      const lastPullRow = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM sync_checkpoints WHERE key = ?;',
        [CHECKPOINT_LAST_PULL],
      );

      return {
        isOfflineOnly: true,
        cloudConfigured: false,
        conflictPolicy: 'lww_utc_updated_at_with_tombstone_precedence',
        deviceId,
        lastSnapshotAt: lastPrepRow?.value ?? null,
        lastPullCursor: lastPullRow?.value ?? null,
        totalPendingMutations,
        totalTombstones,
        totalConflicts,
        perTable,
      };
    });
  };

  const buildOutboundDeltaBatch: SyncReadinessService['buildOutboundDeltaBatch'] = async (
    options,
  ) => {
    const limitPerTable = options?.limitPerTable ?? 250;
    if (!Number.isInteger(limitPerTable) || limitPerTable < 1 || limitPerTable > 1000) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        'limitPerTable must be an integer between 1 and 1000.',
      );
    }
    const uid = options?.userIdPlaceholder?.trim() || '{firebaseUid}';
    const now = utcNowIso();
    const batchId = generateUuid();

    return adapter.write(async (txn) => {
      const deviceId = await getOrCreateDeviceIdTx(txn, now);
      const records: SyncDeltaRecord[] = [];

      for (const table of SYNCABLE_TABLES) {
        const rows = await txn.getAllAsync<Record<string, string | number | null>>(
          `SELECT * FROM ${table}
           WHERE sync_status = 'dirty'
           ORDER BY updated_at ASC, id ASC
           LIMIT ?;`,
          [limitPerTable],
        );

        for (const row of rows) {
          const id = String(row.id);
          const deletedAt = row.deleted_at !== null ? String(row.deleted_at) : null;
          const updatedAt = String(row.updated_at);
          const syncVersion = Number(row.sync_version ?? 1);
          const syncStatus = String(row.sync_status ?? 'dirty') as SyncStatus;

          records.push({
            table,
            id,
            operation: deletedAt !== null ? 'delete' : 'upsert',
            syncStatus,
            syncVersion,
            updatedAt,
            deletedAt,
            firestorePath: `users/${uid}/${table}/${id}`,
            payload: { ...row, device_id: row.device_id ?? deviceId },
          });
        }
      }

      await txn.runAsync(
        'INSERT OR REPLACE INTO sync_checkpoints (key, value, updated_at) VALUES (?, ?, ?);',
        [CHECKPOINT_LAST_PREP, now, now],
      );

      const digestSource = records
        .map((r) => `${r.table}:${r.id}:${r.syncVersion}:${r.operation}:${r.updatedAt}`)
        .join('|');

      return {
        batchId,
        generatedAt: now,
        deviceId,
        recordCount: records.length,
        records,
        watermarkChecksum: computeDeterministicChecksum(digestSource),
      };
    });
  };

  const markRecordsSynced: SyncReadinessService['markRecordsSynced'] = async (
    records,
    syncedAt,
  ) => {
    const validSyncedAt = syncedAt ?? utcNowIso();
    const allowedTables = new Set<string>(SYNCABLE_TABLES);

    return adapter.write(async (txn) => {
      let updatedCount = 0;
      for (const rec of records) {
        if (!allowedTables.has(rec.table)) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Unknown syncable table: ${String(rec.table)}.`,
          );
        }
        // Only mark synced if sync_version has not moved forward during flight
        const res = await txn.runAsync(
          `UPDATE ${rec.table}
           SET sync_status = 'synced',
               last_synced_at = ?
           WHERE id = ? AND sync_version = ?;`,
          [validSyncedAt, rec.id, rec.syncVersion],
        );
        updatedCount += res.changes;
      }
      return updatedCount;
    });
  };

  return {
    ensureDeviceId,
    getSyncReadinessStatus,
    buildOutboundDeltaBatch,
    previewConflictResolution: previewConflictResolutionPure,
    markRecordsSynced,
  };
}

export const syncReadinessService: SyncReadinessService = createSyncReadinessService();
