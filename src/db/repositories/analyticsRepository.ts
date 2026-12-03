import {
  AppDatabaseError,
  type AccountBalanceHistoryPointDTO,
  type AccountBalanceSnapshotDTO,
  type AccountType,
  type AnalyticsReadRepository,
  type CashflowReportBucketDTO,
  type CategoryBreakdownReportItemDTO,
  type CategoryKind,
  type CategoryMonthlySpendDTO,
  type CurrencyCode,
  type IsoDateString,
  type LoanCommitmentDTO,
  type LoanDirection,
  type MinorAmount,
  type MonthKey,
  type MonthlyCashflowBucketDTO,
  type RecordingMode,
  type RecurrenceCustomUnit,
  type RecurrenceFrequency,
  type ReportGranularity,
  type SavingsCommitmentDTO,
  type SavingsGrowthPointDTO,
  type ScheduledRecurringCommitmentDTO,
  type TransactionType,
  type UUID,
} from '@/types';
import {
  addMonthsClamped,
  civilFromDays,
  computeNextScheduledDate,
  daysFromCivil,
  formatCivilDate,
  getMonthBounds,
  parseCivilDate,
  parseMonthKey,
} from '@/utils/calendarMath';
import { appDbAdapter, type DbAdapter } from '../client';
import {
  assertCurrencyCode,
  assertIsoDate,
  assertMonthKey,
  assertPositiveMinorAmount,
  assertSafeMinorAmount,
  utcNowIso,
} from '../utils';

function divRoundHalfUpBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) return 0;
  const absNum = numerator < 0n ? -numerator : numerator;
  const quotient = (absNum * 2n + denominator) / (denominator * 2n);
  const signed = numerator < 0n ? -quotient : quotient;
  return assertSafeMinorAmount(Number(signed), 'shareBps');
}

function enumerateMonthKeys(fromMonth: MonthKey, toMonth: MonthKey): MonthKey[] {
  const start = parseMonthKey(fromMonth);
  const end = parseMonthKey(toMonth);
  if (fromMonth > toMonth) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `fromMonth (${fromMonth}) must be <= toMonth (${toMonth}).`,
    );
  }
  const result: MonthKey[] = [];
  let y = start.year;
  let m = start.month;
  let guard = 0;
  while ((y < end.year || (y === end.year && m <= end.month)) && guard < 240) {
    guard += 1;
    result.push(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
    const next = addMonthsClamped(y, m, 1, 1);
    y = next.year;
    m = next.month;
  }
  return result;
}

function getMondayStartWeek(isoDate: IsoDateString): {
  weekStart: IsoDateString;
  weekEnd: IsoDateString;
} {
  const { year, month, day } = parseCivilDate(isoDate);
  const epochDay = daysFromCivil(year, month, day);
  // 1970-01-01 was Thursday (day index 3 if Monday=0). ((epochDay + 3) % 7 + 7) % 7 gives 0..6 (Mon..Sun).
  const dowFromMon = (((epochDay + 3) % 7) + 7) % 7;
  const startEpoch = epochDay - dowFromMon;
  const startParts = civilFromDays(startEpoch);
  const endParts = civilFromDays(startEpoch + 6);
  return {
    weekStart: formatCivilDate(startParts.year, startParts.month, startParts.day),
    weekEnd: formatCivilDate(endParts.year, endParts.month, endParts.day),
  };
}

export function createAnalyticsRepository(
  adapter: DbAdapter = appDbAdapter,
): AnalyticsReadRepository {
  return {
    async getAccountBalanceSnapshot(currencyCode: CurrencyCode): Promise<AccountBalanceSnapshotDTO> {
      const validCurrency = assertCurrencyCode(currencyCode);
      const asOfDatetime = utcNowIso();

      return adapter.read(async (db) => {
        const rows = await db.getAllAsync<{
          id: string;
          name: string;
          account_type: AccountType;
          current_balance_minor: number;
          include_in_total_balance: number;
          include_in_available_balance: number;
        }>(
          `SELECT id, name, account_type, current_balance_minor,
                  include_in_total_balance, include_in_available_balance
           FROM accounts
           WHERE deleted_at IS NULL AND is_archived = 0 AND currency_code = ?
           ORDER BY sort_order ASC, name ASC;`,
          [validCurrency],
        );

        let totalBig = 0n;
        let availableBig = 0n;
        let savingsBig = 0n;

        const accounts = rows.map((row) => {
          const bal = assertSafeMinorAmount(row.current_balance_minor, 'currentBalanceMinor');
          const balBig = BigInt(bal);
          const includeInTotalBalance = row.include_in_total_balance === 1;
          const includeInAvailableBalance = row.include_in_available_balance === 1;

          if (includeInTotalBalance) totalBig += balBig;
          if (includeInAvailableBalance) availableBig += balBig;
          if (row.account_type === 'savings') savingsBig += balBig;

          return {
            accountId: row.id,
            name: row.name,
            accountType: row.account_type,
            currentBalanceMinor: bal,
            includeInTotalBalance,
            includeInAvailableBalance,
          };
        });

        return {
          currencyCode: validCurrency,
          asOfDatetime,
          totalBalanceMinor: assertSafeMinorAmount(Number(totalBig), 'totalBalanceMinor'),
          availableBalanceMinor: assertSafeMinorAmount(
            Number(availableBig),
            'availableBalanceMinor',
          ),
          savingsBalanceMinor: assertSafeMinorAmount(Number(savingsBig), 'savingsBalanceMinor'),
          accounts,
        };
      });
    },

    async getMonthlyCashflowSeries({ fromMonth, toMonth, currencyCode }) {
      const validFrom = assertMonthKey(fromMonth, 'fromMonth');
      const validTo = assertMonthKey(toMonth, 'toMonth');
      const validCurrency = assertCurrencyCode(currencyCode);
      const months = enumerateMonthKeys(validFrom, validTo);
      const fromDate = getMonthBounds(validFrom).fromDate;
      const toDate = getMonthBounds(validTo).toDate;

      return adapter.read(async (db) => {
        const rows = await db.getAllAsync<{
          month: string;
          type: TransactionType;
          transfer_leg: 'debit' | 'credit' | null;
          is_recurring_generated: number;
          loan_id: string | null;
          amount_minor: number;
        }>(
          `SELECT substr(transaction_date, 1, 7) AS month,
                  type, transfer_leg, is_recurring_generated, loan_id, amount_minor
           FROM transactions
           WHERE deleted_at IS NULL
             AND status = 'completed'
             AND currency_code = ?
             AND transaction_date >= ?
             AND transaction_date <= ?;`,
          [validCurrency, fromDate, toDate],
        );

        const accMap = new Map<
          MonthKey,
          {
            varInc: bigint;
            recInc: bigint;
            loanInc: bigint;
            varExp: bigint;
            recExp: bigint;
            loanExp: bigint;
            trfVol: bigint;
            txCount: number;
          }
        >();

        for (const m of months) {
          accMap.set(m, {
            varInc: 0n,
            recInc: 0n,
            loanInc: 0n,
            varExp: 0n,
            recExp: 0n,
            loanExp: 0n,
            trfVol: 0n,
            txCount: 0,
          });
        }

        for (const r of rows) {
          const bucket = accMap.get(r.month);
          if (!bucket) continue;
          const amt = BigInt(assertPositiveMinorAmount(r.amount_minor, 'amountMinor'));

          if (r.type === 'income') {
            bucket.txCount += 1;
            if (r.loan_id !== null) bucket.loanInc += amt;
            else if (r.is_recurring_generated === 1) bucket.recInc += amt;
            else bucket.varInc += amt;
          } else if (r.type === 'expense') {
            bucket.txCount += 1;
            if (r.loan_id !== null) bucket.loanExp += amt;
            else if (r.is_recurring_generated === 1) bucket.recExp += amt;
            else bucket.varExp += amt;
          } else if (r.type === 'internal_transfer' && r.transfer_leg === 'debit') {
            bucket.trfVol += amt;
          }
        }

        return months.map((month): MonthlyCashflowBucketDTO => {
          const b = accMap.get(month)!;
          const totalInc = b.varInc + b.recInc + b.loanInc;
          const totalExp = b.varExp + b.recExp + b.loanExp;
          return {
            month,
            currencyCode: validCurrency,
            totalIncomeMinor: assertSafeMinorAmount(Number(totalInc), 'totalIncomeMinor'),
            variableIncomeMinor: assertSafeMinorAmount(Number(b.varInc), 'variableIncomeMinor'),
            recurringIncomeMinor: assertSafeMinorAmount(Number(b.recInc), 'recurringIncomeMinor'),
            loanReceiptIncomeMinor: assertSafeMinorAmount(Number(b.loanInc), 'loanReceiptIncomeMinor'),
            totalExpenseMinor: assertSafeMinorAmount(Number(totalExp), 'totalExpenseMinor'),
            variableExpenseMinor: assertSafeMinorAmount(Number(b.varExp), 'variableExpenseMinor'),
            recurringExpenseMinor: assertSafeMinorAmount(Number(b.recExp), 'recurringExpenseMinor'),
            loanRepaymentExpenseMinor: assertSafeMinorAmount(
              Number(b.loanExp),
              'loanRepaymentExpenseMinor',
            ),
            netCashflowMinor: assertSafeMinorAmount(Number(totalInc - totalExp), 'netCashflowMinor'),
            internalTransferVolumeMinor: assertSafeMinorAmount(
              Number(b.trfVol),
              'internalTransferVolumeMinor',
            ),
            completedTransactionCount: b.txCount,
          };
        });
      });
    },

    async getCategorySpendHistory({ fromMonth, toMonth, currencyCode, kind }) {
      const validFrom = assertMonthKey(fromMonth, 'fromMonth');
      const validTo = assertMonthKey(toMonth, 'toMonth');
      if (validFrom > validTo) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'fromMonth must be <= toMonth.');
      }
      const validCurrency = assertCurrencyCode(currencyCode);
      if (kind !== undefined && kind !== 'income' && kind !== 'expense') {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid category kind: ${String(kind)}.`);
      }

      const fromDate = getMonthBounds(validFrom).fromDate;
      const toDate = getMonthBounds(validTo).toDate;

      return adapter.read(async (db) => {
        const clauses = [
          't.deleted_at IS NULL',
          "t.status = 'completed'",
          "t.type IN ('income', 'expense')",
          't.currency_code = ?',
          't.transaction_date >= ?',
          't.transaction_date <= ?',
        ];
        const params: string[] = [validCurrency, fromDate, toDate];
        if (kind) {
          clauses.push('c.kind = ?');
          params.push(kind);
        }

        const rows = await db.getAllAsync<{
          category_id: string;
          category_name: string;
          kind: CategoryKind;
          month: string;
          is_recurring_generated: number;
          loan_id: string | null;
          amount_minor: number;
        }>(
          `SELECT t.category_id,
                  c.name AS category_name,
                  c.kind,
                  substr(t.transaction_date, 1, 7) AS month,
                  t.is_recurring_generated,
                  t.loan_id,
                  t.amount_minor
           FROM transactions t
           INNER JOIN categories c ON c.id = t.category_id
           WHERE ${clauses.join(' AND ')};`,
          params,
        );

        const grouped = new Map<
          string,
          {
            categoryId: UUID;
            categoryName: string;
            kind: CategoryKind;
            month: MonthKey;
            varAmt: bigint;
            recAmt: bigint;
            loanAmt: bigint;
            count: number;
          }
        >();

        for (const r of rows) {
          const key = `${r.month}::${r.category_id}`;
          let entry = grouped.get(key);
          if (!entry) {
            entry = {
              categoryId: r.category_id,
              categoryName: r.category_name,
              kind: r.kind,
              month: r.month,
              varAmt: 0n,
              recAmt: 0n,
              loanAmt: 0n,
              count: 0,
            };
            grouped.set(key, entry);
          }

          const amt = BigInt(assertPositiveMinorAmount(r.amount_minor, 'amountMinor'));
          entry.count += 1;
          if (r.loan_id !== null) entry.loanAmt += amt;
          else if (r.is_recurring_generated === 1) entry.recAmt += amt;
          else entry.varAmt += amt;
        }

        return Array.from(grouped.values())
          .map((e): CategoryMonthlySpendDTO => {
            const total = e.varAmt + e.recAmt + e.loanAmt;
            return {
              categoryId: e.categoryId,
              categoryName: e.categoryName,
              kind: e.kind,
              month: e.month,
              currencyCode: validCurrency,
              variableAmountMinor: assertSafeMinorAmount(Number(e.varAmt), 'variableAmountMinor'),
              recurringAmountMinor: assertSafeMinorAmount(Number(e.recAmt), 'recurringAmountMinor'),
              loanAmountMinor: assertSafeMinorAmount(Number(e.loanAmt), 'loanAmountMinor'),
              totalAmountMinor: assertSafeMinorAmount(Number(total), 'totalAmountMinor'),
              transactionCount: e.count,
            };
          })
          .sort((a, b) =>
            a.month !== b.month
              ? a.month.localeCompare(b.month)
              : b.totalAmountMinor !== a.totalAmountMinor
                ? b.totalAmountMinor - a.totalAmountMinor
                : a.categoryName.localeCompare(b.categoryName),
          );
      });
    },

    async getScheduledRecurringCommitments({ fromDate, toDate, currencyCode }) {
      const validFrom = assertIsoDate(fromDate, 'fromDate');
      const validTo = assertIsoDate(toDate, 'toDate');
      if (validFrom > validTo) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'fromDate must be <= toDate.');
      }
      const validCurrency = assertCurrencyCode(currencyCode);

      return adapter.read(async (db) => {
        const rules = await db.getAllAsync<{
          id: string;
          title: string;
          type: 'income' | 'expense';
          account_id: string;
          category_id: string;
          category_name: string;
          amount_minor: number;
          currency_code: CurrencyCode;
          frequency: RecurrenceFrequency;
          interval_count: number;
          custom_unit: RecurrenceCustomUnit | null;
          anchor_day: number;
          anchor_month: number | null;
          start_date: string;
          next_due_date: string;
          end_date: string | null;
          recording_mode: RecordingMode;
        }>(
          `SELECT r.id, r.title, r.type, r.account_id, r.category_id,
                  c.name AS category_name,
                  r.amount_minor, r.currency_code, r.frequency, r.interval_count,
                  r.custom_unit, r.anchor_day, r.anchor_month,
                  r.start_date, r.next_due_date, r.end_date, r.recording_mode
           FROM recurring_rules r
           INNER JOIN categories c ON c.id = r.category_id
           WHERE r.deleted_at IS NULL
             AND r.is_active = 1
             AND r.currency_code = ?;`,
          [validCurrency],
        );

        const existingOccurrences = await db.getAllAsync<{
          id: string;
          recurring_rule_id: string;
          scheduled_date: string;
          effective_due_date: string;
          expected_amount_minor: number;
          status: 'projected' | 'due' | 'snoozed' | 'paid' | 'skipped' | 'cancelled';
        }>(
          `SELECT o.id, o.recurring_rule_id, o.scheduled_date, o.effective_due_date,
                  o.expected_amount_minor, o.status
           FROM recurring_occurrences o
           INNER JOIN recurring_rules r ON r.id = o.recurring_rule_id
           WHERE o.deleted_at IS NULL
             AND r.deleted_at IS NULL
             AND r.is_active = 1
             AND r.currency_code = ?;`,
          [validCurrency],
        );

        const ruleMap = new Map(rules.map((r) => [r.id, r]));
        const knownScheduledDatesByRule = new Map<UUID, Set<IsoDateString>>();
        const results: ScheduledRecurringCommitmentDTO[] = [];

        for (const occ of existingOccurrences) {
          let dateSet = knownScheduledDatesByRule.get(occ.recurring_rule_id);
          if (!dateSet) {
            dateSet = new Set();
            knownScheduledDatesByRule.set(occ.recurring_rule_id, dateSet);
          }
          dateSet.add(occ.scheduled_date);

          if (
            (occ.status === 'projected' || occ.status === 'due' || occ.status === 'snoozed') &&
            occ.effective_due_date >= validFrom &&
            occ.effective_due_date <= validTo
          ) {
            const rule = ruleMap.get(occ.recurring_rule_id);
            if (!rule) continue;
            results.push({
              ruleId: rule.id,
              occurrenceId: occ.id,
              title: rule.title,
              type: rule.type,
              accountId: rule.account_id,
              categoryId: rule.category_id,
              categoryName: rule.category_name,
              scheduledDate: occ.scheduled_date,
              effectiveDueDate: occ.effective_due_date,
              expectedAmountMinor: assertPositiveMinorAmount(
                occ.expected_amount_minor,
                'expectedAmountMinor',
              ),
              currencyCode: validCurrency,
              frequency: rule.frequency,
              recordingMode: rule.recording_mode,
              status: occ.status,
            });
          }
        }

        // Extrapolate future scheduled items beyond materialized ledger rows up to toDate
        for (const rule of rules) {
          const effectiveEnd =
            rule.end_date && rule.end_date < validTo ? rule.end_date : validTo;
          if (rule.next_due_date > effectiveEnd) continue;

          const knownDates = knownScheduledDatesByRule.get(rule.id);
          let cursor = rule.next_due_date;
          let guard = 0;

          while (cursor <= effectiveEnd && guard < 500) {
            guard += 1;
            if (!knownDates?.has(cursor) && cursor >= validFrom) {
              results.push({
                ruleId: rule.id,
                occurrenceId: null,
                title: rule.title,
                type: rule.type,
                accountId: rule.account_id,
                categoryId: rule.category_id,
                categoryName: rule.category_name,
                scheduledDate: cursor,
                effectiveDueDate: cursor,
                expectedAmountMinor: assertPositiveMinorAmount(
                  rule.amount_minor,
                  'expectedAmountMinor',
                ),
                currencyCode: validCurrency,
                frequency: rule.frequency,
                recordingMode: rule.recording_mode,
                status: 'projected',
              });
            }

            cursor = computeNextScheduledDate(
              {
                frequency: rule.frequency,
                intervalCount: rule.interval_count,
                customUnit: rule.custom_unit,
                anchorDay: rule.anchor_day,
                anchorMonth: rule.anchor_month,
              },
              cursor,
            );
          }
        }

        return results.sort((a, b) =>
          a.effectiveDueDate !== b.effectiveDueDate
            ? a.effectiveDueDate.localeCompare(b.effectiveDueDate)
            : a.scheduledDate !== b.scheduledDate
              ? a.scheduledDate.localeCompare(b.scheduledDate)
              : a.title.localeCompare(b.title),
        );
      });
    },

    async getActiveLoanCommitments({ fromDate, toDate, currencyCode }) {
      const validFrom = assertIsoDate(fromDate, 'fromDate');
      const validTo = assertIsoDate(toDate, 'toDate');
      if (validFrom > validTo) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'fromDate must be <= toDate.');
      }
      const validCurrency = assertCurrencyCode(currencyCode);

      return adapter.read(async (db) => {
        const rows = await db.getAllAsync<{
          loan_id: string;
          installment_id: string;
          direction: LoanDirection;
          title: string;
          due_date: string;
          scheduled_total_minor: number;
          paid_amount_minor: number;
          currency_code: CurrencyCode;
          status: 'pending' | 'partial' | 'overdue';
        }>(
          `SELECT l.id AS loan_id,
                  li.id AS installment_id,
                  l.direction,
                  l.title,
                  li.due_date,
                  li.scheduled_total_minor,
                  li.paid_amount_minor,
                  l.currency_code,
                  li.status
           FROM loan_installments li
           INNER JOIN loans l ON l.id = li.loan_id
           WHERE l.deleted_at IS NULL
             AND li.deleted_at IS NULL
             AND l.status = 'active'
             AND l.currency_code = ?
             AND li.status IN ('pending', 'partial', 'overdue')
             AND li.due_date >= ?
             AND li.due_date <= ?
           ORDER BY li.due_date ASC, li.installment_number ASC;`,
          [validCurrency, validFrom, validTo],
        );

        const commitments: LoanCommitmentDTO[] = [];
        for (const r of rows) {
          const remaining = assertSafeMinorAmount(
            r.scheduled_total_minor - r.paid_amount_minor,
            'remainingScheduledMinor',
          );
          if (remaining <= 0) continue;
          commitments.push({
            loanId: r.loan_id,
            installmentId: r.installment_id,
            direction: r.direction,
            title: r.title,
            dueDate: r.due_date,
            remainingScheduledMinor: remaining,
            currencyCode: r.currency_code,
            status: r.status,
          });
        }
        return commitments;
      });
    },

    async getActiveSavingsGoalTargets(currencyCode: CurrencyCode): Promise<SavingsCommitmentDTO[]> {
      const validCurrency = assertCurrencyCode(currencyCode);

      return adapter.read(async (db) => {
        const rows = await db.getAllAsync<{
          id: string;
          name: string;
          target_amount_minor: number;
          current_saved_minor: number;
          monthly_contribution_target_minor: number | null;
          target_date: string | null;
          currency_code: CurrencyCode;
        }>(
          `SELECT id, name, target_amount_minor, current_saved_minor,
                  monthly_contribution_target_minor, target_date, currency_code
           FROM savings_goals
           WHERE deleted_at IS NULL
             AND status = 'active'
             AND currency_code = ?
           ORDER BY COALESCE(target_date, '9999-12-31') ASC, created_at ASC;`,
          [validCurrency],
        );

        return rows.map((r) => {
          const target = assertPositiveMinorAmount(r.target_amount_minor, 'targetAmountMinor');
          const saved = assertSafeMinorAmount(r.current_saved_minor, 'currentSavedMinor');
          return {
            goalId: r.id,
            name: r.name,
            targetAmountMinor: target,
            currentSavedMinor: saved,
            remainingToGoalMinor: Math.max(0, target - saved),
            monthlyContributionTargetMinor:
              r.monthly_contribution_target_minor !== null
                ? assertPositiveMinorAmount(
                    r.monthly_contribution_target_minor,
                    'monthlyContributionTargetMinor',
                  )
                : null,
            targetDate: r.target_date,
            currencyCode: r.currency_code,
          };
        });
      });
    },

    async getSourceDataWatermark(): Promise<string> {
      return adapter.read(async (db) => {
        const tables = [
          ['acc', 'accounts'],
          ['tx', 'transactions'],
          ['rr', 'recurring_rules'],
          ['ro', 'recurring_occurrences'],
          ['ln', 'loans'],
          ['li', 'loan_installments'],
          ['sg', 'savings_goals'],
        ] as const;

        const parts: string[] = [];
        for (const [tag, table] of tables) {
          const row = await db.getFirstAsync<{ cnt: number; max_upd: string | null }>(
            `SELECT COUNT(1) AS cnt, MAX(updated_at) AS max_upd FROM ${table};`,
          );
          parts.push(`${tag}:${row?.cnt ?? 0}@${row?.max_upd ?? 'none'}`);
        }
        return parts.join('|');
      });
    },

    async getCashflowReport({ granularity, fromDate, toDate, currencyCode, accountId }) {
      const validFrom = assertIsoDate(fromDate, 'fromDate');
      const validTo = assertIsoDate(toDate, 'toDate');
      if (validFrom > validTo) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'fromDate must be <= toDate.');
      }
      const validCurrency = assertCurrencyCode(currencyCode);

      return adapter.read(async (db) => {
        const clauses = [
          'deleted_at IS NULL',
          "status = 'completed'",
          'currency_code = ?',
          'transaction_date >= ?',
          'transaction_date <= ?',
        ];
        const params: string[] = [validCurrency, validFrom, validTo];
        if (accountId) {
          clauses.push('account_id = ?');
          params.push(accountId);
        }

        const rows = await db.getAllAsync<{
          transaction_date: string;
          type: TransactionType;
          transfer_leg: 'debit' | 'credit' | null;
          amount_minor: number;
        }>(
          `SELECT transaction_date, type, transfer_leg, amount_minor
           FROM transactions
           WHERE ${clauses.join(' AND ')}
           ORDER BY transaction_date ASC;`,
          params,
        );

        const buckets = new Map<
          string,
          {
            periodKey: string;
            label: string;
            fromDate: IsoDateString;
            toDate: IsoDateString;
            inc: bigint;
            exp: bigint;
            trf: bigint;
            count: number;
          }
        >();

        for (const r of rows) {
          let periodKey: string;
          let label: string;
          let bFrom: IsoDateString;
          let bTo: IsoDateString;

          if (granularity === 'daily') {
            periodKey = r.transaction_date;
            label = r.transaction_date;
            bFrom = r.transaction_date;
            bTo = r.transaction_date;
          } else if (granularity === 'weekly') {
            const wk = getMondayStartWeek(r.transaction_date);
            periodKey = wk.weekStart;
            label = `${wk.weekStart}..${wk.weekEnd}`;
            bFrom = wk.weekStart;
            bTo = wk.weekEnd;
          } else if (granularity === 'monthly') {
            const monthKey = r.transaction_date.slice(0, 7);
            const bounds = getMonthBounds(monthKey);
            periodKey = monthKey;
            label = monthKey;
            bFrom = bounds.fromDate;
            bTo = bounds.toDate;
          } else {
            const yearKey = r.transaction_date.slice(0, 4);
            periodKey = yearKey;
            label = yearKey;
            bFrom = `${yearKey}-01-01`;
            bTo = `${yearKey}-12-31`;
          }

          let bucket = buckets.get(periodKey);
          if (!bucket) {
            bucket = {
              periodKey,
              label,
              fromDate: bFrom,
              toDate: bTo,
              inc: 0n,
              exp: 0n,
              trf: 0n,
              count: 0,
            };
            buckets.set(periodKey, bucket);
          }

          const amt = BigInt(assertPositiveMinorAmount(r.amount_minor, 'amountMinor'));
          if (r.type === 'income') {
            bucket.inc += amt;
            bucket.count += 1;
          } else if (r.type === 'expense') {
            bucket.exp += amt;
            bucket.count += 1;
          } else if (r.type === 'internal_transfer' && r.transfer_leg === 'debit') {
            bucket.trf += amt;
          }
        }

        return Array.from(buckets.values())
          .sort((a, b) => a.periodKey.localeCompare(b.periodKey))
          .map((b): CashflowReportBucketDTO => ({
            periodKey: b.periodKey,
            label: b.label,
            fromDate: b.fromDate,
            toDate: b.toDate,
            currencyCode: validCurrency,
            totalIncomeMinor: assertSafeMinorAmount(Number(b.inc), 'totalIncomeMinor'),
            totalExpenseMinor: assertSafeMinorAmount(Number(b.exp), 'totalExpenseMinor'),
            netCashflowMinor: assertSafeMinorAmount(Number(b.inc - b.exp), 'netCashflowMinor'),
            internalTransferVolumeMinor: assertSafeMinorAmount(
              Number(b.trf),
              'internalTransferVolumeMinor',
            ),
            transactionCount: b.count,
          }));
      });
    },

    async getCategoryBreakdownReport({
      fromDate,
      toDate,
      currencyCode,
      kind = 'expense',
      accountId,
    }): Promise<CategoryBreakdownReportItemDTO[]> {
      const validFrom = assertIsoDate(fromDate, 'fromDate');
      const validTo = assertIsoDate(toDate, 'toDate');
      if (validFrom > validTo) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'fromDate must be <= toDate.');
      }
      const validCurrency = assertCurrencyCode(currencyCode);
      if (kind !== 'income' && kind !== 'expense') {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid category kind: ${String(kind)}.`);
      }

      return adapter.read(async (db) => {
        const clauses = [
          't.deleted_at IS NULL',
          "t.status = 'completed'",
          't.type = ?',
          't.currency_code = ?',
          't.transaction_date >= ?',
          't.transaction_date <= ?',
        ];
        const params: string[] = [kind, validCurrency, validFrom, validTo];
        if (accountId) {
          clauses.push('t.account_id = ?');
          params.push(accountId);
        }

        const rows = await db.getAllAsync<{
          category_id: string;
          category_name: string;
          kind: CategoryKind;
          icon_name: string;
          color_token: string;
          amount_minor: number;
        }>(
          `SELECT t.category_id,
                  c.name AS category_name,
                  c.kind,
                  c.icon_name,
                  c.color_token,
                  t.amount_minor
           FROM transactions t
           INNER JOIN categories c ON c.id = t.category_id
           WHERE ${clauses.join(' AND ')};`,
          params,
        );

        const grouped = new Map<
          UUID,
          {
            categoryId: UUID;
            categoryName: string;
            kind: CategoryKind;
            iconName: string;
            colorToken: string;
            totalBig: bigint;
            count: number;
          }
        >();

        let grandTotalBig = 0n;
        for (const r of rows) {
          const amt = BigInt(assertPositiveMinorAmount(r.amount_minor, 'amountMinor'));
          grandTotalBig += amt;
          let entry = grouped.get(r.category_id);
          if (!entry) {
            entry = {
              categoryId: r.category_id,
              categoryName: r.category_name,
              kind: r.kind,
              iconName: r.icon_name,
              colorToken: r.color_token,
              totalBig: 0n,
              count: 0,
            };
            grouped.set(r.category_id, entry);
          }
          entry.totalBig += amt;
          entry.count += 1;
        }

        return Array.from(grouped.values())
          .sort((a, b) =>
            b.totalBig > a.totalBig
              ? 1
              : b.totalBig < a.totalBig
                ? -1
                : a.categoryName.localeCompare(b.categoryName),
          )
          .map((e): CategoryBreakdownReportItemDTO => ({
            categoryId: e.categoryId,
            categoryName: e.categoryName,
            kind: e.kind,
            iconName: e.iconName,
            colorToken: e.colorToken,
            totalMinor: assertSafeMinorAmount(Number(e.totalBig), 'totalMinor'),
            shareBps:
              grandTotalBig > 0n
                ? divRoundHalfUpBigInt(e.totalBig * 10000n, grandTotalBig)
                : 0,
            transactionCount: e.count,
          }));
      });
    },

    async getSavingsGrowthSeries({ fromMonth, toMonth, currencyCode, goalId }) {
      const validFrom = assertMonthKey(fromMonth, 'fromMonth');
      const validTo = assertMonthKey(toMonth, 'toMonth');
      const validCurrency = assertCurrencyCode(currencyCode);
      const months = enumerateMonthKeys(validFrom, validTo);
      const windowStartDate = getMonthBounds(validFrom).fromDate;
      const windowEndDate = getMonthBounds(validTo).toDate;

      return adapter.read(async (db) => {
        const baseClauses = [
          'sc.deleted_at IS NULL',
          'sg.deleted_at IS NULL',
          'sc.currency_code = ?',
          'sc.contribution_date <= ?',
        ];
        const params: string[] = [validCurrency, windowEndDate];
        if (goalId) {
          baseClauses.push('sc.savings_goal_id = ?');
          params.push(goalId);
        }

        const rows = await db.getAllAsync<{
          contribution_date: string;
          contribution_type: 'deposit' | 'withdrawal';
          amount_minor: number;
        }>(
          `SELECT sc.contribution_date, sc.contribution_type, sc.amount_minor
           FROM savings_contributions sc
           INNER JOIN savings_goals sg ON sg.id = sc.savings_goal_id
           WHERE ${baseClauses.join(' AND ')}
           ORDER BY sc.contribution_date ASC;`,
          params,
        );

        let cumulativeBig = 0n;
        const monthBuckets = new Map<
          MonthKey,
          { deposits: bigint; withdrawals: bigint; count: number }
        >();
        for (const m of months) {
          monthBuckets.set(m, { deposits: 0n, withdrawals: 0n, count: 0 });
        }

        for (const r of rows) {
          const amt = BigInt(assertPositiveMinorAmount(r.amount_minor, 'amountMinor'));
          const signed = r.contribution_type === 'deposit' ? amt : -amt;

          if (r.contribution_date < windowStartDate) {
            cumulativeBig += signed;
            continue;
          }

          const monthKey = r.contribution_date.slice(0, 7);
          const bucket = monthBuckets.get(monthKey);
          if (!bucket) continue;
          if (r.contribution_type === 'deposit') bucket.deposits += amt;
          else bucket.withdrawals += amt;
          bucket.count += 1;
        }

        return months.map((month): SavingsGrowthPointDTO => {
          const b = monthBuckets.get(month)!;
          const net = b.deposits - b.withdrawals;
          cumulativeBig += net;
          return {
            month,
            currencyCode: validCurrency,
            depositsMinor: assertSafeMinorAmount(Number(b.deposits), 'depositsMinor'),
            withdrawalsMinor: assertSafeMinorAmount(Number(b.withdrawals), 'withdrawalsMinor'),
            netContributionMinor: assertSafeMinorAmount(Number(net), 'netContributionMinor'),
            cumulativeSavedMinor: assertSafeMinorAmount(
              Number(cumulativeBig),
              'cumulativeSavedMinor',
            ),
            contributionCount: b.count,
          };
        });
      });
    },

    async getAccountBalanceHistory({ fromDate, toDate, currencyCode, accountId }) {
      const validFrom = assertIsoDate(fromDate, 'fromDate');
      const validTo = assertIsoDate(toDate, 'toDate');
      if (validFrom > validTo) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'fromDate must be <= toDate.');
      }
      const validCurrency = assertCurrencyCode(currencyCode);

      return adapter.read(async (db) => {
        const accClauses = ['deleted_at IS NULL', 'currency_code = ?'];
        const accParams: string[] = [validCurrency];
        if (accountId) {
          accClauses.push('id = ?');
          accParams.push(accountId);
        }

        const accounts = await db.getAllAsync<{
          id: string;
          account_type: AccountType;
          opening_balance_minor: number;
          include_in_total_balance: number;
          include_in_available_balance: number;
        }>(
          `SELECT id, account_type, opening_balance_minor,
                  include_in_total_balance, include_in_available_balance
           FROM accounts
           WHERE ${accClauses.join(' AND ')};`,
          accParams,
        );

        const accMeta = new Map(accounts.map((a) => [a.id, a]));
        let totalBal = 0n;
        let availBal = 0n;
        let savBal = 0n;

        for (const a of accounts) {
          const open = BigInt(assertSafeMinorAmount(a.opening_balance_minor, 'openingBalanceMinor'));
          if (a.include_in_total_balance === 1) totalBal += open;
          if (a.include_in_available_balance === 1) availBal += open;
          if (a.account_type === 'savings') savBal += open;
        }

        const txClauses = [
          'deleted_at IS NULL',
          "status = 'completed'",
          'currency_code = ?',
          'transaction_date <= ?',
        ];
        const txParams: string[] = [validCurrency, validTo];
        if (accountId) {
          txClauses.push('account_id = ?');
          txParams.push(accountId);
        }

        const txs = await db.getAllAsync<{
          account_id: string;
          type: TransactionType;
          transfer_leg: 'debit' | 'credit' | null;
          amount_minor: number;
          transaction_date: string;
        }>(
          `SELECT account_id, type, transfer_leg, amount_minor, transaction_date
           FROM transactions
           WHERE ${txClauses.join(' AND ')}
           ORDER BY transaction_date ASC, transaction_datetime ASC;`,
          txParams,
        );

        const dailyNet = new Map<
          IsoDateString,
          { totalDelta: bigint; availDelta: bigint; savDelta: bigint }
        >();

        for (const tx of txs) {
          const acc = accMeta.get(tx.account_id);
          if (!acc) continue;
          const amt = BigInt(assertPositiveMinorAmount(tx.amount_minor, 'amountMinor'));
          const signed =
            tx.type === 'income'
              ? amt
              : tx.type === 'expense'
                ? -amt
                : tx.transfer_leg === 'credit'
                  ? amt
                  : -amt;

          const tDelta = acc.include_in_total_balance === 1 ? signed : 0n;
          const aDelta = acc.include_in_available_balance === 1 ? signed : 0n;
          const sDelta = acc.account_type === 'savings' ? signed : 0n;

          if (tx.transaction_date < validFrom) {
            totalBal += tDelta;
            availBal += aDelta;
            savBal += sDelta;
          } else {
            let entry = dailyNet.get(tx.transaction_date);
            if (!entry) {
              entry = { totalDelta: 0n, availDelta: 0n, savDelta: 0n };
              dailyNet.set(tx.transaction_date, entry);
            }
            entry.totalDelta += tDelta;
            entry.availDelta += aDelta;
            entry.savDelta += sDelta;
          }
        }

        const dates = new Set<IsoDateString>([validFrom, validTo, ...dailyNet.keys()]);
        const sortedDates = Array.from(dates).sort((a, b) => a.localeCompare(b));

        return sortedDates.map((date): AccountBalanceHistoryPointDTO => {
          const d = dailyNet.get(date);
          const change = d?.totalDelta ?? 0n;
          if (d) {
            totalBal += d.totalDelta;
            availBal += d.availDelta;
            savBal += d.savDelta;
          }
          return {
            date,
            currencyCode: validCurrency,
            totalBalanceMinor: assertSafeMinorAmount(Number(totalBal), 'totalBalanceMinor'),
            availableBalanceMinor: assertSafeMinorAmount(
              Number(availBal),
              'availableBalanceMinor',
            ),
            savingsBalanceMinor: assertSafeMinorAmount(Number(savBal), 'savingsBalanceMinor'),
            netChangeMinor: assertSafeMinorAmount(Number(change), 'netChangeMinor'),
          };
        });
      });
    },
  };
}

export const analyticsRepository: AnalyticsReadRepository = createAnalyticsRepository();
