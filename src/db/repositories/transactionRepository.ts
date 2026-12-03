import {
  AppDatabaseError,
  type CategoryKind,
  type CurrencyCode,
  type ITransactionRepository,
  type MinorAmount,
  type MonthlyPeriodBucket,
  type PeriodTotalsSummary,
  type Transaction,
  type TransactionFilter,
  type TransactionStatus,
  type TransactionType,
  type UUID,
} from '@/types';
import { appDbAdapter, type DbAdapter, type SqliteExecutor } from '../client';
import {
  assertCurrencyCode,
  assertIsoDate,
  assertNonEmptyString,
  assertPositiveMinorAmount,
  assertSafeMinorAmount,
  escapeSqlLike,
  generateUuid,
  mapSyncMetadata,
  utcNowIso,
  type SyncRowColumns,
} from '../utils';

interface TransactionRow extends SyncRowColumns {
  id: string;
  account_id: string;
  counterparty_account_id: string | null;
  category_id: string | null;
  type: TransactionType;
  transfer_group_id: string | null;
  transfer_leg: 'debit' | 'credit' | null;
  amount_minor: number;
  currency_code: CurrencyCode;
  fx_rate_micros: number | null;
  base_amount_minor: number | null;
  transaction_date: string;
  transaction_datetime: string;
  title: string;
  notes: string | null;
  source_name: string | null;
  status: TransactionStatus;
  recurring_rule_id: string | null;
  recurring_occurrence_id: string | null;
  savings_goal_id: string | null;
  loan_id: string | null;
  loan_installment_id: string | null;
  receipt_uri: string | null;
  receipt_mime_type: string | null;
  is_recurring_generated: number;
}

interface AccountLookupRow {
  id: string;
  name: string;
  currency_code: CurrencyCode;
  is_archived: number;
}

function mapTransactionRow(row: TransactionRow): Transaction {
  return {
    id: row.id,
    accountId: row.account_id,
    counterpartyAccountId: row.counterparty_account_id,
    categoryId: row.category_id,
    type: row.type,
    transferGroupId: row.transfer_group_id,
    transferLeg: row.transfer_leg,
    amountMinor: assertPositiveMinorAmount(row.amount_minor, 'amountMinor'),
    currencyCode: row.currency_code,
    fxRateMicros: row.fx_rate_micros,
    baseAmountMinor: row.base_amount_minor,
    transactionDate: row.transaction_date,
    transactionDatetime: row.transaction_datetime,
    title: row.title,
    notes: row.notes,
    sourceName: row.source_name,
    status: row.status,
    recurringRuleId: row.recurring_rule_id,
    recurringOccurrenceId: row.recurring_occurrence_id,
    savingsGoalId: row.savings_goal_id,
    loanId: row.loan_id,
    loanInstallmentId: row.loan_installment_id,
    receiptUri: row.receipt_uri,
    receiptMimeType: row.receipt_mime_type,
    isRecurringGenerated: row.is_recurring_generated === 1,
    ...mapSyncMetadata(row),
  };
}

async function applyAccountBalanceDelta(
  txn: SqliteExecutor,
  accountId: UUID,
  deltaMinor: MinorAmount,
  now: string,
): Promise<void> {
  assertSafeMinorAmount(deltaMinor, 'balanceDeltaMinor');
  const res = await txn.runAsync(
    `UPDATE accounts
     SET current_balance_minor = current_balance_minor + ?,
         updated_at = ?,
         sync_status = 'dirty',
         sync_version = sync_version + 1
     WHERE id = ? AND deleted_at IS NULL;`,
    [deltaMinor, now, accountId],
  );
  if (res.changes !== 1) {
    throw new AppDatabaseError('DB_NOT_FOUND', `Account ${accountId} not found for balance update.`);
  }
}

function signedBalanceDelta(
  type: TransactionType,
  transferLeg: 'debit' | 'credit' | null,
  amountMinor: MinorAmount,
): MinorAmount {
  if (type === 'income') return amountMinor;
  if (type === 'expense') return -amountMinor;
  return transferLeg === 'credit' ? amountMinor : -amountMinor;
}

export function createTransactionRepository(
  adapter: DbAdapter = appDbAdapter,
): ITransactionRepository {
  return {
    async list(filter: TransactionFilter = {}) {
      return adapter.read(async (db) => {
        const clauses = ['deleted_at IS NULL'];
        const params: (string | number)[] = [];

        if (!filter.includeVoided) {
          clauses.push("status = 'completed'");
        }
        if (filter.type === 'income_or_expense') {
          clauses.push("type IN ('income', 'expense')");
        } else if (filter.type) {
          clauses.push('type = ?');
          params.push(filter.type);
        }
        if (filter.accountId) {
          clauses.push('account_id = ?');
          params.push(filter.accountId);
        }
        if (filter.categoryId) {
          clauses.push('category_id = ?');
          params.push(filter.categoryId);
        }
        if (filter.currencyCode) {
          clauses.push('currency_code = ?');
          params.push(assertCurrencyCode(filter.currencyCode));
        }
        if (filter.fromDate) {
          clauses.push('transaction_date >= ?');
          params.push(assertIsoDate(filter.fromDate, 'fromDate'));
        }
        if (filter.toDate) {
          clauses.push('transaction_date <= ?');
          params.push(assertIsoDate(filter.toDate, 'toDate'));
        }
        if (filter.searchQuery && filter.searchQuery.trim().length > 0) {
          const escaped = `%${escapeSqlLike(filter.searchQuery.trim())}%`;
          clauses.push(
            "(title LIKE ? ESCAPE '\\' OR COALESCE(notes, '') LIKE ? ESCAPE '\\' OR COALESCE(source_name, '') LIKE ? ESCAPE '\\')",
          );
          params.push(escaped, escaped, escaped);
        }

        const limit = filter.limit ?? 100;
        const offset = filter.offset ?? 0;
        if (!Number.isInteger(limit) || limit <= 0 || limit > 1000) {
          throw new AppDatabaseError('DB_VALIDATION_ERROR', 'limit must be between 1 and 1000.');
        }
        if (!Number.isInteger(offset) || offset < 0) {
          throw new AppDatabaseError('DB_VALIDATION_ERROR', 'offset must be >= 0.');
        }

        const rows = await db.getAllAsync<TransactionRow>(
          `SELECT * FROM transactions
           WHERE ${clauses.join(' AND ')}
           ORDER BY transaction_date DESC, transaction_datetime DESC, created_at DESC
           LIMIT ? OFFSET ?;`,
          [...params, limit, offset],
        );
        return rows.map(mapTransactionRow);
      });
    },

    async getById(id: UUID) {
      return adapter.read(async (db) => {
        const row = await db.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        return row ? mapTransactionRow(row) : null;
      });
    },

    async createIncomeOrExpense(input) {
      if (input.type !== 'income' && input.type !== 'expense') {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Transaction type must be 'income' or 'expense'; received ${String(input.type)}.`,
        );
      }
      const amountMinor = assertPositiveMinorAmount(input.amountMinor, 'amountMinor');
      const transactionDate = assertIsoDate(input.transactionDate, 'transactionDate');
      const title = assertNonEmptyString(input.title, 'Transaction title');
      const now = utcNowIso();
      const transactionDatetime = input.transactionDatetime ?? now;
      const id = generateUuid();

      return adapter.write(async (txn) => {
        const account = await txn.getFirstAsync<AccountLookupRow>(
          'SELECT id, name, currency_code, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL;',
          [input.accountId],
        );
        if (!account) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Account ${input.accountId} not found.`);
        }
        if (account.is_archived === 1) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Account "${account.name}" is archived and cannot accept new transactions.`,
          );
        }

        const category = await txn.getFirstAsync<{ id: string; kind: CategoryKind }>(
          'SELECT id, kind FROM categories WHERE id = ? AND deleted_at IS NULL;',
          [input.categoryId],
        );
        if (!category) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Category ${input.categoryId} not found.`);
        }
        if (category.kind !== input.type) {
          throw new AppDatabaseError(
            'DB_CATEGORY_KIND_MISMATCH',
            `Category kind '${category.kind}' does not match transaction type '${input.type}'.`,
          );
        }

        await txn.runAsync(
          `INSERT INTO transactions (
            id, account_id, counterparty_account_id, category_id, type,
            transfer_group_id, transfer_leg, amount_minor, currency_code,
            fx_rate_micros, base_amount_minor, transaction_date, transaction_datetime,
            title, notes, source_name, status,
            recurring_rule_id, recurring_occurrence_id, savings_goal_id, loan_id, loan_installment_id,
            receipt_uri, receipt_mime_type, is_recurring_generated,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, NULL, ?, ?, NULL, NULL, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, 'completed', NULL, NULL, NULL, NULL, NULL, ?, ?, 0, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            id,
            account.id,
            category.id,
            input.type,
            amountMinor,
            account.currency_code,
            transactionDate,
            transactionDatetime,
            title,
            input.notes?.trim() || null,
            input.sourceName?.trim() || null,
            input.receiptUri ?? null,
            input.receiptMimeType ?? null,
            now,
            now,
          ],
        );

        await applyAccountBalanceDelta(
          txn,
          account.id,
          signedBalanceDelta(input.type, null, amountMinor),
          now,
        );

        const created = await txn.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ?;',
          [id],
        );
        if (!created) {
          throw new AppDatabaseError(
            'DB_TRANSACTION_FAILED',
            'Created transaction could not be read back.',
          );
        }
        return mapTransactionRow(created);
      });
    },

    async createInternalTransfer(input) {
      if (input.fromAccountId === input.toAccountId) {
        throw new AppDatabaseError(
          'DB_TRANSFER_SAME_ACCOUNT',
          'Source and destination accounts must be different for an internal transfer.',
        );
      }

      const amountMinor = assertPositiveMinorAmount(input.amountMinor, 'amountMinor');
      const transactionDate = assertIsoDate(input.transactionDate, 'transactionDate');
      const now = utcNowIso();
      const transactionDatetime = input.transactionDatetime ?? now;
      const transferGroupId = generateUuid();
      const debitId = generateUuid();
      const creditId = generateUuid();
      const notes = input.notes?.trim() || null;

      return adapter.write(async (txn) => {
        const fromAcc = await txn.getFirstAsync<AccountLookupRow>(
          'SELECT id, name, currency_code, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL;',
          [input.fromAccountId],
        );
        if (!fromAcc) {
          throw new AppDatabaseError(
            'DB_NOT_FOUND',
            `Source account ${input.fromAccountId} not found.`,
          );
        }
        if (fromAcc.is_archived === 1) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Source account "${fromAcc.name}" is archived.`,
          );
        }

        const toAcc = await txn.getFirstAsync<AccountLookupRow>(
          'SELECT id, name, currency_code, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL;',
          [input.toAccountId],
        );
        if (!toAcc) {
          throw new AppDatabaseError(
            'DB_NOT_FOUND',
            `Destination account ${input.toAccountId} not found.`,
          );
        }
        if (toAcc.is_archived === 1) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Destination account "${toAcc.name}" is archived.`,
          );
        }

        let destinationAmountMinor = amountMinor;
        let fxRateMicros: number | null = null;

        if (fromAcc.currency_code !== toAcc.currency_code) {
          if (input.destinationAmountMinor === undefined) {
            throw new AppDatabaseError(
              'DB_CURRENCY_MISMATCH',
              `Cross-currency transfer (${fromAcc.currency_code} -> ${toAcc.currency_code}) requires destinationAmountMinor.`,
            );
          }
          destinationAmountMinor = assertPositiveMinorAmount(
            input.destinationAmountMinor,
            'destinationAmountMinor',
          );
          if (input.fxRateMicros !== undefined) {
            fxRateMicros = assertPositiveMinorAmount(input.fxRateMicros, 'fxRateMicros');
          }
        }

        const title =
          input.title && input.title.trim().length > 0
            ? input.title.trim()
            : `Transfer: ${fromAcc.name} -> ${toAcc.name}`;

        await txn.runAsync(
          `INSERT INTO transactions (
            id, account_id, counterparty_account_id, category_id, type,
            transfer_group_id, transfer_leg, amount_minor, currency_code,
            fx_rate_micros, base_amount_minor, transaction_date, transaction_datetime,
            title, notes, source_name, status,
            recurring_rule_id, recurring_occurrence_id, savings_goal_id, loan_id, loan_installment_id,
            receipt_uri, receipt_mime_type, is_recurring_generated,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, ?, NULL, 'internal_transfer', ?, 'debit', ?, ?, ?, NULL, ?, ?, ?, ?, NULL, 'completed', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            debitId,
            fromAcc.id,
            toAcc.id,
            transferGroupId,
            amountMinor,
            fromAcc.currency_code,
            fxRateMicros,
            transactionDate,
            transactionDatetime,
            title,
            notes,
            now,
            now,
          ],
        );

        await txn.runAsync(
          `INSERT INTO transactions (
            id, account_id, counterparty_account_id, category_id, type,
            transfer_group_id, transfer_leg, amount_minor, currency_code,
            fx_rate_micros, base_amount_minor, transaction_date, transaction_datetime,
            title, notes, source_name, status,
            recurring_rule_id, recurring_occurrence_id, savings_goal_id, loan_id, loan_installment_id,
            receipt_uri, receipt_mime_type, is_recurring_generated,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, ?, NULL, 'internal_transfer', ?, 'credit', ?, ?, ?, NULL, ?, ?, ?, ?, NULL, 'completed', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            creditId,
            toAcc.id,
            fromAcc.id,
            transferGroupId,
            destinationAmountMinor,
            toAcc.currency_code,
            fxRateMicros,
            transactionDate,
            transactionDatetime,
            title,
            notes,
            now,
            now,
          ],
        );

        await applyAccountBalanceDelta(txn, fromAcc.id, -amountMinor, now);
        await applyAccountBalanceDelta(txn, toAcc.id, destinationAmountMinor, now);

        const debitLeg = await txn.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ?;',
          [debitId],
        );
        const creditLeg = await txn.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ?;',
          [creditId],
        );
        if (!debitLeg || !creditLeg) {
          throw new AppDatabaseError(
            'DB_TRANSACTION_FAILED',
            'Transfer legs could not be read back.',
          );
        }

        return {
          transferGroupId,
          debitLeg: mapTransactionRow(debitLeg),
          creditLeg: mapTransactionRow(creditLeg),
        };
      });
    },

    async updateIncomeOrExpense(id, patch) {
      return adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Transaction ${id} not found.`);
        }
        if (existing.type === 'internal_transfer') {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            'Internal transfers cannot be edited via updateIncomeOrExpense; delete and re-create the transfer.',
          );
        }

        const nextAccountId = patch.accountId ?? existing.account_id;
        if (nextAccountId !== existing.account_id) {
          const targetAcc = await txn.getFirstAsync<AccountLookupRow>(
            'SELECT id, name, currency_code, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL;',
            [nextAccountId],
          );
          if (!targetAcc) {
            throw new AppDatabaseError('DB_NOT_FOUND', `Account ${nextAccountId} not found.`);
          }
          if (targetAcc.is_archived === 1) {
            throw new AppDatabaseError(
              'DB_VALIDATION_ERROR',
              `Account "${targetAcc.name}" is archived.`,
            );
          }
          if (targetAcc.currency_code !== existing.currency_code) {
            throw new AppDatabaseError(
              'DB_CURRENCY_MISMATCH',
              `Cannot move ${existing.currency_code} transaction to ${targetAcc.currency_code} account.`,
            );
          }
        }

        const nextCategoryId = patch.categoryId ?? existing.category_id;
        if (!nextCategoryId) {
          throw new AppDatabaseError('DB_VALIDATION_ERROR', 'categoryId is required.');
        }
        if (nextCategoryId !== existing.category_id) {
          const cat = await txn.getFirstAsync<{ id: string; kind: CategoryKind }>(
            'SELECT id, kind FROM categories WHERE id = ? AND deleted_at IS NULL;',
            [nextCategoryId],
          );
          if (!cat) {
            throw new AppDatabaseError('DB_NOT_FOUND', `Category ${nextCategoryId} not found.`);
          }
          if (cat.kind !== existing.type) {
            throw new AppDatabaseError(
              'DB_CATEGORY_KIND_MISMATCH',
              `Category kind '${cat.kind}' does not match transaction type '${existing.type}'.`,
            );
          }
        }

        const nextAmountMinor =
          patch.amountMinor !== undefined
            ? assertPositiveMinorAmount(patch.amountMinor, 'amountMinor')
            : existing.amount_minor;
        const nextDate =
          patch.transactionDate !== undefined
            ? assertIsoDate(patch.transactionDate, 'transactionDate')
            : existing.transaction_date;
        const nextTitle =
          patch.title !== undefined
            ? assertNonEmptyString(patch.title, 'Transaction title')
            : existing.title;
        const nextNotes =
          patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes;
        const nextSourceName =
          patch.sourceName !== undefined ? patch.sourceName?.trim() || null : existing.source_name;
        const nextReceiptUri =
          patch.receiptUri !== undefined ? patch.receiptUri : existing.receipt_uri;
        const nextReceiptMime =
          patch.receiptMimeType !== undefined ? patch.receiptMimeType : existing.receipt_mime_type;

        const now = utcNowIso();

        if (existing.status === 'completed') {
          const oldDelta = signedBalanceDelta(existing.type, null, existing.amount_minor);
          const newDelta = signedBalanceDelta(existing.type, null, nextAmountMinor);

          if (nextAccountId === existing.account_id) {
            const netDelta = newDelta - oldDelta;
            if (netDelta !== 0) {
              await applyAccountBalanceDelta(txn, existing.account_id, netDelta, now);
            }
          } else {
            await applyAccountBalanceDelta(txn, existing.account_id, -oldDelta, now);
            await applyAccountBalanceDelta(txn, nextAccountId, newDelta, now);
          }
        }

        await txn.runAsync(
          `UPDATE transactions SET
            account_id = ?,
            category_id = ?,
            amount_minor = ?,
            transaction_date = ?,
            title = ?,
            notes = ?,
            source_name = ?,
            receipt_uri = ?,
            receipt_mime_type = ?,
            updated_at = ?,
            sync_status = 'dirty',
            sync_version = sync_version + 1
          WHERE id = ? AND deleted_at IS NULL;`,
          [
            nextAccountId,
            nextCategoryId,
            nextAmountMinor,
            nextDate,
            nextTitle,
            nextNotes,
            nextSourceName,
            nextReceiptUri,
            nextReceiptMime,
            now,
            id,
          ],
        );

        const updated = await txn.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ?;',
          [id],
        );
        if (!updated) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Transaction ${id} not found after update.`);
        }
        return mapTransactionRow(updated);
      });
    },

    async softDelete(id: UUID) {
      await adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Transaction ${id} not found.`);
        }

        const now = utcNowIso();

        if (existing.type === 'internal_transfer' && existing.transfer_group_id) {
          const legs = await txn.getAllAsync<TransactionRow>(
            'SELECT * FROM transactions WHERE transfer_group_id = ? AND deleted_at IS NULL;',
            [existing.transfer_group_id],
          );

          for (const leg of legs) {
            if (leg.status === 'completed') {
              const revertDelta = -signedBalanceDelta(leg.type, leg.transfer_leg, leg.amount_minor);
              await applyAccountBalanceDelta(txn, leg.account_id, revertDelta, now);
            }
            await txn.runAsync(
              `UPDATE transactions SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1 WHERE id = ?;`,
              [now, now, leg.id],
            );
          }
          return;
        }

        if (existing.status === 'completed') {
          const revertDelta = -signedBalanceDelta(existing.type, null, existing.amount_minor);
          await applyAccountBalanceDelta(txn, existing.account_id, revertDelta, now);
        }

        await txn.runAsync(
          `UPDATE transactions SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1 WHERE id = ?;`,
          [now, now, existing.id],
        );
      });
    },

    async getPeriodTotals(params): Promise<PeriodTotalsSummary> {
      const fromDate = assertIsoDate(params.fromDate, 'fromDate');
      const toDate = assertIsoDate(params.toDate, 'toDate');
      const currencyCode = assertCurrencyCode(params.currencyCode);

      return adapter.read(async (db) => {
        const clauses = [
          'deleted_at IS NULL',
          "status = 'completed'",
          'currency_code = ?',
          'transaction_date >= ?',
          'transaction_date <= ?',
        ];
        const queryParams: string[] = [currencyCode, fromDate, toDate];

        if (params.accountId) {
          clauses.push('account_id = ?');
          queryParams.push(params.accountId);
        }

        const row = await db.getFirstAsync<{
          total_income_minor: number | null;
          total_expense_minor: number | null;
          transfer_volume_minor: number | null;
        }>(
          `SELECT
            COALESCE(SUM(CASE WHEN type = 'income' THEN amount_minor ELSE 0 END), 0) AS total_income_minor,
            COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_minor ELSE 0 END), 0) AS total_expense_minor,
            COALESCE(SUM(CASE WHEN type = 'internal_transfer' AND transfer_leg = 'debit' THEN amount_minor ELSE 0 END), 0) AS transfer_volume_minor
           FROM transactions
           WHERE ${clauses.join(' AND ')};`,
          queryParams,
        );

        const totalIncomeMinor = assertSafeMinorAmount(
          row?.total_income_minor ?? 0,
          'totalIncomeMinor',
        );
        const totalExpenseMinor = assertSafeMinorAmount(
          row?.total_expense_minor ?? 0,
          'totalExpenseMinor',
        );
        const internalTransferVolumeMinor = assertSafeMinorAmount(
          row?.transfer_volume_minor ?? 0,
          'internalTransferVolumeMinor',
        );

        return {
          totalIncomeMinor,
          totalExpenseMinor,
          netCashflowMinor: assertSafeMinorAmount(
            totalIncomeMinor - totalExpenseMinor,
            'netCashflowMinor',
          ),
          internalTransferVolumeMinor,
        };
      });
    },

    async getMonthlySummary(params): Promise<MonthlyPeriodBucket[]> {
      if (!Number.isInteger(params.year) || params.year < 1970 || params.year > 9999) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid year: ${String(params.year)}.`);
      }
      const currencyCode = assertCurrencyCode(params.currencyCode);
      const fromDate = `${params.year}-01-01`;
      const toDate = `${params.year}-12-31`;

      return adapter.read(async (db) => {
        const clauses = [
          'deleted_at IS NULL',
          "status = 'completed'",
          'currency_code = ?',
          'transaction_date >= ?',
          'transaction_date <= ?',
        ];
        const queryParams: string[] = [currencyCode, fromDate, toDate];

        if (params.accountId) {
          clauses.push('account_id = ?');
          queryParams.push(params.accountId);
        }

        const rows = await db.getAllAsync<{
          month: string;
          total_income_minor: number;
          total_expense_minor: number;
          transfer_volume_minor: number;
        }>(
          `SELECT
            substr(transaction_date, 1, 7) AS month,
            COALESCE(SUM(CASE WHEN type = 'income' THEN amount_minor ELSE 0 END), 0) AS total_income_minor,
            COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_minor ELSE 0 END), 0) AS total_expense_minor,
            COALESCE(SUM(CASE WHEN type = 'internal_transfer' AND transfer_leg = 'debit' THEN amount_minor ELSE 0 END), 0) AS transfer_volume_minor
           FROM transactions
           WHERE ${clauses.join(' AND ')}
           GROUP BY substr(transaction_date, 1, 7)
           ORDER BY month ASC;`,
          queryParams,
        );

        return rows.map((r) => {
          const totalIncomeMinor = assertSafeMinorAmount(
            r.total_income_minor,
            'totalIncomeMinor',
          );
          const totalExpenseMinor = assertSafeMinorAmount(
            r.total_expense_minor,
            'totalExpenseMinor',
          );
          return {
            month: r.month,
            totalIncomeMinor,
            totalExpenseMinor,
            netCashflowMinor: assertSafeMinorAmount(
              totalIncomeMinor - totalExpenseMinor,
              'netCashflowMinor',
            ),
            internalTransferVolumeMinor: assertSafeMinorAmount(
              r.transfer_volume_minor,
              'internalTransferVolumeMinor',
            ),
          };
        });
      });
    },
  };
}

export const transactionRepository: ITransactionRepository = createTransactionRepository();