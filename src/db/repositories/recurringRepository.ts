import {
  AppDatabaseError,
  type CategoryKind,
  type CurrencyCode,
  type IRecurringRepository,
  type IsoDateString,
  type MinorAmount,
  type OccurrenceStatus,
  type RecordingMode,
  type RecurrenceCustomUnit,
  type RecurrenceFrequency,
  type RecurringOccurrence,
  type RecurringRule,
  type Transaction,
  type TransactionStatus,
  type TransactionType,
  type UUID,
} from '@/types';
import { computeNextScheduledDate, parseCivilDate } from '@/utils/calendarMath';
import { appDbAdapter, type DbAdapter, type SqliteExecutor } from '../client';
import {
  assertIsoDate,
  assertNonEmptyString,
  assertPositiveMinorAmount,
  assertSafeMinorAmount,
  generateUuid,
  mapSyncMetadata,
  utcNowIso,
  type SyncRowColumns,
} from '../utils';

interface RecurringRuleRow extends SyncRowColumns {
  id: string;
  title: string;
  type: 'income' | 'expense';
  account_id: string;
  category_id: string;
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
  reminder_enabled: number;
  reminder_days_before: number;
  reminder_time_local: string;
  is_active: number;
  notes: string | null;
}

interface RecurringOccurrenceRow extends SyncRowColumns {
  id: string;
  recurring_rule_id: string;
  scheduled_date: string;
  effective_due_date: string;
  snoozed_until_date: string | null;
  expected_amount_minor: number;
  paid_amount_minor: number | null;
  currency_code: CurrencyCode;
  status: OccurrenceStatus;
  idempotency_key: string;
  linked_transaction_id: string | null;
  notification_id: string | null;
  confirmed_at: string | null;
  skipped_at: string | null;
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

export interface UpcomingRecurringItem {
  occurrence: RecurringOccurrence;
  ruleTitle: string;
  type: 'income' | 'expense';
  accountId: UUID;
  categoryId: UUID;
  frequency: RecurrenceFrequency;
  recordingMode: RecordingMode;
  isRuleActive: boolean;
}

export interface RecurringRepository extends IRecurringRepository {
  toggleRuleActive(id: UUID, isActive: boolean): Promise<RecurringRule>;
  softDeleteRule(id: UUID): Promise<void>;
  setOccurrenceNotificationId(occurrenceId: UUID, notificationId: string | null): Promise<void>;
  ensureOccurrencesUpTo: IRecurringRepository['materializeOccurrences'];
  processAutoRecordSweep: IRecurringRepository['runAutoRecordSweep'];
  markOccurrencePaid(input: {
    occurrenceId: UUID;
    paidAmountMinor?: MinorAmount;
    actualAmountMinor?: MinorAmount;
    paidDate?: IsoDateString;
    accountId?: UUID;
    notes?: string | null;
  }): Promise<{ occurrence: RecurringOccurrence; transaction: Transaction }>;
  getUpcomingCalendar(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    statuses?: OccurrenceStatus[];
    includeInactiveRules?: boolean;
  }): Promise<UpcomingRecurringItem[]>;
  getPaymentHistory: IRecurringRepository['listPaymentHistory'];
}

const VALID_FREQUENCIES: ReadonlySet<RecurrenceFrequency> = new Set([
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'semi_annual',
  'yearly',
  'custom',
]);
const VALID_CUSTOM_UNITS: ReadonlySet<RecurrenceCustomUnit> = new Set([
  'day',
  'week',
  'month',
  'year',
]);
const VALID_RECORDING_MODES: ReadonlySet<RecordingMode> = new Set([
  'manual_confirm',
  'auto_record',
]);
const VALID_OCCURRENCE_STATUSES: ReadonlySet<OccurrenceStatus> = new Set([
  'projected',
  'due',
  'snoozed',
  'paid',
  'skipped',
  'cancelled',
]);

function mapRuleRow(row: RecurringRuleRow): RecurringRule {
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    accountId: row.account_id,
    categoryId: row.category_id,
    amountMinor: assertPositiveMinorAmount(row.amount_minor, 'amountMinor'),
    currencyCode: row.currency_code,
    frequency: row.frequency,
    intervalCount: row.interval_count,
    customUnit: row.custom_unit,
    anchorDay: row.anchor_day,
    anchorMonth: row.anchor_month,
    startDate: row.start_date,
    nextDueDate: row.next_due_date,
    endDate: row.end_date,
    recordingMode: row.recording_mode,
    reminderEnabled: row.reminder_enabled === 1,
    reminderDaysBefore: row.reminder_days_before,
    reminderTimeLocal: row.reminder_time_local,
    isActive: row.is_active === 1,
    notes: row.notes,
    ...mapSyncMetadata(row),
  };
}

function mapOccurrenceRow(row: RecurringOccurrenceRow): RecurringOccurrence {
  return {
    id: row.id,
    recurringRuleId: row.recurring_rule_id,
    scheduledDate: row.scheduled_date,
    effectiveDueDate: row.effective_due_date,
    snoozedUntilDate: row.snoozed_until_date,
    expectedAmountMinor: assertPositiveMinorAmount(row.expected_amount_minor, 'expectedAmountMinor'),
    paidAmountMinor:
      row.paid_amount_minor !== null
        ? assertPositiveMinorAmount(row.paid_amount_minor, 'paidAmountMinor')
        : null,
    currencyCode: row.currency_code,
    status: row.status,
    idempotencyKey: row.idempotency_key,
    linkedTransactionId: row.linked_transaction_id,
    notificationId: row.notification_id,
    confirmedAt: row.confirmed_at,
    skippedAt: row.skipped_at,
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

function validateReminderTime(time: string | undefined): string {
  const val = time ?? '09:00';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(val)) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `reminderTimeLocal must be HH:MM (24h); received "${val}".`,
    );
  }
  return val;
}

function validateFrequencyAndUnit(
  frequency: RecurrenceFrequency,
  intervalCount: number,
  customUnit: RecurrenceCustomUnit | null,
): void {
  if (!VALID_FREQUENCIES.has(frequency)) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid frequency: ${String(frequency)}.`);
  }
  if (!Number.isInteger(intervalCount) || intervalCount < 1) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'intervalCount must be an integer >= 1.');
  }
  if (frequency === 'custom') {
    if (!customUnit || !VALID_CUSTOM_UNITS.has(customUnit)) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        'customUnit (day | week | month | year) is required when frequency is custom.',
      );
    }
  } else if (customUnit !== null) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      'customUnit must be null unless frequency is custom.',
    );
  }
}

async function advanceRuleNextDueDateTx(
  txn: SqliteExecutor,
  rule: RecurringRuleRow,
  completedScheduledDate: IsoDateString,
  now: string,
): Promise<void> {
  const candidate = computeNextScheduledDate(
    {
      frequency: rule.frequency,
      intervalCount: rule.interval_count,
      customUnit: rule.custom_unit,
      anchorDay: rule.anchor_day,
      anchorMonth: rule.anchor_month,
    },
    completedScheduledDate,
  );
  if (candidate > rule.next_due_date) {
    await txn.runAsync(
      `UPDATE recurring_rules
       SET next_due_date = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
       WHERE id = ? AND deleted_at IS NULL;`,
      [candidate, now, rule.id],
    );
    rule.next_due_date = candidate;
  }
}

async function materializeOccurrencesInTx(
  txn: SqliteExecutor,
  horizonEndDate: IsoDateString,
  now: string,
): Promise<void> {
  const activeRules = await txn.getAllAsync<RecurringRuleRow>(
    'SELECT * FROM recurring_rules WHERE deleted_at IS NULL AND is_active = 1 ORDER BY next_due_date ASC;',
  );

  for (const rule of activeRules) {
    const effectiveEnd =
      rule.end_date && rule.end_date < horizonEndDate ? rule.end_date : horizonEndDate;
    if (rule.next_due_date > effectiveEnd) {
      continue;
    }

    let cursor = rule.next_due_date;
    let guard = 0;
    while (cursor <= effectiveEnd && guard < 500) {
      guard += 1;
      const occId = generateUuid();
      const idempotencyKey = `${rule.id}:${cursor}`;
      await txn.runAsync(
        `INSERT OR IGNORE INTO recurring_occurrences (
          id, recurring_rule_id, scheduled_date, effective_due_date, snoozed_until_date,
          expected_amount_minor, paid_amount_minor, currency_code, status, idempotency_key,
          linked_transaction_id, notification_id, confirmed_at, skipped_at, notes,
          created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
        ) VALUES (?, ?, ?, ?, NULL, ?, NULL, ?, 'projected', ?, NULL, NULL, NULL, NULL, NULL, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
        [occId, rule.id, cursor, cursor, rule.amount_minor, rule.currency_code, idempotencyKey, now, now],
      );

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
}

async function postOccurrencePaymentTx(
  txn: SqliteExecutor,
  params: {
    occurrence: RecurringOccurrenceRow;
    rule: RecurringRuleRow;
    paidAmountMinor: MinorAmount;
    paidDate: IsoDateString;
    accountId: UUID;
    notes: string | null;
    now: string;
  },
): Promise<{ occurrence: RecurringOccurrence; transaction: Transaction }> {
  const { occurrence, rule, paidAmountMinor, paidDate, accountId, notes, now } = params;

  if (occurrence.status === 'paid' || occurrence.linked_transaction_id !== null) {
    throw new AppDatabaseError(
      'DB_DUPLICATE_OCCURRENCE',
      `Occurrence ${occurrence.id} (${occurrence.scheduled_date}) has already been paid.`,
    );
  }
  if (occurrence.status === 'cancelled') {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      'Cancelled recurring occurrences cannot be marked as paid.',
    );
  }

  const existingTx = await txn.getFirstAsync<{ id: string }>(
    'SELECT id FROM transactions WHERE recurring_occurrence_id = ? AND deleted_at IS NULL;',
    [occurrence.id],
  );
  if (existingTx) {
    throw new AppDatabaseError(
      'DB_DUPLICATE_OCCURRENCE',
      `Occurrence ${occurrence.id} already has linked transaction ${existingTx.id}.`,
    );
  }

  const account = await txn.getFirstAsync<{
    id: string;
    name: string;
    currency_code: CurrencyCode;
    is_archived: number;
  }>('SELECT id, name, currency_code, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL;', [
    accountId,
  ]);
  if (!account) {
    throw new AppDatabaseError('DB_NOT_FOUND', `Account ${accountId} not found.`);
  }
  if (account.is_archived === 1) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `Account "${account.name}" is archived and cannot accept recurring postings.`,
    );
  }
  if (account.currency_code !== rule.currency_code) {
    throw new AppDatabaseError(
      'DB_CURRENCY_MISMATCH',
      `Account currency ${account.currency_code} does not match rule currency ${rule.currency_code}.`,
    );
  }

  const txId = generateUuid();
  await txn.runAsync(
    `INSERT INTO transactions (
      id, account_id, counterparty_account_id, category_id, type,
      transfer_group_id, transfer_leg, amount_minor, currency_code,
      fx_rate_micros, base_amount_minor, transaction_date, transaction_datetime,
      title, notes, source_name, status,
      recurring_rule_id, recurring_occurrence_id, savings_goal_id, loan_id, loan_installment_id,
      receipt_uri, receipt_mime_type, is_recurring_generated,
      created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
    ) VALUES (?, ?, NULL, ?, ?, NULL, NULL, ?, ?, NULL, NULL, ?, ?, ?, ?, NULL, 'completed', ?, ?, NULL, NULL, NULL, NULL, NULL, 1, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
    [
      txId,
      account.id,
      rule.category_id,
      rule.type,
      paidAmountMinor,
      rule.currency_code,
      paidDate,
      now,
      rule.title,
      notes ?? occurrence.notes ?? rule.notes,
      rule.id,
      occurrence.id,
      now,
      now,
    ],
  );

  const deltaMinor = rule.type === 'income' ? paidAmountMinor : -paidAmountMinor;
  assertSafeMinorAmount(deltaMinor, 'balanceDeltaMinor');
  await txn.runAsync(
    `UPDATE accounts
     SET current_balance_minor = current_balance_minor + ?,
         updated_at = ?,
         sync_status = 'dirty',
         sync_version = sync_version + 1
     WHERE id = ? AND deleted_at IS NULL;`,
    [deltaMinor, now, account.id],
  );

  await txn.runAsync(
    `UPDATE recurring_occurrences
     SET status = 'paid',
         paid_amount_minor = ?,
         linked_transaction_id = ?,
         confirmed_at = ?,
         notification_id = NULL,
         notes = COALESCE(?, notes),
         updated_at = ?,
         sync_status = 'dirty',
         sync_version = sync_version + 1
     WHERE id = ? AND deleted_at IS NULL;`,
    [paidAmountMinor, txId, now, notes, now, occurrence.id],
  );

  await advanceRuleNextDueDateTx(txn, rule, occurrence.scheduled_date, now);

  const updatedOcc = await txn.getFirstAsync<RecurringOccurrenceRow>(
    'SELECT * FROM recurring_occurrences WHERE id = ?;',
    [occurrence.id],
  );
  const createdTx = await txn.getFirstAsync<TransactionRow>(
    'SELECT * FROM transactions WHERE id = ?;',
    [txId],
  );
  if (!updatedOcc || !createdTx) {
    throw new AppDatabaseError(
      'DB_TRANSACTION_FAILED',
      'Recurring posting could not be read back after commit.',
    );
  }

  return {
    occurrence: mapOccurrenceRow(updatedOcc),
    transaction: mapTransactionRow(createdTx),
  };
}

export function createRecurringRepository(
  adapter: DbAdapter = appDbAdapter,
): RecurringRepository {
  const listRules: IRecurringRepository['listRules'] = async (options) => {
    return adapter.read(async (db) => {
      const clauses = ['deleted_at IS NULL'];
      if (options?.activeOnly) {
        clauses.push('is_active = 1');
      }
      const rows = await db.getAllAsync<RecurringRuleRow>(
        `SELECT * FROM recurring_rules WHERE ${clauses.join(' AND ')} ORDER BY is_active DESC, next_due_date ASC, title ASC;`,
      );
      return rows.map(mapRuleRow);
    });
  };

  const createRule: IRecurringRepository['createRule'] = async (input) => {
    const title = assertNonEmptyString(input.title, 'Recurring rule title');
    if (input.type !== 'income' && input.type !== 'expense') {
      throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid rule type: ${String(input.type)}.`);
    }
    const amountMinor = assertPositiveMinorAmount(input.amountMinor, 'amountMinor');
    const intervalCount = input.intervalCount ?? 1;
    const customUnit = input.customUnit ?? null;
    validateFrequencyAndUnit(input.frequency, intervalCount, customUnit);

    const startDate = assertIsoDate(input.startDate, 'startDate');
    const endDate =
      input.endDate !== undefined && input.endDate !== null
        ? assertIsoDate(input.endDate, 'endDate')
        : null;
    if (endDate !== null && endDate < startDate) {
      throw new AppDatabaseError('DB_VALIDATION_ERROR', 'endDate must be >= startDate.');
    }

    const recordingMode = input.recordingMode ?? 'manual_confirm';
    if (!VALID_RECORDING_MODES.has(recordingMode)) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        `Invalid recordingMode: ${String(recordingMode)}.`,
      );
    }
    const reminderEnabled = input.reminderEnabled ?? true ? 1 : 0;
    const reminderDaysBefore = input.reminderDaysBefore ?? 1;
    if (!Number.isInteger(reminderDaysBefore) || reminderDaysBefore < 0 || reminderDaysBefore > 30) {
      throw new AppDatabaseError(
        'DB_VALIDATION_ERROR',
        'reminderDaysBefore must be an integer between 0 and 30.',
      );
    }
    const reminderTimeLocal = validateReminderTime(input.reminderTimeLocal);
    const startParts = parseCivilDate(startDate);
    const anchorDay = startParts.day;
    const anchorMonth =
      input.frequency === 'yearly' || (input.frequency === 'custom' && customUnit === 'year')
        ? startParts.month
        : null;

    const id = generateUuid();
    const now = utcNowIso();

    return adapter.write(async (txn) => {
      const account = await txn.getFirstAsync<{
        id: string;
        currency_code: CurrencyCode;
        is_archived: number;
      }>('SELECT id, currency_code, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL;', [
        input.accountId,
      ]);
      if (!account) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Account ${input.accountId} not found.`);
      }
      if (account.is_archived === 1) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'Cannot bind recurring rule to archived account.');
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
          `Category kind '${category.kind}' does not match recurring rule type '${input.type}'.`,
        );
      }

      await txn.runAsync(
        `INSERT INTO recurring_rules (
          id, title, type, account_id, category_id, amount_minor, currency_code,
          frequency, interval_count, custom_unit, anchor_day, anchor_month,
          start_date, next_due_date, end_date, recording_mode,
          reminder_enabled, reminder_days_before, reminder_time_local, is_active, notes,
          created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
        [
          id,
          title,
          input.type,
          account.id,
          category.id,
          amountMinor,
          account.currency_code,
          input.frequency,
          intervalCount,
          customUnit,
          anchorDay,
          anchorMonth,
          startDate,
          startDate,
          endDate,
          recordingMode,
          reminderEnabled,
          reminderDaysBefore,
          reminderTimeLocal,
          input.notes?.trim() || null,
          now,
          now,
        ],
      );

      const created = await txn.getFirstAsync<RecurringRuleRow>(
        'SELECT * FROM recurring_rules WHERE id = ?;',
        [id],
      );
      if (!created) {
        throw new AppDatabaseError('DB_TRANSACTION_FAILED', 'Created recurring rule not found.');
      }
      return mapRuleRow(created);
    });
  };

  const updateRule: IRecurringRepository['updateRule'] = async (id, patch) => {
    return adapter.write(async (txn) => {
      const existing = await txn.getFirstAsync<RecurringRuleRow>(
        'SELECT * FROM recurring_rules WHERE id = ? AND deleted_at IS NULL;',
        [id],
      );
      if (!existing) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Recurring rule ${id} not found.`);
      }

      const nextTitle =
        patch.title !== undefined
          ? assertNonEmptyString(patch.title, 'Recurring rule title')
          : existing.title;
      const nextType = patch.type ?? existing.type;
      if (nextType !== 'income' && nextType !== 'expense') {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid rule type: ${String(nextType)}.`);
      }
      const nextAmountMinor =
        patch.amountMinor !== undefined
          ? assertPositiveMinorAmount(patch.amountMinor, 'amountMinor')
          : existing.amount_minor;
      const nextAccountId = patch.accountId ?? existing.account_id;
      const nextCategoryId = patch.categoryId ?? existing.category_id;
      const nextFrequency = patch.frequency ?? existing.frequency;
      const nextIntervalCount = patch.intervalCount ?? existing.interval_count;
      const nextCustomUnit =
        patch.customUnit !== undefined
          ? patch.customUnit
          : nextFrequency === 'custom'
            ? existing.custom_unit
            : null;
      validateFrequencyAndUnit(nextFrequency, nextIntervalCount, nextCustomUnit);

      const nextStartDate =
        patch.startDate !== undefined
          ? assertIsoDate(patch.startDate, 'startDate')
          : existing.start_date;
      const nextEndDate =
        patch.endDate !== undefined
          ? patch.endDate === null
            ? null
            : assertIsoDate(patch.endDate, 'endDate')
          : existing.end_date;
      if (nextEndDate !== null && nextEndDate < nextStartDate) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'endDate must be >= startDate.');
      }
      const nextDueDate =
        patch.nextDueDate !== undefined
          ? assertIsoDate(patch.nextDueDate, 'nextDueDate')
          : existing.next_due_date;

      const startParts = parseCivilDate(nextStartDate);
      const nextAnchorDay =
        patch.anchorDay !== undefined
          ? patch.anchorDay
          : patch.startDate !== undefined
            ? startParts.day
            : existing.anchor_day;
      const nextAnchorMonth =
        patch.anchorMonth !== undefined
          ? patch.anchorMonth
          : nextFrequency === 'yearly' ||
              (nextFrequency === 'custom' && nextCustomUnit === 'year')
            ? startParts.month
            : null;

      const nextRecordingMode = patch.recordingMode ?? existing.recording_mode;
      if (!VALID_RECORDING_MODES.has(nextRecordingMode)) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Invalid recordingMode: ${String(nextRecordingMode)}.`,
        );
      }
      const nextReminderEnabled =
        patch.reminderEnabled !== undefined
          ? patch.reminderEnabled
            ? 1
            : 0
          : existing.reminder_enabled;
      const nextReminderDays = patch.reminderDaysBefore ?? existing.reminder_days_before;
      const nextReminderTime = validateReminderTime(
        patch.reminderTimeLocal ?? existing.reminder_time_local,
      );
      const nextIsActive =
        patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.is_active;
      const nextNotes =
        patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes;

      const account = await txn.getFirstAsync<{ id: string; currency_code: CurrencyCode }>(
        'SELECT id, currency_code FROM accounts WHERE id = ? AND deleted_at IS NULL;',
        [nextAccountId],
      );
      if (!account) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Account ${nextAccountId} not found.`);
      }
      if (account.currency_code !== existing.currency_code) {
        throw new AppDatabaseError(
          'DB_CURRENCY_MISMATCH',
          `Account currency ${account.currency_code} does not match rule currency ${existing.currency_code}.`,
        );
      }

      const category = await txn.getFirstAsync<{ id: string; kind: CategoryKind }>(
        'SELECT id, kind FROM categories WHERE id = ? AND deleted_at IS NULL;',
        [nextCategoryId],
      );
      if (!category) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Category ${nextCategoryId} not found.`);
      }
      if (category.kind !== nextType) {
        throw new AppDatabaseError(
          'DB_CATEGORY_KIND_MISMATCH',
          `Category kind '${category.kind}' does not match recurring rule type '${nextType}'.`,
        );
      }

      const now = utcNowIso();
      await txn.runAsync(
        `UPDATE recurring_rules SET
          title = ?, type = ?, account_id = ?, category_id = ?, amount_minor = ?,
          frequency = ?, interval_count = ?, custom_unit = ?, anchor_day = ?, anchor_month = ?,
          start_date = ?, next_due_date = ?, end_date = ?, recording_mode = ?,
          reminder_enabled = ?, reminder_days_before = ?, reminder_time_local = ?,
          is_active = ?, notes = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
         WHERE id = ? AND deleted_at IS NULL;`,
        [
          nextTitle,
          nextType,
          nextAccountId,
          nextCategoryId,
          nextAmountMinor,
          nextFrequency,
          nextIntervalCount,
          nextCustomUnit,
          nextAnchorDay,
          nextAnchorMonth,
          nextStartDate,
          nextDueDate,
          nextEndDate,
          nextRecordingMode,
          nextReminderEnabled,
          nextReminderDays,
          nextReminderTime,
          nextIsActive,
          nextNotes,
          now,
          id,
        ],
      );

      if (nextAmountMinor !== existing.amount_minor) {
        await txn.runAsync(
          `UPDATE recurring_occurrences
           SET expected_amount_minor = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
           WHERE recurring_rule_id = ? AND status IN ('projected', 'due') AND linked_transaction_id IS NULL AND deleted_at IS NULL;`,
          [nextAmountMinor, now, id],
        );
      }

      const updated = await txn.getFirstAsync<RecurringRuleRow>(
        'SELECT * FROM recurring_rules WHERE id = ?;',
        [id],
      );
      if (!updated) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Recurring rule ${id} not found after update.`);
      }
      return mapRuleRow(updated);
    });
  };

  const toggleRuleActive = async (id: UUID, isActive: boolean): Promise<RecurringRule> => {
    return updateRule(id, { isActive });
  };

  const materializeOccurrences: IRecurringRepository['materializeOccurrences'] = async (
    horizonEndDate,
  ) => {
    const validHorizon = assertIsoDate(horizonEndDate, 'horizonEndDate');
    const now = utcNowIso();

    return adapter.write(async (txn) => {
      await materializeOccurrencesInTx(txn, validHorizon, now);
      const rows = await txn.getAllAsync<RecurringOccurrenceRow>(
        `SELECT o.*
         FROM recurring_occurrences o
         INNER JOIN recurring_rules r ON r.id = o.recurring_rule_id
         WHERE o.deleted_at IS NULL
           AND r.deleted_at IS NULL
           AND o.scheduled_date <= ?
         ORDER BY o.effective_due_date ASC, o.scheduled_date ASC;`,
        [validHorizon],
      );
      return rows.map(mapOccurrenceRow);
    });
  };

  const runAutoRecordSweep: IRecurringRepository['runAutoRecordSweep'] = async (todayLocalDate) => {
    const validToday = assertIsoDate(todayLocalDate, 'todayLocalDate');
    const now = utcNowIso();

    return adapter.write(async (txn) => {
      await materializeOccurrencesInTx(txn, validToday, now);

      await txn.runAsync(
        `UPDATE recurring_occurrences
         SET status = 'due',
             updated_at = ?,
             sync_status = 'dirty',
             sync_version = sync_version + 1
         WHERE deleted_at IS NULL
           AND status = 'projected'
           AND effective_due_date <= ?
           AND linked_transaction_id IS NULL
           AND recurring_rule_id IN (
             SELECT id FROM recurring_rules WHERE deleted_at IS NULL AND is_active = 1
           );`,
        [now, validToday],
      );

      const eligible = await txn.getAllAsync<{ occurrence_id: string; rule_id: string }>(
        `SELECT o.id AS occurrence_id, r.id AS rule_id
         FROM recurring_occurrences o
         INNER JOIN recurring_rules r ON r.id = o.recurring_rule_id
         WHERE o.deleted_at IS NULL
           AND r.deleted_at IS NULL
           AND r.is_active = 1
           AND r.recording_mode = 'auto_record'
           AND o.status IN ('projected', 'due', 'snoozed')
           AND o.linked_transaction_id IS NULL
           AND o.effective_due_date <= ?
           AND (r.end_date IS NULL OR o.scheduled_date <= r.end_date)
         ORDER BY o.effective_due_date ASC, o.scheduled_date ASC;`,
        [validToday],
      );

      const postedOccurrences: RecurringOccurrence[] = [];
      const createdTransactions: Transaction[] = [];

      for (const item of eligible) {
        const occ = await txn.getFirstAsync<RecurringOccurrenceRow>(
          'SELECT * FROM recurring_occurrences WHERE id = ? AND deleted_at IS NULL;',
          [item.occurrence_id],
        );
        const rule = await txn.getFirstAsync<RecurringRuleRow>(
          'SELECT * FROM recurring_rules WHERE id = ? AND deleted_at IS NULL;',
          [item.rule_id],
        );
        if (!occ || !rule || occ.status === 'paid' || occ.linked_transaction_id !== null) {
          continue;
        }

        const posted = await postOccurrencePaymentTx(txn, {
          occurrence: occ,
          rule,
          paidAmountMinor: occ.expected_amount_minor,
          paidDate: occ.effective_due_date,
          accountId: rule.account_id,
          notes: occ.notes,
          now,
        });
        postedOccurrences.push(posted.occurrence);
        createdTransactions.push(posted.transaction);
      }

      return { postedOccurrences, createdTransactions };
    });
  };

  const markOccurrencePaid: RecurringRepository['markOccurrencePaid'] = async (input) => {
    const now = utcNowIso();

    return adapter.write(async (txn) => {
      const occ = await txn.getFirstAsync<RecurringOccurrenceRow>(
        'SELECT * FROM recurring_occurrences WHERE id = ? AND deleted_at IS NULL;',
        [input.occurrenceId],
      );
      if (!occ) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Occurrence ${input.occurrenceId} not found.`);
      }

      const rule = await txn.getFirstAsync<RecurringRuleRow>(
        'SELECT * FROM recurring_rules WHERE id = ? AND deleted_at IS NULL;',
        [occ.recurring_rule_id],
      );
      if (!rule) {
        throw new AppDatabaseError(
          'DB_NOT_FOUND',
          `Parent recurring rule ${occ.recurring_rule_id} not found.`,
        );
      }

      const rawAmount = input.paidAmountMinor ?? input.actualAmountMinor ?? occ.expected_amount_minor;
      const paidAmountMinor = assertPositiveMinorAmount(rawAmount, 'paidAmountMinor');
      const paidDate =
        input.paidDate !== undefined
          ? assertIsoDate(input.paidDate, 'paidDate')
          : occ.effective_due_date;
      const accountId = input.accountId ?? rule.account_id;
      const notes = input.notes !== undefined ? input.notes?.trim() || null : null;

      return postOccurrencePaymentTx(txn, {
        occurrence: occ,
        rule,
        paidAmountMinor,
        paidDate,
        accountId,
        notes,
        now,
      });
    });
  };

  const skipOccurrence: IRecurringRepository['skipOccurrence'] = async (occurrenceId, notes) => {
    const now = utcNowIso();

    return adapter.write(async (txn) => {
      const occ = await txn.getFirstAsync<RecurringOccurrenceRow>(
        'SELECT * FROM recurring_occurrences WHERE id = ? AND deleted_at IS NULL;',
        [occurrenceId],
      );
      if (!occ) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Occurrence ${occurrenceId} not found.`);
      }
      if (occ.status === 'paid' || occ.linked_transaction_id !== null) {
        throw new AppDatabaseError(
          'DB_DUPLICATE_OCCURRENCE',
          'Cannot skip an occurrence that has already been paid.',
        );
      }
      if (occ.status === 'cancelled') {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', 'Cancelled occurrence cannot be skipped.');
      }

      const rule = await txn.getFirstAsync<RecurringRuleRow>(
        'SELECT * FROM recurring_rules WHERE id = ? AND deleted_at IS NULL;',
        [occ.recurring_rule_id],
      );

      await txn.runAsync(
        `UPDATE recurring_occurrences
         SET status = 'skipped',
             skipped_at = ?,
             linked_transaction_id = NULL,
             notification_id = NULL,
             notes = COALESCE(?, notes),
             updated_at = ?,
             sync_status = 'dirty',
             sync_version = sync_version + 1
         WHERE id = ? AND deleted_at IS NULL;`,
        [now, notes?.trim() || null, now, occurrenceId],
      );

      if (rule) {
        await advanceRuleNextDueDateTx(txn, rule, occ.scheduled_date, now);
      }

      const updated = await txn.getFirstAsync<RecurringOccurrenceRow>(
        'SELECT * FROM recurring_occurrences WHERE id = ?;',
        [occurrenceId],
      );
      if (!updated) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Occurrence ${occurrenceId} missing after skip.`);
      }
      return mapOccurrenceRow(updated);
    });
  };

  const snoozeOccurrence: IRecurringRepository['snoozeOccurrence'] = async (
    occurrenceId,
    snoozeUntilDate,
  ) => {
    const validSnoozeDate = assertIsoDate(snoozeUntilDate, 'snoozeUntilDate');
    const now = utcNowIso();

    return adapter.write(async (txn) => {
      const occ = await txn.getFirstAsync<RecurringOccurrenceRow>(
        'SELECT * FROM recurring_occurrences WHERE id = ? AND deleted_at IS NULL;',
        [occurrenceId],
      );
      if (!occ) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Occurrence ${occurrenceId} not found.`);
      }
      if (occ.status === 'paid' || occ.linked_transaction_id !== null) {
        throw new AppDatabaseError(
          'DB_DUPLICATE_OCCURRENCE',
          'Cannot snooze an occurrence that has already been paid.',
        );
      }
      if (occ.status === 'cancelled' || occ.status === 'skipped') {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Cannot snooze occurrence in status '${occ.status}'.`,
        );
      }

      await txn.runAsync(
        `UPDATE recurring_occurrences
         SET status = 'snoozed',
             snoozed_until_date = ?,
             effective_due_date = ?,
             updated_at = ?,
             sync_status = 'dirty',
             sync_version = sync_version + 1
         WHERE id = ? AND deleted_at IS NULL;`,
        [validSnoozeDate, validSnoozeDate, now, occurrenceId],
      );

      const updated = await txn.getFirstAsync<RecurringOccurrenceRow>(
        'SELECT * FROM recurring_occurrences WHERE id = ?;',
        [occurrenceId],
      );
      if (!updated) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Occurrence ${occurrenceId} missing after snooze.`);
      }
      return mapOccurrenceRow(updated);
    });
  };

  const listUpcomingOccurrences: IRecurringRepository['listUpcomingOccurrences'] = async ({
    fromDate,
    toDate,
    statuses,
  }) => {
    const validFrom = assertIsoDate(fromDate, 'fromDate');
    const validTo = assertIsoDate(toDate, 'toDate');
    const targetStatuses: OccurrenceStatus[] =
      statuses && statuses.length > 0 ? statuses : ['projected', 'due', 'snoozed'];

    for (const s of targetStatuses) {
      if (!VALID_OCCURRENCE_STATUSES.has(s)) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid occurrence status: ${String(s)}.`);
      }
    }

    return adapter.read(async (db) => {
      const placeholders = targetStatuses.map(() => '?').join(', ');
      const rows = await db.getAllAsync<RecurringOccurrenceRow>(
        `SELECT o.*
         FROM recurring_occurrences o
         INNER JOIN recurring_rules r ON r.id = o.recurring_rule_id
         WHERE o.deleted_at IS NULL
           AND r.deleted_at IS NULL
           AND r.is_active = 1
           AND o.effective_due_date >= ?
           AND o.effective_due_date <= ?
           AND o.status IN (${placeholders})
         ORDER BY o.effective_due_date ASC, o.scheduled_date ASC;`,
        [validFrom, validTo, ...targetStatuses],
      );
      return rows.map(mapOccurrenceRow);
    });
  };

  const getUpcomingCalendar: RecurringRepository['getUpcomingCalendar'] = async ({
    fromDate,
    toDate,
    statuses,
    includeInactiveRules = false,
  }) => {
    const validFrom = assertIsoDate(fromDate, 'fromDate');
    const validTo = assertIsoDate(toDate, 'toDate');
    const targetStatuses: OccurrenceStatus[] =
      statuses && statuses.length > 0 ? statuses : ['projected', 'due', 'snoozed'];

    for (const s of targetStatuses) {
      if (!VALID_OCCURRENCE_STATUSES.has(s)) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid occurrence status: ${String(s)}.`);
      }
    }

    return adapter.read(async (db) => {
      const placeholders = targetStatuses.map(() => '?').join(', ');
      const activeClause = includeInactiveRules ? '' : 'AND r.is_active = 1';
      const rows = await db.getAllAsync<
        RecurringOccurrenceRow & {
          rule_title: string;
          rule_type: 'income' | 'expense';
          rule_account_id: string;
          rule_category_id: string;
          rule_frequency: RecurrenceFrequency;
          rule_recording_mode: RecordingMode;
          rule_is_active: number;
        }
      >(
        `SELECT o.*,
                r.title AS rule_title,
                r.type AS rule_type,
                r.account_id AS rule_account_id,
                r.category_id AS rule_category_id,
                r.frequency AS rule_frequency,
                r.recording_mode AS rule_recording_mode,
                r.is_active AS rule_is_active
         FROM recurring_occurrences o
         INNER JOIN recurring_rules r ON r.id = o.recurring_rule_id
         WHERE o.deleted_at IS NULL
           AND r.deleted_at IS NULL
           ${activeClause}
           AND o.effective_due_date >= ?
           AND o.effective_due_date <= ?
           AND o.status IN (${placeholders})
         ORDER BY o.effective_due_date ASC, o.scheduled_date ASC;`,
        [validFrom, validTo, ...targetStatuses],
      );

      return rows.map((row) => ({
        occurrence: mapOccurrenceRow(row),
        ruleTitle: row.rule_title,
        type: row.rule_type,
        accountId: row.rule_account_id,
        categoryId: row.rule_category_id,
        frequency: row.rule_frequency,
        recordingMode: row.rule_recording_mode,
        isRuleActive: row.rule_is_active === 1,
      }));
    });
  };

  const listPaymentHistory: IRecurringRepository['listPaymentHistory'] = async (ruleId) => {
    return adapter.read(async (db) => {
      const rows = await db.getAllAsync<RecurringOccurrenceRow>(
        `SELECT * FROM recurring_occurrences
         WHERE recurring_rule_id = ? AND deleted_at IS NULL
         ORDER BY scheduled_date DESC, created_at DESC;`,
        [ruleId],
      );
      return rows.map(mapOccurrenceRow);
    });
  };

  const softDeleteRule = async (id: UUID): Promise<void> => {
    await adapter.write(async (txn) => {
      const existing = await txn.getFirstAsync<RecurringRuleRow>(
        'SELECT * FROM recurring_rules WHERE id = ? AND deleted_at IS NULL;',
        [id],
      );
      if (!existing) {
        throw new AppDatabaseError('DB_NOT_FOUND', `Recurring rule ${id} not found.`);
      }
      const now = utcNowIso();
      await txn.runAsync(
        `UPDATE recurring_rules
         SET is_active = 0,
             deleted_at = ?,
             updated_at = ?,
             sync_status = 'dirty',
             sync_version = sync_version + 1
         WHERE id = ? AND deleted_at IS NULL;`,
        [now, now, id],
      );
      await txn.runAsync(
        `UPDATE recurring_occurrences
         SET status = 'cancelled',
             notification_id = NULL,
             updated_at = ?,
             sync_status = 'dirty',
             sync_version = sync_version + 1
         WHERE recurring_rule_id = ?
           AND deleted_at IS NULL
           AND linked_transaction_id IS NULL
           AND status IN ('projected', 'due', 'snoozed');`,
        [now, id],
      );
    });
  };

  const setOccurrenceNotificationId = async (
    occurrenceId: UUID,
    notificationId: string | null,
  ): Promise<void> => {
    await adapter.write(async (txn) => {
      const now = utcNowIso();
      await txn.runAsync(
        `UPDATE recurring_occurrences
         SET notification_id = ?,
             updated_at = ?,
             sync_status = 'dirty',
             sync_version = sync_version + 1
         WHERE id = ? AND deleted_at IS NULL;`,
        [notificationId, now, occurrenceId],
      );
    });
  };

  return {
    listRules,
    createRule,
    updateRule,
    toggleRuleActive,
    softDeleteRule,
    setOccurrenceNotificationId,
    materializeOccurrences,
    ensureOccurrencesUpTo: materializeOccurrences,
    runAutoRecordSweep,
    processAutoRecordSweep: runAutoRecordSweep,
    markOccurrencePaid,
    skipOccurrence,
    snoozeOccurrence,
    listUpcomingOccurrences,
    getUpcomingCalendar,
    listPaymentHistory,
    getPaymentHistory: listPaymentHistory,
  };
}

export const recurringRepository: RecurringRepository = createRecurringRepository();
