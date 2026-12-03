/**
 * Core domain types & error contracts for MyBudget.
 * Aligned with docs/DB_ARCHITECTURE.md (MB-004) and docs/UIUX_DESIGN_SPEC.md (MB-003).
 */

export type CurrencyCode = 'LKR' | 'AUD' | 'USD' | 'EUR' | 'GBP' | 'JPY';

/** Integer minor currency unit (e.g., LKR cents/paisa). NEVER raw floating-point. */
export type MinorAmount = number;

/** Integer basis points (10000 = 100.00%, 8000 = 80.00%). NEVER float. */
export type Bps = number;

/** Integer micros for FX rates (1_000_000 = 1.000000). NEVER float. */
export type Micros = number;

/** Civil calendar date 'YYYY-MM-DD' */
export type IsoDateString = string;

/** Month key 'YYYY-MM' */
export type MonthKey = string;

/** UTC ISO-8601 timestamp 'YYYY-MM-DDTHH:mm:ss.sssZ' */
export type IsoDateTimeString = string;

export type UUID = string;

export type SyncStatus = 'dirty' | 'synced' | 'conflict';

export interface SyncMetadata {
  createdAt: IsoDateTimeString;
  updatedAt: IsoDateTimeString;
  deletedAt: IsoDateTimeString | null;
  syncStatus: SyncStatus;
  syncVersion: number;
  lastSyncedAt: IsoDateTimeString | null;
  deviceId: string | null;
}

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export type AccountType = 'bank' | 'cash' | 'savings' | 'digital_wallet';
export type CategoryKind = 'income' | 'expense';
export type TransactionType = 'income' | 'expense' | 'internal_transfer';
export type TransactionStatus = 'completed' | 'voided';
export type RecurrenceFrequency =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'semi_annual'
  | 'yearly'
  | 'custom';
export type RecurrenceCustomUnit = 'day' | 'week' | 'month' | 'year';
export type RecordingMode = 'manual_confirm' | 'auto_record';
export type OccurrenceStatus = 'projected' | 'due' | 'snoozed' | 'paid' | 'skipped' | 'cancelled';
export type SavingsGoalStatus = 'active' | 'completed' | 'paused' | 'archived';
export type LoanDirection = 'borrowed' | 'lent';
export type LoanStatus = 'active' | 'settled' | 'defaulted' | 'written_off';
export type LoanInstallmentStatus = 'pending' | 'partial' | 'paid' | 'overdue' | 'waived';

export type DbErrorCode =
  | 'DB_VALIDATION_ERROR'
  | 'DB_CONSTRAINT_VIOLATION'
  | 'DB_NOT_FOUND'
  | 'DB_DUPLICATE_OCCURRENCE'
  | 'DB_TRANSFER_SAME_ACCOUNT'
  | 'DB_CURRENCY_MISMATCH'
  | 'DB_CATEGORY_KIND_MISMATCH'
  | 'DB_INTEGRITY_MISMATCH'
  | 'DB_TRANSACTION_FAILED';

export class AppDatabaseError extends Error {
  public readonly code: DbErrorCode;
  public readonly causeDetail?: unknown;

  constructor(code: DbErrorCode, message: string, causeDetail?: unknown) {
    super(message);
    this.name = 'AppDatabaseError';
    this.code = code;
    this.causeDetail = causeDetail;
  }
}

export interface CurrencyConfig {
  code: CurrencyCode;
  name: string;
  symbol: string;
  minorUnitDigits: number;
  locale: string;
  isPrimarySupported: boolean;
}