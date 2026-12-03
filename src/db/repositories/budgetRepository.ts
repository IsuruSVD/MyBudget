import {
  AppDatabaseError,
  type Bps,
  type BudgetWithUtilization,
  type CategoryKind,
  type CurrencyCode,
  type IBudgetRepository,
  type MinorAmount,
  type MonthKey,
  type UUID,
} from '@/types';
import { getMonthBounds } from '@/utils/calendarMath';
import { appDbAdapter, type DbAdapter, type SqliteExecutor } from '../client';
import {
  assertCurrencyCode,
  assertMonthKey,
  assertPositiveMinorAmount,
  assertSafeMinorAmount,
  generateUuid,
  mapSyncMetadata,
  utcNowIso,
  type SyncRowColumns,
} from '../utils';

interface BudgetJoinRow extends SyncRowColumns {
  id: string;
  category_id: string | null;
  category_name: string | null;
  budget_month: string;
  limit_minor: number;
  currency_code: CurrencyCode;
  warning_threshold_bps: number;
  rollover_enabled: number;
  notes: string | null;
}

export interface BudgetUtilizationSummary {
  budgetMonth: MonthKey;
  currencyCode: CurrencyCode;
  overallBudget: BudgetWithUtilization | null;
  categoryBudgets: BudgetWithUtilization[];
  totalCategoryLimitsMinor: MinorAmount;
  totalCategorySpentMinor: MinorAmount;
  totalMonthlyExpenseMinor: MinorAmount;
  warningCount: number;
  exceededCount: number;
}

export interface BudgetRepository extends IBudgetRepository {
  createOrUpdateBudget: IBudgetRepository['upsertMonthlyBudget'];
  listBudgetsForMonth: IBudgetRepository['listMonthBudgets'];
  getBudgetUtilizationSummary(
    budgetMonth: MonthKey,
    currencyCode: CurrencyCode,
  ): Promise<BudgetUtilizationSummary>;
  softDeleteBudget: IBudgetRepository['softDelete'];
}

function divRoundHalfUpBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'Denominator must be > 0.');
  }
  const absNum = numerator < 0n ? -numerator : numerator;
  const quotient = (absNum * 2n + denominator) / (denominator * 2n);
  const signed = numerator < 0n ? -quotient : quotient;
  return assertSafeMinorAmount(Number(signed), 'utilizationBps');
}

function computeBudgetStatusFlag(
  spentMinor: MinorAmount,
  limitMinor: MinorAmount,
  utilizationBps: Bps,
  warningThresholdBps: Bps,
): 'on_track' | 'warning' | 'exceeded' {
  if (spentMinor >= limitMinor) {
    return 'exceeded';
  }
  if (utilizationBps >= warningThresholdBps) {
    return 'warning';
  }
  return 'on_track';
}

function validateWarningThresholdBps(bps: number | undefined): Bps {
  const value = bps ?? 8000;
  if (!Number.isInteger(value) || value < 100 || value > 10000) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `warningThresholdBps must be an integer between 100 and 10000; received ${String(value)}.`,
    );
  }
  return value;
}

async function loadMonthExpenseBreakdown(
  db: SqliteExecutor,
  budgetMonth: MonthKey,
  currencyCode: CurrencyCode,
): Promise<{ totalExpenseMinor: MinorAmount; byCategory: Map<UUID, MinorAmount> }> {
  const { fromDate, toDate } = getMonthBounds(budgetMonth);
  const rows = await db.getAllAsync<{ category_id: string; amount_minor: number }>(
    `SELECT category_id, amount_minor
     FROM transactions
     WHERE deleted_at IS NULL
       AND status = 'completed'
       AND type = 'expense'
       AND currency_code = ?
       AND transaction_date >= ?
       AND transaction_date <= ?;`,
    [currencyCode, fromDate, toDate],
  );

  let totalBig = 0n;
  const catTotalsBig = new Map<UUID, bigint>();

  for (const row of rows) {
    const amt = BigInt(assertSafeMinorAmount(row.amount_minor, 'amountMinor'));
    totalBig += amt;
    if (row.category_id) {
      catTotalsBig.set(row.category_id, (catTotalsBig.get(row.category_id) ?? 0n) + amt);
    }
  }

  const byCategory = new Map<UUID, MinorAmount>();
  for (const [catId, sumBig] of catTotalsBig.entries()) {
    byCategory.set(catId, assertSafeMinorAmount(Number(sumBig), 'categorySpentMinor'));
  }

  return {
    totalExpenseMinor: assertSafeMinorAmount(Number(totalBig), 'totalExpenseMinor'),
    byCategory,
  };
}

function buildBudgetWithUtilization(
  row: BudgetJoinRow,
  totalExpenseMinor: MinorAmount,
  byCategory: Map<UUID, MinorAmount>,
): BudgetWithUtilization {
  const limitMinor = assertPositiveMinorAmount(row.limit_minor, 'limitMinor');
  const spentMinor =
    row.category_id === null
      ? totalExpenseMinor
      : (byCategory.get(row.category_id) ?? 0);
  const remainingMinor = assertSafeMinorAmount(limitMinor - spentMinor, 'remainingMinor');
  const utilizationBps = divRoundHalfUpBigInt(BigInt(spentMinor) * 10000n, BigInt(limitMinor));
  const warningThresholdBps = row.warning_threshold_bps;

  return {
    id: row.id,
    categoryId: row.category_id,
    categoryName: row.category_name,
    budgetMonth: row.budget_month,
    limitMinor,
    spentMinor,
    remainingMinor,
    utilizationBps,
    warningThresholdBps,
    statusFlag: computeBudgetStatusFlag(
      spentMinor,
      limitMinor,
      utilizationBps,
      warningThresholdBps,
    ),
    currencyCode: row.currency_code,
    rolloverEnabled: row.rollover_enabled === 1,
    notes: row.notes,
    ...mapSyncMetadata(row),
  };
}

export function createBudgetRepository(adapter: DbAdapter = appDbAdapter): BudgetRepository {
  const upsertMonthlyBudget: IBudgetRepository['upsertMonthlyBudget'] = async (input) => {
    const budgetMonth = assertMonthKey(input.budgetMonth, 'budgetMonth');
    const limitMinor = assertPositiveMinorAmount(input.limitMinor, 'limitMinor');
    const currencyCode = assertCurrencyCode(input.currencyCode);
    const warningThresholdBps = validateWarningThresholdBps(input.warningThresholdBps);
    const rolloverEnabled = input.rolloverEnabled ? 1 : 0;
    const notes = input.notes?.trim() || null;
    const now = utcNowIso();

    return adapter.write(async (txn) => {
      if (input.categoryId !== null) {
        const category = await txn.getFirstAsync<{ id: string; kind: CategoryKind }>(
          'SELECT id, kind FROM categories WHERE id = ? AND deleted_at IS NULL;',
          [input.categoryId],
        );
        if (!category) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Category ${input.categoryId} not found.`);
        }
        if (category.kind !== 'expense') {
          throw new AppDatabaseError(
            'DB_CATEGORY_KIND_MISMATCH',
            'Monthly budgets can only target expense categories or overall monthly spending.',
          );
        }
      }

      const existing = await txn.getFirstAsync<{ id: string }>(
        `SELECT id FROM budgets
         WHERE budget_month = ?
           AND COALESCE(category_id, '__OVERALL__') = COALESCE(?, '__OVERALL__')
           AND currency_code = ?
           AND deleted_at IS NULL;`,
        [budgetMonth, input.categoryId, currencyCode],
      );

      let targetId: string;
      if (existing) {
        targetId = existing.id;
        await txn.runAsync(
          `UPDATE budgets
           SET limit_minor = ?,
               warning_threshold_bps = ?,
               rollover_enabled = ?,
               notes = ?,
               updated_at = ?,
               sync_status = 'dirty',
               sync_version = sync_version + 1
           WHERE id = ?;`,
          [limitMinor, warningThresholdBps, rolloverEnabled, notes, now, targetId],
        );
      } else {
        targetId = generateUuid();
        await txn.runAsync(
          `INSERT INTO budgets (
            id, category_id, budget_month, limit_minor, currency_code,
            warning_threshold_bps, rollover_enabled, notes,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            targetId,
            input.categoryId,
            budgetMonth,
            limitMinor,
            currencyCode,
            warningThresholdBps,
            rolloverEnabled,
            notes,
            now,
            now,
          ],
        );
      }

      const row = await txn.getFirstAsync<BudgetJoinRow>(
        `SELECT b.*, c.name AS category_name
         FROM budgets b
         LEFT JOIN categories c ON c.id = b.category_id AND c.deleted_at IS NULL
         WHERE b.id = ? AND b.deleted_at IS NULL;`,
        [targetId],
      );
      if (!row) {
        throw new AppDatabaseError('DB_TRANSACTION_FAILED', 'Saved budget could not be read back.');
      }

      const breakdown = await loadMonthExpenseBreakdown(txn, budgetMonth, currencyCode);
      return buildBudgetWithUtilization(row, breakdown.totalExpenseMinor, breakdown.byCategory);
    });
  };

  const listMonthBudgets: IBudgetRepository['listMonthBudgets'] = async (
    budgetMonth,
    currencyCode,
  ) => {
    const validMonth = assertMonthKey(budgetMonth, 'budgetMonth');
    const validCurrency = assertCurrencyCode(currencyCode);

    return adapter.read(async (db) => {
      const rows = await db.getAllAsync<BudgetJoinRow>(
        `SELECT b.*, c.name AS category_name
         FROM budgets b
         LEFT JOIN categories c ON c.id = b.category_id AND c.deleted_at IS NULL
         WHERE b.deleted_at IS NULL
           AND b.budget_month = ?
           AND b.currency_code = ?
         ORDER BY CASE WHEN b.category_id IS NULL THEN 0 ELSE 1 END ASC,
                  COALESCE(c.sort_order, 0) ASC,
                  COALESCE(c.name, '') ASC;`,
        [validMonth, validCurrency],
      );

      const breakdown = await loadMonthExpenseBreakdown(db, validMonth, validCurrency);
      return rows.map((r) =>
        buildBudgetWithUtilization(r, breakdown.totalExpenseMinor, breakdown.byCategory),
      );
    });
  };

  const getBudgetUtilizationSummary = async (
    budgetMonth: MonthKey,
    currencyCode: CurrencyCode,
  ): Promise<BudgetUtilizationSummary> => {
    const validMonth = assertMonthKey(budgetMonth, 'budgetMonth');
    const validCurrency = assertCurrencyCode(currencyCode);

    return adapter.read(async (db) => {
      const rows = await db.getAllAsync<BudgetJoinRow>(
        `SELECT b.*, c.name AS category_name
         FROM budgets b
         LEFT JOIN categories c ON c.id = b.category_id AND c.deleted_at IS NULL
         WHERE b.deleted_at IS NULL
           AND b.budget_month = ?
           AND b.currency_code = ?
         ORDER BY CASE WHEN b.category_id IS NULL THEN 0 ELSE 1 END ASC,
                  COALESCE(c.sort_order, 0) ASC,
                  COALESCE(c.name, '') ASC;`,
        [validMonth, validCurrency],
      );

      const breakdown = await loadMonthExpenseBreakdown(db, validMonth, validCurrency);
      const items = rows.map((r) =>
        buildBudgetWithUtilization(r, breakdown.totalExpenseMinor, breakdown.byCategory),
      );

      const overallBudget = items.find((item) => item.categoryId === null) ?? null;
      const categoryBudgets = items.filter((item) => item.categoryId !== null);

      let limitsBig = 0n;
      let spentBig = 0n;
      let warningCount = 0;
      let exceededCount = 0;

      for (const item of categoryBudgets) {
        limitsBig += BigInt(item.limitMinor);
        spentBig += BigInt(item.spentMinor);
        if (item.statusFlag === 'warning') warningCount += 1;
        if (item.statusFlag === 'exceeded') exceededCount += 1;
      }

      return {
        budgetMonth: validMonth,
        currencyCode: validCurrency,
        overallBudget,
        categoryBudgets,
        totalCategoryLimitsMinor: assertSafeMinorAmount(
          Number(limitsBig),
          'totalCategoryLimitsMinor',
        ),
        totalCategorySpentMinor: assertSafeMinorAmount(
          Number(spentBig),
          'totalCategorySpentMinor',
        ),
        totalMonthlyExpenseMinor: breakdown.totalExpenseMinor,
        warningCount,
        exceededCount,
      };
    });
  };

  const getHistoricalComparison: IBudgetRepository['getHistoricalComparison'] = async ({
    categoryId,
    months,
    currencyCode,
  }) => {
    const validCurrency = assertCurrencyCode(currencyCode);
    const validMonths = months.map((m, idx) => assertMonthKey(m, `months[${idx}]`));

    return adapter.read(async (db) => {
      const results: Array<{
        budgetMonth: MonthKey;
        limitMinor: MinorAmount | null;
        spentMinor: MinorAmount;
      }> = [];

      for (const month of validMonths) {
        const budgetRow = await db.getFirstAsync<{ limit_minor: number }>(
          `SELECT limit_minor FROM budgets
           WHERE deleted_at IS NULL
             AND budget_month = ?
             AND COALESCE(category_id, '__OVERALL__') = COALESCE(?, '__OVERALL__')
             AND currency_code = ?;`,
          [month, categoryId, validCurrency],
        );

        const { fromDate, toDate } = getMonthBounds(month);
        const txRows = await db.getAllAsync<{ amount_minor: number }>(
          categoryId === null
            ? `SELECT amount_minor FROM transactions
               WHERE deleted_at IS NULL
                 AND status = 'completed'
                 AND type = 'expense'
                 AND currency_code = ?
                 AND transaction_date >= ?
                 AND transaction_date <= ?;`
            : `SELECT amount_minor FROM transactions
               WHERE deleted_at IS NULL
                 AND status = 'completed'
                 AND type = 'expense'
                 AND currency_code = ?
                 AND category_id = ?
                 AND transaction_date >= ?
                 AND transaction_date <= ?;`,
          categoryId === null
            ? [validCurrency, fromDate, toDate]
            : [validCurrency, categoryId, fromDate, toDate],
        );

        let spentBig = 0n;
        for (const r of txRows) {
          spentBig += BigInt(assertSafeMinorAmount(r.amount_minor, 'amountMinor'));
        }

        results.push({
          budgetMonth: month,
          limitMinor:
            budgetRow !== null
              ? assertPositiveMinorAmount(budgetRow.limit_minor, 'limitMinor')
              : null,
          spentMinor: assertSafeMinorAmount(Number(spentBig), 'spentMinor'),
        });
      }

      return results;
    });
  };

  const softDelete: IBudgetRepository['softDelete'] = async (id: UUID) => {
    await adapter.write(async (txn) => {
      const existing = await txn.getFirstAsync<{ id: string }>(
        'SELECT id FROM budgets WHERE id = ? AND deleted_at IS NULL;',
        [id],
      );
      if (!existing) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Budget ${id} not found.`);
      }

      const now = utcNowIso();
      await txn.runAsync(
        `UPDATE budgets
         SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
         WHERE id = ?;`,
        [now, now, id],
      );
    });
  };

  return {
    upsertMonthlyBudget,
    createOrUpdateBudget: upsertMonthlyBudget,
    listMonthBudgets,
    listBudgetsForMonth: listMonthBudgets,
    getBudgetUtilizationSummary,
    getHistoricalComparison,
    softDelete,
    softDeleteBudget: softDelete,
  };
}

export const budgetRepository: BudgetRepository = createBudgetRepository();