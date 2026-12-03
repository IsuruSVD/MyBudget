import {
  AppDatabaseError,
  type CurrencyCode,
  type GoalCompletionEstimate,
  type ISavingsGoalRepository,
  type IsoDateString,
  type MinorAmount,
  type SavingsContribution,
  type SavingsGoal,
  type SavingsGoalStatus,
  type UUID,
} from '@/types';
import { addMonthsClamped, formatCivilDate, parseCivilDate } from '@/utils/calendarMath';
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

interface SavingsGoalRow extends SyncRowColumns {
  id: string;
  name: string;
  linked_account_id: string | null;
  target_amount_minor: number;
  current_saved_minor: number;
  currency_code: CurrencyCode;
  target_date: string | null;
  monthly_contribution_target_minor: number | null;
  status: SavingsGoalStatus;
  icon_name: string | null;
  color_token: string | null;
  notes: string | null;
}

interface SavingsContributionRow extends SyncRowColumns {
  id: string;
  savings_goal_id: string;
  source_account_id: string | null;
  destination_account_id: string | null;
  linked_transaction_id: string | null;
  contribution_type: 'deposit' | 'withdrawal';
  amount_minor: number;
  currency_code: CurrencyCode;
  contribution_date: string;
  notes: string | null;
}

interface AccountLookupRow {
  id: string;
  name: string;
  currency_code: CurrencyCode;
  is_archived: number;
}

const VALID_GOAL_STATUSES: ReadonlySet<SavingsGoalStatus> = new Set([
  'active',
  'completed',
  'paused',
  'archived',
]);

function mapGoalRow(row: SavingsGoalRow): SavingsGoal {
  return {
    id: row.id,
    name: row.name,
    linkedAccountId: row.linked_account_id,
    targetAmountMinor: assertPositiveMinorAmount(row.target_amount_minor, 'targetAmountMinor'),
    currentSavedMinor: assertSafeMinorAmount(row.current_saved_minor, 'currentSavedMinor'),
    currencyCode: row.currency_code,
    targetDate: row.target_date,
    monthlyContributionTargetMinor:
      row.monthly_contribution_target_minor !== null
        ? assertPositiveMinorAmount(
            row.monthly_contribution_target_minor,
            'monthlyContributionTargetMinor',
          )
        : null,
    status: row.status,
    iconName: row.icon_name,
    colorToken: row.color_token,
    notes: row.notes,
    ...mapSyncMetadata(row),
  };
}

function mapContributionRow(row: SavingsContributionRow): SavingsContribution {
  return {
    id: row.id,
    savingsGoalId: row.savings_goal_id,
    sourceAccountId: row.source_account_id,
    destinationAccountId: row.destination_account_id,
    linkedTransactionId: row.linked_transaction_id,
    contributionType: row.contribution_type,
    amountMinor: assertPositiveMinorAmount(row.amount_minor, 'amountMinor'),
    currencyCode: row.currency_code,
    contributionDate: row.contribution_date,
    notes: row.notes,
    ...mapSyncMetadata(row),
  };
}

function divRoundHalfUpBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) return 0;
  const absNum = numerator < 0n ? -numerator : numerator;
  const quotient = (absNum * 2n + denominator) / (denominator * 2n);
  const signed = numerator < 0n ? -quotient : quotient;
  return assertSafeMinorAmount(Number(signed), 'progressBps');
}

async function assertAccountForGoal(
  txn: SqliteExecutor,
  accountId: UUID,
  expectedCurrency: CurrencyCode,
  requireUnarchived: boolean,
): Promise<AccountLookupRow> {
  const acc = await txn.getFirstAsync<AccountLookupRow>(
    'SELECT id, name, currency_code, is_archived FROM accounts WHERE id = ? AND deleted_at IS NULL;',
    [accountId],
  );
  if (!acc) {
    throw new AppDatabaseError('DB_NOT_FOUND', `Account ${accountId} not found.`);
  }
  if (requireUnarchived && acc.is_archived === 1) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `Account "${acc.name}" is archived and cannot accept transfers.`,
    );
  }
  if (acc.currency_code !== expectedCurrency) {
    throw new AppDatabaseError(
      'DB_CURRENCY_MISMATCH',
      `Account "${acc.name}" currency (${acc.currency_code}) does not match goal currency (${expectedCurrency}).`,
    );
  }
  return acc;
}

export function estimateGoalCompletionPure(
  goal: Pick<
    SavingsGoal,
    'id' | 'targetAmountMinor' | 'currentSavedMinor' | 'monthlyContributionTargetMinor'
  >,
  referenceDate?: IsoDateString,
): GoalCompletionEstimate {
  const target = assertPositiveMinorAmount(goal.targetAmountMinor, 'targetAmountMinor');
  const saved = assertSafeMinorAmount(goal.currentSavedMinor, 'currentSavedMinor');
  const remainingMinor = Math.max(0, target - saved);
  const progressBps = divRoundHalfUpBigInt(BigInt(saved) * 10000n, BigInt(target));

  const effectiveRefDate = referenceDate
    ? parseCivilDate(referenceDate)
    : (() => {
        const isoNow = utcNowIso().slice(0, 10);
        return parseCivilDate(isoNow);
      })();

  if (remainingMinor === 0) {
    const refIso = formatCivilDate(
      effectiveRefDate.year,
      effectiveRefDate.month,
      effectiveRefDate.day,
    );
    return {
      goalId: goal.id,
      targetAmountMinor: target,
      currentSavedMinor: saved,
      remainingMinor: 0,
      progressBps,
      monthlyContributionTargetMinor: goal.monthlyContributionTargetMinor,
      monthsNeeded: 0,
      estimatedCompletionMonth: refIso.slice(0, 7),
      estimatedCompletionDate: refIso,
      isTargetMet: true,
    };
  }

  const monthlyTarget = goal.monthlyContributionTargetMinor;
  if (!monthlyTarget || monthlyTarget <= 0) {
    return {
      goalId: goal.id,
      targetAmountMinor: target,
      currentSavedMinor: saved,
      remainingMinor,
      progressBps,
      monthlyContributionTargetMinor: monthlyTarget,
      monthsNeeded: null,
      estimatedCompletionMonth: null,
      estimatedCompletionDate: null,
      isTargetMet: false,
    };
  }

  const monthsNeededBig = (BigInt(remainingMinor) + BigInt(monthlyTarget) - 1n) / BigInt(monthlyTarget);
  const monthsNeeded = Number(monthsNeededBig);
  const projected = addMonthsClamped(
    effectiveRefDate.year,
    effectiveRefDate.month,
    effectiveRefDate.day,
    monthsNeeded,
  );
  const estimatedCompletionDate = formatCivilDate(projected.year, projected.month, projected.day);

  return {
    goalId: goal.id,
    targetAmountMinor: target,
    currentSavedMinor: saved,
    remainingMinor,
    progressBps,
    monthlyContributionTargetMinor: monthlyTarget,
    monthsNeeded,
    estimatedCompletionMonth: estimatedCompletionDate.slice(0, 7),
    estimatedCompletionDate,
    isTargetMet: false,
  };
}

export function createSavingsGoalRepository(
  adapter: DbAdapter = appDbAdapter,
): ISavingsGoalRepository {
  return {
    async listGoals(status) {
      if (status !== undefined && !VALID_GOAL_STATUSES.has(status)) {
        throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid goal status: ${String(status)}.`);
      }
      return adapter.read(async (db) => {
        const clauses = ['deleted_at IS NULL'];
        const params: string[] = [];
        if (status) {
          clauses.push('status = ?');
          params.push(status);
        }
        const rows = await db.getAllAsync<SavingsGoalRow>(
          `SELECT * FROM savings_goals
           WHERE ${clauses.join(' AND ')}
           ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END ASC,
                    COALESCE(target_date, '9999-12-31') ASC,
                    created_at ASC;`,
          params,
        );
        return rows.map(mapGoalRow);
      });
    },

    async getGoalById(id: UUID) {
      return adapter.read(async (db) => {
        const row = await db.getFirstAsync<SavingsGoalRow>(
          'SELECT * FROM savings_goals WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        return row ? mapGoalRow(row) : null;
      });
    },

    async createGoal(input) {
      const name = assertNonEmptyString(input.name, 'Savings goal name');
      const targetAmountMinor = assertPositiveMinorAmount(
        input.targetAmountMinor,
        'targetAmountMinor',
      );
      const currencyCode = assertCurrencyCode(input.currencyCode ?? 'LKR');
      const targetDate =
        input.targetDate !== undefined && input.targetDate !== null
          ? assertIsoDate(input.targetDate, 'targetDate')
          : null;
      const monthlyTargetMinor =
        input.monthlyContributionTargetMinor !== undefined &&
        input.monthlyContributionTargetMinor !== null
          ? assertPositiveMinorAmount(
              input.monthlyContributionTargetMinor,
              'monthlyContributionTargetMinor',
            )
          : null;

      const id = generateUuid();
      const now = utcNowIso();

      return adapter.write(async (txn) => {
        if (input.linkedAccountId) {
          await assertAccountForGoal(txn, input.linkedAccountId, currencyCode, true);
        }

        await txn.runAsync(
          `INSERT INTO savings_goals (
            id, name, linked_account_id, target_amount_minor, current_saved_minor,
            currency_code, target_date, monthly_contribution_target_minor, status,
            icon_name, color_token, notes,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 'active', ?, ?, ?, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            id,
            name,
            input.linkedAccountId ?? null,
            targetAmountMinor,
            currencyCode,
            targetDate,
            monthlyTargetMinor,
            input.iconName ?? null,
            input.colorToken ?? null,
            input.notes?.trim() || null,
            now,
            now,
          ],
        );

        const created = await txn.getFirstAsync<SavingsGoalRow>(
          'SELECT * FROM savings_goals WHERE id = ?;',
          [id],
        );
        if (!created) {
          throw new AppDatabaseError('DB_TRANSACTION_FAILED', 'Created savings goal not found.');
        }
        return mapGoalRow(created);
      });
    },

    async updateGoal(id, patch) {
      return adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<SavingsGoalRow>(
          'SELECT * FROM savings_goals WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Savings goal ${id} not found.`);
        }

        const nextName =
          patch.name !== undefined
            ? assertNonEmptyString(patch.name, 'Savings goal name')
            : existing.name;
        const nextLinkedAccountId =
          patch.linkedAccountId !== undefined ? patch.linkedAccountId : existing.linked_account_id;
        if (nextLinkedAccountId) {
          await assertAccountForGoal(txn, nextLinkedAccountId, existing.currency_code, false);
        }

        const nextTargetMinor =
          patch.targetAmountMinor !== undefined
            ? assertPositiveMinorAmount(patch.targetAmountMinor, 'targetAmountMinor')
            : existing.target_amount_minor;
        const nextTargetDate =
          patch.targetDate !== undefined
            ? patch.targetDate === null
              ? null
              : assertIsoDate(patch.targetDate, 'targetDate')
            : existing.target_date;
        const nextMonthlyTarget =
          patch.monthlyContributionTargetMinor !== undefined
            ? patch.monthlyContributionTargetMinor === null
              ? null
              : assertPositiveMinorAmount(
                  patch.monthlyContributionTargetMinor,
                  'monthlyContributionTargetMinor',
                )
            : existing.monthly_contribution_target_minor;

        let nextStatus = patch.status ?? existing.status;
        if (!VALID_GOAL_STATUSES.has(nextStatus)) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Invalid savings goal status: ${String(nextStatus)}.`,
          );
        }
        if (patch.status === undefined && nextStatus !== 'paused' && nextStatus !== 'archived') {
          nextStatus = existing.current_saved_minor >= nextTargetMinor ? 'completed' : 'active';
        }

        const nextIcon = patch.iconName !== undefined ? patch.iconName : existing.icon_name;
        const nextColor = patch.colorToken !== undefined ? patch.colorToken : existing.color_token;
        const nextNotes =
          patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes;
        const now = utcNowIso();

        await txn.runAsync(
          `UPDATE savings_goals SET
            name = ?, linked_account_id = ?, target_amount_minor = ?,
            target_date = ?, monthly_contribution_target_minor = ?, status = ?,
            icon_name = ?, color_token = ?, notes = ?,
            updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
          WHERE id = ? AND deleted_at IS NULL;`,
          [
            nextName,
            nextLinkedAccountId,
            nextTargetMinor,
            nextTargetDate,
            nextMonthlyTarget,
            nextStatus,
            nextIcon,
            nextColor,
            nextNotes,
            now,
            id,
          ],
        );

        const updated = await txn.getFirstAsync<SavingsGoalRow>(
          'SELECT * FROM savings_goals WHERE id = ?;',
          [id],
        );
        if (!updated) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Savings goal ${id} not found after update.`);
        }
        return mapGoalRow(updated);
      });
    },

    async recordContribution(input) {
      if (input.contributionType !== 'deposit' && input.contributionType !== 'withdrawal') {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Invalid contributionType: ${String(input.contributionType)}.`,
        );
      }
      const amountMinor = assertPositiveMinorAmount(input.amountMinor, 'amountMinor');
      const contributionDate = assertIsoDate(input.contributionDate, 'contributionDate');
      const notes = input.notes?.trim() || null;
      const now = utcNowIso();

      return adapter.write(async (txn) => {
        const goal = await txn.getFirstAsync<SavingsGoalRow>(
          'SELECT * FROM savings_goals WHERE id = ? AND deleted_at IS NULL;',
          [input.savingsGoalId],
        );
        if (!goal) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Savings goal ${input.savingsGoalId} not found.`);
        }
        if (goal.status === 'archived') {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            'Cannot record contributions on an archived savings goal.',
          );
        }

        const nextSavedMinor =
          input.contributionType === 'deposit'
            ? assertSafeMinorAmount(goal.current_saved_minor + amountMinor, 'currentSavedMinor')
            : goal.current_saved_minor - amountMinor;

        if (nextSavedMinor < 0) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Withdrawal (${amountMinor}) exceeds current saved balance (${goal.current_saved_minor}).`,
          );
        }

        let sourceAccountId = input.sourceAccountId ?? null;
        let destinationAccountId = input.destinationAccountId ?? null;
        let linkedTransactionId: string | null = null;

        if (input.transferFundsBetweenAccounts) {
          if (input.contributionType === 'deposit') {
            destinationAccountId = destinationAccountId ?? goal.linked_account_id;
          } else {
            sourceAccountId = sourceAccountId ?? goal.linked_account_id;
          }

          if (!sourceAccountId || !destinationAccountId) {
            throw new AppDatabaseError(
              'DB_VALIDATION_ERROR',
              'Both source and destination accounts are required when transferFundsBetweenAccounts is enabled.',
            );
          }
          if (sourceAccountId === destinationAccountId) {
            throw new AppDatabaseError(
              'DB_TRANSFER_SAME_ACCOUNT',
              'Source and destination accounts must differ for a savings transfer.',
            );
          }

          const fromAcc = await assertAccountForGoal(txn, sourceAccountId, goal.currency_code, true);
          const toAcc = await assertAccountForGoal(
            txn,
            destinationAccountId,
            goal.currency_code,
            true,
          );

          const transferGroupId = generateUuid();
          const debitId = generateUuid();
          const creditId = generateUuid();
          const title = `Savings ${input.contributionType === 'deposit' ? 'Contribution' : 'Withdrawal'}: ${goal.name}`;

          // Paired internal_transfer legs strictly excluded from income/expense aggregates
          await txn.runAsync(
            `INSERT INTO transactions (
              id, account_id, counterparty_account_id, category_id, type,
              transfer_group_id, transfer_leg, amount_minor, currency_code,
              fx_rate_micros, base_amount_minor, transaction_date, transaction_datetime,
              title, notes, source_name, status,
              recurring_rule_id, recurring_occurrence_id, savings_goal_id, loan_id, loan_installment_id,
              receipt_uri, receipt_mime_type, is_recurring_generated,
              created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
            ) VALUES (?, ?, ?, NULL, 'internal_transfer', ?, 'debit', ?, ?, NULL, NULL, ?, ?, ?, ?, NULL, 'completed', NULL, NULL, ?, NULL, NULL, NULL, NULL, 0, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
            [
              debitId,
              fromAcc.id,
              toAcc.id,
              transferGroupId,
              amountMinor,
              goal.currency_code,
              contributionDate,
              now,
              title,
              notes,
              goal.id,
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
            ) VALUES (?, ?, ?, NULL, 'internal_transfer', ?, 'credit', ?, ?, NULL, NULL, ?, ?, ?, ?, NULL, 'completed', NULL, NULL, ?, NULL, NULL, NULL, NULL, 0, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
            [
              creditId,
              toAcc.id,
              fromAcc.id,
              transferGroupId,
              amountMinor,
              goal.currency_code,
              contributionDate,
              now,
              title,
              notes,
              goal.id,
              now,
              now,
            ],
          );

          await txn.runAsync(
            `UPDATE accounts
             SET current_balance_minor = current_balance_minor - ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
             WHERE id = ? AND deleted_at IS NULL;`,
            [amountMinor, now, fromAcc.id],
          );
          await txn.runAsync(
            `UPDATE accounts
             SET current_balance_minor = current_balance_minor + ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
             WHERE id = ? AND deleted_at IS NULL;`,
            [amountMinor, now, toAcc.id],
          );

          linkedTransactionId = debitId;
        } else {
          if (sourceAccountId) {
            await assertAccountForGoal(txn, sourceAccountId, goal.currency_code, false);
          }
          if (destinationAccountId) {
            await assertAccountForGoal(txn, destinationAccountId, goal.currency_code, false);
          }
        }

        const contributionId = generateUuid();
        await txn.runAsync(
          `INSERT INTO savings_contributions (
            id, savings_goal_id, source_account_id, destination_account_id, linked_transaction_id,
            contribution_type, amount_minor, currency_code, contribution_date, notes,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            contributionId,
            goal.id,
            sourceAccountId,
            destinationAccountId,
            linkedTransactionId,
            input.contributionType,
            amountMinor,
            goal.currency_code,
            contributionDate,
            notes,
            now,
            now,
          ],
        );

        let nextStatus = goal.status;
        if (goal.status !== 'paused') {
          nextStatus = nextSavedMinor >= goal.target_amount_minor ? 'completed' : 'active';
        }

        await txn.runAsync(
          `UPDATE savings_goals
           SET current_saved_minor = ?,
               status = ?,
               updated_at = ?,
               sync_status = 'dirty',
               sync_version = sync_version + 1
           WHERE id = ? AND deleted_at IS NULL;`,
          [nextSavedMinor, nextStatus, now, goal.id],
        );

        const updatedGoal = await txn.getFirstAsync<SavingsGoalRow>(
          'SELECT * FROM savings_goals WHERE id = ?;',
          [goal.id],
        );
        const createdContrib = await txn.getFirstAsync<SavingsContributionRow>(
          'SELECT * FROM savings_contributions WHERE id = ?;',
          [contributionId],
        );
        if (!updatedGoal || !createdContrib) {
          throw new AppDatabaseError(
            'DB_TRANSACTION_FAILED',
            'Saved savings contribution could not be read back.',
          );
        }

        return {
          goal: mapGoalRow(updatedGoal),
          contribution: mapContributionRow(createdContrib),
        };
      });
    },

    async listContributions(goalId: UUID) {
      return adapter.read(async (db) => {
        const rows = await db.getAllAsync<SavingsContributionRow>(
          `SELECT * FROM savings_contributions
           WHERE savings_goal_id = ? AND deleted_at IS NULL
           ORDER BY contribution_date DESC, created_at DESC;`,
          [goalId],
        );
        return rows.map(mapContributionRow);
      });
    },

    async softDeleteGoal(id: UUID) {
      await adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<{ id: string }>(
          'SELECT id FROM savings_goals WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Savings goal ${id} not found.`);
        }
        const now = utcNowIso();
        await txn.runAsync(
          `UPDATE savings_contributions
           SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
           WHERE savings_goal_id = ? AND deleted_at IS NULL;`,
          [now, now, id],
        );
        await txn.runAsync(
          `UPDATE savings_goals
           SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
           WHERE id = ?;`,
          [now, now, id],
        );
      });
    },

    estimateGoalCompletion(goal, referenceDate) {
      return estimateGoalCompletionPure(goal, referenceDate);
    },
  };
}

export const savingsGoalRepository: ISavingsGoalRepository = createSavingsGoalRepository();
