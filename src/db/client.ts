import * as SQLite from 'expo-sqlite';
import { AppDatabaseError } from '@/types';

export const DATABASE_NAME = 'mybudget.db';

export type SqliteExecutor = Pick<
  SQLite.SQLiteDatabase,
  'execAsync' | 'runAsync' | 'getFirstAsync' | 'getAllAsync'
>;

export interface SqliteDatabaseLike extends SqliteExecutor {
  withExclusiveTransactionAsync(task: (txn: SqliteExecutor) => Promise<void>): Promise<void>;
}

export interface DbAdapter {
  read<T>(fn: (db: SqliteExecutor) => Promise<T>): Promise<T>;
  write<T>(fn: (txn: SqliteExecutor) => Promise<T>): Promise<T>;
}

let dbInstancePromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Opens (or returns cached) SQLite connection with foreign keys, WAL mode,
 * synchronous=NORMAL, and busy_timeout=5000 enabled per DB_ARCHITECTURE.md.
 */
export async function openAppDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbInstancePromise) {
    dbInstancePromise = (async () => {
      try {
        const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
        await db.execAsync('PRAGMA foreign_keys = ON;');
        await db.execAsync('PRAGMA journal_mode = WAL;');
        await db.execAsync('PRAGMA synchronous = NORMAL;');
        await db.execAsync('PRAGMA busy_timeout = 5000;');
        return db;
      } catch (err) {
        dbInstancePromise = null;
        throw new AppDatabaseError('DB_TRANSACTION_FAILED', 'Failed to open SQLite database.', err);
      }
    })();
  }
  return dbInstancePromise;
}

/**
 * Runs a write workflow inside an exclusive SQLite transaction with automatic rollback on failure.
 */
export async function withWriteTransaction<T>(
  fn: (txn: SqliteExecutor) => Promise<T>,
  database?: SqliteDatabaseLike | SQLite.SQLiteDatabase,
): Promise<T> {
  const db = database ?? (await openAppDatabase());
  let result!: T;

  try {
    await db.withExclusiveTransactionAsync(async (txn) => {
      result = await fn(txn);
    });
    return result;
  } catch (err) {
    if (err instanceof AppDatabaseError) {
      throw err;
    }
    throw new AppDatabaseError('DB_TRANSACTION_FAILED', 'SQLite write transaction failed.', err);
  }
}

/**
 * Runs a read-only query against the active SQLite connection.
 */
export async function withReadQuery<T>(
  fn: (db: SqliteExecutor) => Promise<T>,
  database?: SqliteDatabaseLike | SQLite.SQLiteDatabase,
): Promise<T> {
  const db = database ?? (await openAppDatabase());
  try {
    return await fn(db);
  } catch (err) {
    if (err instanceof AppDatabaseError) {
      throw err;
    }
    throw new AppDatabaseError('DB_TRANSACTION_FAILED', 'SQLite read query failed.', err);
  }
}

/**
 * Creates a DbAdapter from any SqliteDatabaseLike instance (expo-sqlite or test harness).
 */
export function createDbAdapter(database?: SqliteDatabaseLike | SQLite.SQLiteDatabase): DbAdapter {
  return {
    read: (fn) => withReadQuery(fn, database),
    write: (fn) => withWriteTransaction(fn, database),
  };
}

/**
 * Default DbAdapter backed by expo-sqlite (used by repositories when no custom adapter is injected).
 */
export const appDbAdapter: DbAdapter = createDbAdapter();