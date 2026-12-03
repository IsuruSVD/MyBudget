import {
  AppDatabaseError,
  type Bps,
  type CategoryKind,
  type CurrencyCode,
  type DebtPositionSummary,
  type ILoanRepository,
  type IsoDateString,
  type Loan,
  type LoanDirection,
  type LoanInstallment,
  type LoanInstallmentStatus,
  type LoanScheduleMethod,
  type LoanStatus,
  type MinorAmount,
  type RecurrenceFrequency,
  type Transaction,
  type TransactionStatus,
  type TransactionType,
  type UUID,
} from '@/types';
import { computeLoanSchedulePreview, getPeriodsPerYear } from '@/services/simulator/simulatorEngine';
import { computeNextScheduledDate, parseCivilDate } from '@/utils/calendarMath';
import { appDbAdapter, type DbAdapter, type SqliteExecutor } from '../client';
import {
  assertCurrencyCode,
  assertIsoDate,
  assertNonEmptyString,
  assertPositiveMinorAmount,
  assertSafeMinorAmount,
  generateUuid,
  mapSyncMetadata,
  utcNowIso,
  type SyncRowColumns,
} from '../utils';

interface LoanRow extends SyncRowColumns {
  id: string;
  direction: LoanDirection;
  counterparty_name: string;
  title: string;
  linked_account_id: string | null;
  principal_minor: number;
  outstanding_principal_minor: number;
  interest_rate_bps: number;
  currency_code: CurrencyCode;
  start_date: string;
  end_date: string | null;
  repayment_frequency: Loan['repaymentFrequency'];
  total_installments: number | null;
  status: LoanStatus;
  reminder_enabled: number;
  notes: string | null;
}

interface LoanInstallmentRow extends SyncRowColumns {
  id: string;
  loan_id: string;
  installment_number: number;
  due_date: string;
  scheduled_principal_minor: number;
  scheduled_interest_minor: number;
  scheduled_total_minor: number;
  paid_amount_minor: number;
  status: LoanInstallmentStatus;
  linked_transaction_id: string | null;
  paid_at: string | null;
  notification_id: string | null;
  notes: string | null;
}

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

const VALID_DIRECTIONS: ReadonlySet<LoanDirection> = new Set(['borrowed', 'lent']);
const VALID_LOAN_STATUSES: ReadonlySet<LoanStatus> = new Set([
  'active',
  'settled',
  'defaulted',
  'written_off',
]);
const VALID_FREQUENCIES: ReadonlySet<Loan['repaymentFrequency']> = new Set([
  'weekly',
  'monthly',
  'quarterly',
  'yearly',
  'custom',
  'lump_sum',
]);

function mapLoanRow(row: LoanRow): Loan {
  return {
    id: row.id,
    direction: row.direction,
    counterpartyName: row.counterparty_name,
    title: row.title,
    linkedAccountId: row.linked_account_id,
    principalMinor: assertPositiveMinorAmount(row.principal_minor, 'principalMinor'),
    outstandingPrincipalMinor: assertSafeMinorAmount(
      row.outstanding_principal_minor,
      'outstandingPrincipalMinor',
    ),
    interestRateBps: row.interest_rate_bps,
    currencyCode: row.currency_code,
    startDate: row.start_date,
    endDate: row.end_date,
    repaymentFrequency: row.repayment_frequency,
    totalInstallments: row.total_installments,
    status: row.status,
    reminderEnabled: row.reminder_enabled === 1,
    notes: row.notes,
    ...mapSyncMetadata(row),
  };
}

function mapInstallmentRow(row: LoanInstallmentRow): LoanInstallment {
  return {
    id: row.id,
    loanId: row.loan_id,
    installmentNumber: row.installment_number,
    dueDate: row.due_date,
    scheduledPrincipalMinor: assertSafeMinorAmount(
      row.scheduled_principal_minor,
      'scheduledPrincipalMinor',
    ),
    scheduledInterestMinor: assertSafeMinorAmount(
      row.scheduled_interest_minor,
      'scheduledInterestMinor',
    ),
    scheduledTotalMinor: assertPositiveMinorAmount(
      row.scheduled_total_minor,
      'scheduledTotalMinor',
    ),
    paidAmountMinor: assertSafeMinorAmount(row.paid_amount_minor, 'paidAmountMinor'),
    status: row.status,
    linkedTransactionId: row.linked_transaction_id,
    paidAt: row.paid_at,
    notificationId: row.notification_id,
    notes: row.notes,
    ...mapSyncMetadata(row),
  };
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

function divRoundHalfUpBigInt(numerator: bigint, denominator: bigint): number {
  const absNum = numerator < 0n ? -numerator : numerator;
  const q = (absNum * 2n + denominator) / (denominator * 2n);
  return Number(numerator < 0n ? -q : q);
}

function stepFrequencyToRecurrence(freq: Loan['repaymentFrequency']): RecurrenceFrequency {
  if (freq === 'lump_sum' || freq === 'custom') return 'monthly';
  return freq;
}

async function resolveDefaultLoanCategoryId(
  txn: SqliteExecutor,
  txType: 'income' | 'expense',
  explicitCategoryId?: UUID | null,
): Promise<UUID> {
  if (explicitCategoryId) {
    const cat = await txn.getFirstAsync<{ id: string; kind: CategoryKind }>(
      'SELECT id, kind FROM categories WHERE id = ? AND deleted_at IS NULL;',
      [explicitCategoryId],
    );
    if (!cat) {
      throw new AppDatabaseError('DB_NOT_FOUND', `Category ${explicitCategoryId} not found.`);
    }
    if (cat.kind !== txType) {
      throw new AppDatabaseError(
        'DB_CATEGORY_KIND_MISMATCH',
        `Category kind '${cat.kind}' does not match loan transaction type '${txType}'.`,
      );
    }
    return cat.id;
  }

  const preferredName = txType === 'expense' ? 'Loan Repayment' : 'Other Income';
  const preferred = await txn.getFirstAsync<{ id: string }>(
    'SELECT id FROM categories WHERE kind = ? AND name = ? AND deleted_at IS NULL LIMIT 1;',
    [txType, preferredName],
  );
  if (preferred) return preferred.id;

  const fallback = await txn.getFirstAsync<{ id: string }>(
    'SELECT id FROM categories WHERE kind = ? AND deleted_at IS NULL ORDER BY sort_order ASC LIMIT 1;',
    [txType],
  );
  if (!fallback) {
    throw new AppDatabaseError('DB_NOT_FOUND', `No active ${txType} category available for loan.`);
  }
  return fallback.id;
}

export function createLoanRepository(adapter: DbAdapter = appDbAdapter): ILoanRepository {
  const createLoanWithSchedule: ILoanRepository['createLoanWithSchedule'] = async (input) => {
    const { loan: loanIn, installments } = input;
    if (!VALID_DIRECTIONS.has(loanIn.direction)) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        `Invalid loan direction: ${String(loanIn.direction)}.`,
      );
    }
    const counterpartyName = assertNonEmptyString(loanIn.counterpartyName, 'counterpartyName');
    const title = assertNonEmptyString(loanIn.title, 'Loan title');
    const principalMinor = assertPositiveMinorAmount(loanIn.principalMinor, 'principalMinor');
    const interestRateBps: Bps = loanIn.interestRateBps ?? 0;
    if (!Number.isInteger(interestRateBps) || interestRateBps < 0) {
      throw new AppDatabaseError('DB_VALIDATION_ERROR', 'interestRateBps must be an integer >= 0.');
    }
    const currencyCode = assertCurrencyCode(loanIn.currencyCode ?? 'LKR');
    const startDate = assertIsoDate(loanIn.startDate, 'startDate');
    const endDate =
      loanIn.endDate !== undefined && loanIn.endDate !== null
        ? assertIsoDate(loanIn.endDate, 'endDate')
        : null;
    if (endDate !== null && endDate < startDate) {
      throw new AppDatabaseError('DB_VALIDATION_ERROR', 'endDate must be >= startDate.');
    }
    if (!VALID_FREQUENCIES.has(loanIn.repaymentFrequency)) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        `Invalid repaymentFrequency: ${String(loanIn.repaymentFrequency)}.`,
      );
    }
    if (installments.length === 0) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        'At least one repayment installment is required.',
      );
    }

    let principalSum = 0n;
    const seenNumbers = new Set<number>();
    for (const inst of installments) {
      if (!Number.isInteger(inst.installmentNumber) || inst.installmentNumber < 1) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'installmentNumber must be >= 1.');
      }
      if (seenNumbers.has(inst.installmentNumber)) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Duplicate installmentNumber ${inst.installmentNumber}.`,
        );
      }
      seenNumbers.add(inst.installmentNumber);
      assertIsoDate(inst.dueDate, `installments[${inst.installmentNumber}].dueDate`);
      const p = assertSafeMinorAmount(inst.scheduledPrincipalMinor, 'scheduledPrincipalMinor');
      const intr = assertSafeMinorAmount(inst.scheduledInterestMinor, 'scheduledInterestMinor');
      const tot = assertPositiveMinorAmount(inst.scheduledTotalMinor, 'scheduledTotalMinor');
      if (p < 0 || intr < 0 || p + intr !== tot) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Installment #${inst.installmentNumber} principal (${p}) + interest (${intr}) must equal total (${tot}).`,
        );
      }
      principalSum += BigInt(p);
    }

    if (principalSum !== BigInt(principalMinor)) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        `Sum of scheduled principal (${principalSum.toString()}) must equal loan principal (${principalMinor}).`,
      );
    }

    const loanId = generateUuid();
    const now = utcNowIso();
    const sortedInstallments = [...installments].sort(
      (a, b) => a.installmentNumber - b.installmentNumber,
    );
    const derivedEndDate =
      endDate ?? sortedInstallments[sortedInstallments.length - 1]?.dueDate ?? null;

    return adapter.write(async (txn) => {
      let linkedAccountId = loanIn.linkedAccountId ?? null;
      if (linkedAccountId) {
        const acc = await txn.getFirstAsync<{
          id: string;
          currency_code: CurrencyCode;
          is_archived: number;
        }>('SELECT id, currency_code, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL;', [
          linkedAccountId,
        ]);
        if (!acc) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Account ${linkedAccountId} not found.`);
        }
        if (acc.is_archived === 1) {
          throw new AppDatabaseError('DB_VALIDATION_ERROR', 'Cannot link loan to archived account.');
        }
        if (acc.currency_code !== currencyCode) {
          throw new AppDatabaseError(
            'DB_CURRENCY_MISMATCH',
            `Linked account currency ${acc.currency_code} does not match loan currency ${currencyCode}.`,
          );
        }
      } else if (loanIn.recordDisbursementTransaction) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          'linkedAccountId is required when recordDisbursementTransaction is true.',
        );
      }

      await txn.runAsync(
        `INSERT INTO loans (
          id, direction, counterparty_name, title, linked_account_id,
          principal_minor, outstanding_principal_minor, interest_rate_bps, currency_code,
          start_date, end_date, repayment_frequency, total_installments, status, reminder_enabled, notes,
          created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
        [
          loanId,
          loanIn.direction,
          counterpartyName,
          title,
          linkedAccountId,
          principalMinor,
          principalMinor,
          interestRateBps,
          currencyCode,
          startDate,
          derivedEndDate,
          loanIn.repaymentFrequency,
          sortedInstallments.length,
          loanIn.reminderEnabled ?? true ? 1 : 0,
          loanIn.notes?.trim() || null,
          now,
          now,
        ],
      );

      for (const inst of sortedInstallments) {
        const instId = generateUuid();
        await txn.runAsync(
          `INSERT INTO loan_installments (
            id, loan_id, installment_number, due_date,
            scheduled_principal_minor, scheduled_interest_minor, scheduled_total_minor,
            paid_amount_minor, status, linked_transaction_id, paid_at, notification_id, notes,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'pending', NULL, NULL, NULL, NULL, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            instId,
            loanId,
            inst.installmentNumber,
            inst.dueDate,
            inst.scheduledPrincipalMinor,
            inst.scheduledInterestMinor,
            inst.scheduledTotalMinor,
            now,
            now,
          ],
        );
      }

      let disbursementTransaction: Transaction | undefined;
      if (loanIn.recordDisbursementTransaction && linkedAccountId) {
        const txType: 'income' | 'expense' =
          loanIn.direction === 'borrowed' ? 'income' : 'expense';
        const categoryId = await resolveDefaultLoanCategoryId(
          txn,
          txType,
          loanIn.disbursementCategoryId,
        );
        const txId = generateUuid();
        const txTitle =
          loanIn.direction === 'borrowed'
            ? `Loan Received: ${title}`
            : `Loan Disbursed: ${title}`;

        await txn.runAsync(
          `INSERT INTO transactions (
            id, account_id, counterparty_account_id, category_id, type,
            transfer_group_id, transfer_leg, amount_minor, currency_code,
            fx_rate_micros, base_amount_minor, transaction_date, transaction_datetime,
            title, notes, source_name, status,
            recurring_rule_id, recurring_occurrence_id, savings_goal_id, loan_id, loan_installment_id,
            receipt_uri, receipt_mime_type, is_recurring_generated,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, NULL, ?, ?, NULL, NULL, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, 'completed', NULL, NULL, NULL, ?, NULL, NULL, NULL, 0, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            txId,
            linkedAccountId,
            categoryId,
            txType,
            principalMinor,
            currencyCode,
            startDate,
            now,
            txTitle,
            loanIn.notes?.trim() || null,
            counterpartyName,
            loanId,
            now,
            now,
          ],
        );

        const deltaMinor = txType === 'income' ? principalMinor : -principalMinor;
        assertSafeMinorAmount(deltaMinor, 'balanceDeltaMinor');
        await txn.runAsync(
          `UPDATE accounts
           SET current_balance_minor = current_balance_minor + ?,
               updated_at = ?,
               sync_status = 'dirty',
               sync_version = sync_version + 1
           WHERE id = ? AND deleted_at IS NULL;`,
          [deltaMinor, now, linkedAccountId],
        );

        const txRow = await txn.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ?;',
          [txId],
        );
        if (txRow) {
          disbursementTransaction = mapTransactionRow(txRow);
        }
      }

      const loanRow = await txn.getFirstAsync<LoanRow>('SELECT * FROM loans WHERE id = ?;', [loanId]);
      const instRows = await txn.getAllAsync<LoanInstallmentRow>(
        'SELECT * FROM loan_installments WHERE loan_id = ? AND deleted_at IS NULL ORDER BY installment_number ASC;',
        [loanId],
      );
      if (!loanRow) {
        throw new AppDatabaseError('DB_TRANSACTION_FAILED', 'Created loan could not be read back.');
      }

      return {
        loan: mapLoanRow(loanRow),
        installments: instRows.map(mapInstallmentRow),
        disbursementTransaction,
      };
    });
  };

  const createLoan: ILoanRepository['createLoan'] = async (input) => {
    const startDate = assertIsoDate(input.startDate, 'startDate');
    const term =
      input.repaymentFrequency === 'lump_sum' ? 1 : (input.totalInstallments ?? 1);
    if (!Number.isInteger(term) || term < 1 || term > 600) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        'totalInstallments must be an integer between 1 and 600.',
      );
    }

    const interestRateBps = input.interestRateBps ?? 0;
    const method: LoanScheduleMethod =
      input.scheduleMethod ?? (interestRateBps === 0 ? 'zero_interest' : 'amortized_emi');

    const schedulePreview = computeLoanSchedulePreview({
      principalMinor: input.principalMinor,
      annualInterestRateBps: interestRateBps,
      termMonths: term,
      repaymentMethod: method,
      periodsPerYear: getPeriodsPerYear(input.repaymentFrequency),
    });

    const stepFreq = stepFrequencyToRecurrence(input.repaymentFrequency);
    const startParts = parseCivilDate(startDate);
    const firstDue =
      input.firstDueDate !== undefined
        ? assertIsoDate(input.firstDueDate, 'firstDueDate')
        : computeNextScheduledDate(
            {
              frequency: stepFreq,
              intervalCount: 1,
              customUnit: null,
              anchorDay: startParts.day,
              anchorMonth: startParts.month,
            },
            startDate,
          );

    const firstDueParts = parseCivilDate(firstDue);
    const anchorDay =
      input.firstDueDate !== undefined ? firstDueParts.day : startParts.day;
    const anchorMonth =
      input.firstDueDate !== undefined ? firstDueParts.month : startParts.month;
    let dueCursor = firstDue;

    const installments = schedulePreview.installments.map((item, idx) => {
      if (idx > 0) {
        dueCursor = computeNextScheduledDate(
          {
            frequency: stepFreq,
            intervalCount: 1,
            customUnit: null,
            anchorDay,
            anchorMonth,
          },
          dueCursor,
        );
      }
      return {
        installmentNumber: item.installmentNumber,
        dueDate: dueCursor,
        scheduledPrincipalMinor: item.principalMinor,
        scheduledInterestMinor: item.interestMinor,
        scheduledTotalMinor: item.totalMinor,
      };
    });

    return createLoanWithSchedule({
      loan: {
        direction: input.direction,
        counterpartyName: input.counterpartyName,
        title: input.title,
        linkedAccountId: input.linkedAccountId,
        principalMinor: input.principalMinor,
        interestRateBps,
        currencyCode: input.currencyCode,
        startDate,
        repaymentFrequency: input.repaymentFrequency,
        reminderEnabled: input.reminderEnabled,
        notes: input.notes,
        recordDisbursementTransaction: input.recordDisbursementTransaction,
        disbursementCategoryId: input.disbursementCategoryId,
      },
      installments,
    });
  };

  return {
    async listLoans(options) {
      if (options?.direction && !VALID_DIRECTIONS.has(options.direction)) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Invalid loan direction: ${String(options.direction)}.`,
        );
      }
      if (options?.status && !VALID_LOAN_STATUSES.has(options.status)) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Invalid loan status: ${String(options.status)}.`,
        );
      }

      return adapter.read(async (db) => {
        const clauses = ['deleted_at IS NULL'];
        const params: string[] = [];
        if (options?.direction) {
          clauses.push('direction = ?');
          params.push(options.direction);
        }
        if (options?.status) {
          clauses.push('status = ?');
          params.push(options.status);
        }

        const rows = await db.getAllAsync<LoanRow>(
          `SELECT * FROM loans
           WHERE ${clauses.join(' AND ')}
           ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'settled' THEN 1 ELSE 2 END ASC,
                    start_date DESC, title ASC;`,
          params,
        );
        return rows.map(mapLoanRow);
      });
    },

    async getLoanById(id: UUID) {
      return adapter.read(async (db) => {
        const row = await db.getFirstAsync<LoanRow>(
          'SELECT * FROM loans WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        return row ? mapLoanRow(row) : null;
      });
    },

    createLoanWithSchedule,
    createLoan,

    async updateLoan(id, patch) {
      return adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<LoanRow>(
          'SELECT * FROM loans WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Loan ${id} not found.`);
        }

        const nextTitle =
          patch.title !== undefined
            ? assertNonEmptyString(patch.title, 'Loan title')
            : existing.title;
        const nextCounterparty =
          patch.counterpartyName !== undefined
            ? assertNonEmptyString(patch.counterpartyName, 'counterpartyName')
            : existing.counterparty_name;
        const nextLinkedAcc =
          patch.linkedAccountId !== undefined
            ? patch.linkedAccountId
            : existing.linked_account_id;
        if (nextLinkedAcc) {
          const acc = await txn.getFirstAsync<{ id: string; currency_code: CurrencyCode }>(
            'SELECT id, currency_code FROM accounts WHERE id = ? AND deleted_at IS NULL;',
            [nextLinkedAcc],
          );
          if (!acc) {
            throw new AppDatabaseError('DB_NOT_FOUND', `Account ${nextLinkedAcc} not found.`);
          }
          if (acc.currency_code !== existing.currency_code) {
            throw new AppDatabaseError(
              'DB_CURRENCY_MISMATCH',
              `Account currency ${acc.currency_code} does not match loan currency ${existing.currency_code}.`,
            );
          }
        }
        const nextStatus = patch.status ?? existing.status;
        if (!VALID_LOAN_STATUSES.has(nextStatus)) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Invalid loan status: ${String(nextStatus)}.`,
          );
        }
        if (nextStatus === 'settled' && existing.outstanding_principal_minor > 0) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            'Cannot mark loan as settled while outstandingPrincipalMinor > 0; record final payment or use settleLoanEarly.',
          );
        }
        const nextReminder =
          patch.reminderEnabled !== undefined
            ? patch.reminderEnabled
              ? 1
              : 0
            : existing.reminder_enabled;
        const nextNotes =
          patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes;
        const now = utcNowIso();

        await txn.runAsync(
          `UPDATE loans
           SET title = ?, counterparty_name = ?, linked_account_id = ?,
               status = ?, reminder_enabled = ?, notes = ?,
               updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
           WHERE id = ? AND deleted_at IS NULL;`,
          [nextTitle, nextCounterparty, nextLinkedAcc, nextStatus, nextReminder, nextNotes, now, id],
        );

        const updated = await txn.getFirstAsync<LoanRow>('SELECT * FROM loans WHERE id = ?;', [id]);
        if (!updated) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Loan ${id} not found after update.`);
        }
        return mapLoanRow(updated);
      });
    },

    async settleLoanEarly(id: UUID) {
      return adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<LoanRow>(
          'SELECT * FROM loans WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          return null;
        }

        const now = utcNowIso();
        const waivedRes = await txn.runAsync(
          `UPDATE loan_installments
           SET status = 'waived',
               updated_at = ?,
               sync_status = 'dirty',
               sync_version = sync_version + 1
           WHERE loan_id = ?
             AND deleted_at IS NULL
             AND status IN ('pending', 'partial', 'overdue');`,
          [now, id],
        );

        if (
          existing.status !== 'settled' ||
          existing.outstanding_principal_minor !== 0 ||
          waivedRes.changes > 0
        ) {
          await txn.runAsync(
            `UPDATE loans
             SET outstanding_principal_minor = 0,
                 status = 'settled',
                 updated_at = ?,
                 sync_status = 'dirty',
                 sync_version = sync_version + 1
             WHERE id = ? AND deleted_at IS NULL;`,
            [now, id],
          );
        }

        const updated = await txn.getFirstAsync<LoanRow>('SELECT * FROM loans WHERE id = ?;', [id]);
        return updated ? mapLoanRow(updated) : null;
      });
    },

    async recordInstallmentPayment(input) {
      const amountMinor = assertPositiveMinorAmount(input.amountMinor, 'amountMinor');
      const paymentDate = assertIsoDate(input.paymentDate, 'paymentDate');
      const notes = input.notes?.trim() || null;
      const now = utcNowIso();

      return adapter.write(async (txn) => {
        const inst = await txn.getFirstAsync<LoanInstallmentRow>(
          'SELECT * FROM loan_installments WHERE id = ? AND deleted_at IS NULL;',
          [input.installmentId],
        );
        if (!inst) {
          throw new AppDatabaseError(
            'DB_NOT_FOUND',
            `Loan installment ${input.installmentId} not found.`,
          );
        }
        if (inst.status === 'paid') {
          throw new AppDatabaseError(
            'DB_DUPLICATE_OCCURRENCE',
            `Installment #${inst.installment_number} is already paid.`,
          );
        }
        if (inst.status === 'waived') {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Installment #${inst.installment_number} is waived and cannot be paid.`,
          );
        }

        const loan = await txn.getFirstAsync<LoanRow>(
          'SELECT * FROM loans WHERE id = ? AND deleted_at IS NULL;',
          [inst.loan_id],
        );
        if (!loan) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Parent loan ${inst.loan_id} not found.`);
        }
        if (loan.status !== 'active') {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Cannot record repayment on loan in '${loan.status}' status.`,
          );
        }

        const remainingInstallmentMinor = inst.scheduled_total_minor - inst.paid_amount_minor;
        if (amountMinor > remainingInstallmentMinor) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Repayment (${amountMinor}) exceeds remaining installment amount (${remainingInstallmentMinor}).`,
          );
        }

        const account = await txn.getFirstAsync<{
          id: string;
          name: string;
          currency_code: CurrencyCode;
          is_archived: number;
        }>('SELECT id, name, currency_code, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL;', [
          input.accountId,
        ]);
        if (!account) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Account ${input.accountId} not found.`);
        }
        if (account.is_archived === 1) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Account "${account.name}" is archived.`,
          );
        }
        if (account.currency_code !== loan.currency_code) {
          throw new AppDatabaseError(
            'DB_CURRENCY_MISMATCH',
            `Account currency ${account.currency_code} does not match loan currency ${loan.currency_code}.`,
          );
        }

        let principalPortionMinor: MinorAmount;
        if (input.principalPortionMinor !== undefined) {
          principalPortionMinor = assertSafeMinorAmount(
            input.principalPortionMinor,
            'principalPortionMinor',
          );
          if (principalPortionMinor < 0 || principalPortionMinor > amountMinor) {
            throw new AppDatabaseError(
              'DB_VALIDATION_ERROR',
              'principalPortionMinor must be between 0 and amountMinor.',
            );
          }
        } else if (inst.paid_amount_minor === 0 && amountMinor === inst.scheduled_total_minor) {
          principalPortionMinor = inst.scheduled_principal_minor;
        } else {
          const prevPrincipalPaidApprox = divRoundHalfUpBigInt(
            BigInt(inst.paid_amount_minor) * BigInt(inst.scheduled_principal_minor),
            BigInt(inst.scheduled_total_minor),
          );
          const nextTotalPaid = inst.paid_amount_minor + amountMinor;
          const nextPrincipalPaidApprox =
            nextTotalPaid >= inst.scheduled_total_minor
              ? inst.scheduled_principal_minor
              : divRoundHalfUpBigInt(
                  BigInt(nextTotalPaid) * BigInt(inst.scheduled_principal_minor),
                  BigInt(inst.scheduled_total_minor),
                );
          principalPortionMinor = Math.max(0, nextPrincipalPaidApprox - prevPrincipalPaidApprox);
        }

        if (principalPortionMinor > loan.outstanding_principal_minor) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Principal repayment (${principalPortionMinor}) exceeds remaining loan principal (${loan.outstanding_principal_minor}).`,
          );
        }

        const txType: 'income' | 'expense' = loan.direction === 'borrowed' ? 'expense' : 'income';
        const categoryId = await resolveDefaultLoanCategoryId(txn, txType, input.categoryId);
        const txId = generateUuid();
        const txTitle =
          loan.direction === 'borrowed'
            ? `Loan Repayment: ${loan.title} (#${inst.installment_number})`
            : `Loan Collection: ${loan.title} (#${inst.installment_number})`;

        await txn.runAsync(
          `INSERT INTO transactions (
            id, account_id, counterparty_account_id, category_id, type,
            transfer_group_id, transfer_leg, amount_minor, currency_code,
            fx_rate_micros, base_amount_minor, transaction_date, transaction_datetime,
            title, notes, source_name, status,
            recurring_rule_id, recurring_occurrence_id, savings_goal_id, loan_id, loan_installment_id,
            receipt_uri, receipt_mime_type, is_recurring_generated,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, NULL, ?, ?, NULL, NULL, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, 'completed', NULL, NULL, NULL, ?, ?, NULL, NULL, 0, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            txId,
            account.id,
            categoryId,
            txType,
            amountMinor,
            loan.currency_code,
            paymentDate,
            now,
            txTitle,
            notes ?? inst.notes,
            loan.counterparty_name,
            loan.id,
            inst.id,
            now,
            now,
          ],
        );

        const balanceDelta = txType === 'income' ? amountMinor : -amountMinor;
        assertSafeMinorAmount(balanceDelta, 'balanceDelta');
        await txn.runAsync(
          `UPDATE accounts
           SET current_balance_minor = current_balance_minor + ?,
               updated_at = ?,
               sync_status = 'dirty',
               sync_version = sync_version + 1
           WHERE id = ? AND deleted_at IS NULL;`,
          [balanceDelta, now, account.id],
        );

        const nextPaidAmount = inst.paid_amount_minor + amountMinor;
        const nextInstStatus: LoanInstallmentStatus =
          nextPaidAmount >= inst.scheduled_total_minor ? 'paid' : 'partial';

        await txn.runAsync(
          `UPDATE loan_installments
           SET paid_amount_minor = ?,
               status = ?,
               linked_transaction_id = ?,
               paid_at = ?,
               notification_id = NULL,
               notes = COALESCE(?, notes),
               updated_at = ?,
               sync_status = 'dirty',
               sync_version = sync_version + 1
           WHERE id = ? AND deleted_at IS NULL;`,
          [
            nextPaidAmount,
            nextInstStatus,
            txId,
            nextInstStatus === 'paid' ? now : inst.paid_at,
            notes,
            now,
            inst.id,
          ],
        );

        const nextOutstanding = loan.outstanding_principal_minor - principalPortionMinor;
        const unpaidCountRow = await txn.getFirstAsync<{ cnt: number }>(
          `SELECT COUNT(1) AS cnt
           FROM loan_installments
           WHERE loan_id = ? AND deleted_at IS NULL AND status IN ('pending', 'partial', 'overdue');`,
          [loan.id],
        );
        const nextLoanStatus: LoanStatus =
          nextOutstanding === 0 && (unpaidCountRow?.cnt ?? 0) === 0 ? 'settled' : loan.status;

        await txn.runAsync(
          `UPDATE loans
           SET outstanding_principal_minor = ?,
               status = ?,
               updated_at = ?,
               sync_status = 'dirty',
               sync_version = sync_version + 1
           WHERE id = ? AND deleted_at IS NULL;`,
          [nextOutstanding, nextLoanStatus, now, loan.id],
        );

        const updatedLoan = await txn.getFirstAsync<LoanRow>('SELECT * FROM loans WHERE id = ?;', [
          loan.id,
        ]);
        const updatedInst = await txn.getFirstAsync<LoanInstallmentRow>(
          'SELECT * FROM loan_installments WHERE id = ?;',
          [inst.id],
        );
        const createdTx = await txn.getFirstAsync<TransactionRow>(
          'SELECT * FROM transactions WHERE id = ?;',
          [txId],
        );
        if (!updatedLoan || !updatedInst || !createdTx) {
          throw new AppDatabaseError(
            'DB_TRANSACTION_FAILED',
            'Loan repayment records could not be read back.',
          );
        }

        return {
          loan: mapLoanRow(updatedLoan),
          installment: mapInstallmentRow(updatedInst),
          transaction: mapTransactionRow(createdTx),
        };
      });
    },

    async listInstallments(loanId: UUID) {
      return adapter.read(async (db) => {
        const rows = await db.getAllAsync<LoanInstallmentRow>(
          `SELECT * FROM loan_installments
           WHERE loan_id = ? AND deleted_at IS NULL
           ORDER BY installment_number ASC;`,
          [loanId],
        );
        return rows.map(mapInstallmentRow);
      });
    },

    async refreshOverdueStatuses(todayLocalDate: IsoDateString) {
      const validToday = assertIsoDate(todayLocalDate, 'todayLocalDate');
      const now = utcNowIso();

      return adapter.write(async (txn) => {
        const res = await txn.runAsync(
          `UPDATE loan_installments
           SET status = 'overdue',
               updated_at = ?,
               sync_status = 'dirty',
               sync_version = sync_version + 1
           WHERE deleted_at IS NULL
             AND status IN ('pending', 'partial')
             AND due_date < ?
             AND loan_id IN (SELECT id FROM loans WHERE deleted_at IS NULL AND status = 'active');`,
          [now, validToday],
        );
        return res.changes;
      });
    },

    async softDeleteLoan(id: UUID) {
      await adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<{ id: string }>(
          'SELECT id FROM loans WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Loan ${id} not found.`);
        }
        const now = utcNowIso();
        await txn.runAsync(
          `UPDATE loan_installments
           SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
           WHERE loan_id = ?
             AND deleted_at IS NULL
             AND paid_amount_minor = 0
             AND status != 'paid';`,
          [now, now, id],
        );
        await txn.runAsync(
          `UPDATE loans
           SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
           WHERE id = ?;`,
          [now, now, id],
        );
      });
    },

    async getDebtPositionSummary(currencyCode: CurrencyCode): Promise<DebtPositionSummary> {
      const validCurrency = assertCurrencyCode(currencyCode);

      return adapter.read(async (db) => {
        const loans = await db.getAllAsync<LoanRow>(
          `SELECT * FROM loans
           WHERE deleted_at IS NULL AND status = 'active' AND currency_code = ?;`,
          [validCurrency],
        );

        let borrowedPrincipal = 0n;
        let borrowedOutstanding = 0n;
        let lentPrincipal = 0n;
        let lentOutstanding = 0n;
        let activeBorrowedCount = 0;
        let activeLentCount = 0;

        for (const l of loans) {
          const p = BigInt(assertPositiveMinorAmount(l.principal_minor, 'principalMinor'));
          const o = BigInt(
            assertSafeMinorAmount(l.outstanding_principal_minor, 'outstandingPrincipalMinor'),
          );
          if (l.direction === 'borrowed') {
            borrowedPrincipal += p;
            borrowedOutstanding += o;
            activeBorrowedCount += 1;
          } else {
            lentPrincipal += p;
            lentOutstanding += o;
            activeLentCount += 1;
          }
        }

        const nextInst = await db.getFirstAsync<{
          loan_id: string;
          loan_title: string;
          direction: LoanDirection;
          installment_id: string;
          installment_number: number;
          due_date: string;
          scheduled_total_minor: number;
          paid_amount_minor: number;
        }>(
          `SELECT l.id AS loan_id,
                  l.title AS loan_title,
                  l.direction,
                  li.id AS installment_id,
                  li.installment_number,
                  li.due_date,
                  li.scheduled_total_minor,
                  li.paid_amount_minor
           FROM loan_installments li
           INNER JOIN loans l ON l.id = li.loan_id
           WHERE l.deleted_at IS NULL
             AND li.deleted_at IS NULL
             AND l.status = 'active'
             AND l.currency_code = ?
             AND li.status IN ('pending', 'partial', 'overdue')
           ORDER BY li.due_date ASC, li.installment_number ASC
           LIMIT 1;`,
          [validCurrency],
        );

        return {
          currencyCode: validCurrency,
          totalBorrowedPrincipalMinor: assertSafeMinorAmount(
            Number(borrowedPrincipal),
            'totalBorrowedPrincipalMinor',
          ),
          totalBorrowedOutstandingMinor: assertSafeMinorAmount(
            Number(borrowedOutstanding),
            'totalBorrowedOutstandingMinor',
          ),
          totalLentPrincipalMinor: assertSafeMinorAmount(
            Number(lentPrincipal),
            'totalLentPrincipalMinor',
          ),
          totalLentOutstandingMinor: assertSafeMinorAmount(
            Number(lentOutstanding),
            'totalLentOutstandingMinor',
          ),
          netDebtPositionMinor: assertSafeMinorAmount(
            Number(lentOutstanding - borrowedOutstanding),
            'netDebtPositionMinor',
          ),
          activeBorrowedCount,
          activeLentCount,
          nextInstallmentDue: nextInst
            ? {
                loanId: nextInst.loan_id,
                loanTitle: nextInst.loan_title,
                direction: nextInst.direction,
                installmentId: nextInst.installment_id,
                installmentNumber: nextInst.installment_number,
                dueDate: nextInst.due_date,
                remainingScheduledMinor: assertSafeMinorAmount(
                  nextInst.scheduled_total_minor - nextInst.paid_amount_minor,
                  'remainingScheduledMinor',
                ),
              }
            : null,
        };
      });
    },
  };
}

export const loanRepository: ILoanRepository = createLoanRepository();
