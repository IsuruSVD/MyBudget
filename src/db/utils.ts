import {
  AppDatabaseError,
  type CurrencyCode,
  type IsoDateString,
  type IsoDateTimeString,
  type MinorAmount,
  type MonthKey,
  type SyncMetadata,
  type SyncStatus,
  type UUID,
} from '@/types';
import { CURRENCY_CONFIGS, assertSafeMinorInteger } from '@/utils/currency';

export function utcNowIso(): IsoDateTimeString {
  return new Date().toISOString();
}

export function generateUuid(): UUID {
  const webCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (webCrypto && typeof webCrypto.randomUUID === 'function') {
    return webCrypto.randomUUID();
  }

  try {
    // Lazy require avoids loading React Native native modules during Node-only tests.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expoCrypto = require('expo-crypto') as { randomUUID?: () => string };
    if (typeof expoCrypto.randomUUID === 'function') {
      return expoCrypto.randomUUID();
    }
  } catch {
    // Fall through to RFC 4122 v4 fallback.
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function assertNonEmptyString(value: string, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', `${label} must be a non-empty string.`);
  }
  return value.trim();
}

export function assertCurrencyCode(code: string): CurrencyCode {
  if (!(code in CURRENCY_CONFIGS)) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', `Unsupported currency code: ${code}.`);
  }
  return code as CurrencyCode;
}

export function assertPositiveMinorAmount(value: number, label = 'amountMinor'): MinorAmount {
  try {
    const safe = assertSafeMinorInteger(value, label);
    if (safe <= 0) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        `${label} must be greater than zero; received ${safe}.`,
      );
    }
    return safe;
  } catch (err) {
    if (err instanceof AppDatabaseError) throw err;
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      err instanceof Error ? err.message : `${label} must be a safe integer.`,
      err,
    );
  }
}

export function assertSafeMinorAmount(value: number, label = 'amountMinor'): MinorAmount {
  try {
    return assertSafeMinorInteger(value, label);
  } catch (err) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      err instanceof Error ? err.message : `${label} must be a safe integer.`,
      err,
    );
  }
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

export function assertIsoDate(value: string, label = 'date'): IsoDateString {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `${label} must be formatted as YYYY-MM-DD; received "${value}".`,
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `${label} is not a valid civil calendar date: "${value}".`,
    );
  }
  return value;
}

export function assertMonthKey(value: string, label = 'month'): MonthKey {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `${label} must be formatted as YYYY-MM; received "${value}".`,
    );
  }
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', `${label} has invalid month: "${value}".`);
  }
  return value;
}

export interface SyncRowColumns {
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  sync_status: SyncStatus;
  sync_version: number;
  last_synced_at: string | null;
  device_id: string | null;
}

export function mapSyncMetadata(row: SyncRowColumns): SyncMetadata {
  return {
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    syncStatus: row.sync_status,
    syncVersion: row.sync_version,
    lastSyncedAt: row.last_synced_at,
    deviceId: row.device_id,
  };
}

export function escapeSqlLike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}