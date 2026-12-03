import type { IsoDateTimeString, SyncStatus } from '@/types';

export const SYNCABLE_TABLES = [
  'app_settings',
  'accounts',
  'categories',
  'transactions',
  'budgets',
  'recurring_rules',
  'recurring_occurrences',
  'savings_goals',
  'savings_contributions',
  'loans',
  'loan_installments',
] as const;

export type SyncableTableName = (typeof SYNCABLE_TABLES)[number];

export interface TableSyncCount {
  table: SyncableTableName;
  dirtyCount: number;
  tombstoneCount: number;
  conflictCount: number;
  syncedCount: number;
  totalCount: number;
}

export interface SyncReadinessStatus {
  isOfflineOnly: true;
  cloudConfigured: false;
  conflictPolicy: 'lww_utc_updated_at_with_tombstone_precedence';
  deviceId: string;
  lastSnapshotAt: IsoDateTimeString | null;
  lastPullCursor: IsoDateTimeString | null;
  totalPendingMutations: number;
  totalTombstones: number;
  totalConflicts: number;
  perTable: TableSyncCount[];
}

export interface SyncDeltaRecord {
  table: SyncableTableName;
  id: string;
  operation: 'upsert' | 'delete';
  syncStatus: SyncStatus;
  syncVersion: number;
  updatedAt: IsoDateTimeString;
  deletedAt: IsoDateTimeString | null;
  firestorePath: string;
  payload: Record<string, string | number | null>;
}

export interface SyncDeltaBatch {
  batchId: string;
  generatedAt: IsoDateTimeString;
  deviceId: string;
  recordCount: number;
  records: SyncDeltaRecord[];
  watermarkChecksum: string;
}

export interface SyncRecordVersionMeta {
  table: SyncableTableName;
  id: string;
  updatedAt: IsoDateTimeString;
  deletedAt: IsoDateTimeString | null;
  syncVersion: number;
  deviceId: string | null;
}

export interface ConflictResolutionDecision {
  table: SyncableTableName;
  id: string;
  winner: 'local' | 'remote';
  winningOperation: 'upsert' | 'delete';
  reason:
    | 'tombstone_precedence'
    | 'newer_updated_at'
    | 'higher_sync_version'
    | 'device_tiebreak';
  localUpdatedAt: IsoDateTimeString;
  remoteUpdatedAt: IsoDateTimeString;
  localDeletedAt: IsoDateTimeString | null;
  remoteDeletedAt: IsoDateTimeString | null;
}

export interface SyncReadinessService {
  ensureDeviceId(): Promise<string>;
  getSyncReadinessStatus(): Promise<SyncReadinessStatus>;
  buildOutboundDeltaBatch(options?: {
    limitPerTable?: number;
    userIdPlaceholder?: string;
  }): Promise<SyncDeltaBatch>;
  previewConflictResolution(
    localMeta: SyncRecordVersionMeta,
    remoteMeta: SyncRecordVersionMeta,
  ): ConflictResolutionDecision;
  markRecordsSynced(
    records: Array<{ table: SyncableTableName; id: string; syncVersion: number }>,
    syncedAt?: IsoDateTimeString,
  ): Promise<number>;
}
