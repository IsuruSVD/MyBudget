import {
  AppDatabaseError,
  type Account,
  type AccountBalanceTotals,
  type AccountType,
  type CurrencyCode,
  type IAccountRepository,
  type MinorAmount,
  type UUID,
} from '@/types';
import { appDbAdapter, type DbAdapter } from '../client';
import {
  assertCurrencyCode,
  assertNonEmptyString,
  assertSafeMinorAmount,
  generateUuid,
  mapSyncMetadata,
  utcNowIso,
  type SyncRowColumns,
} from '../utils';

interface AccountRow extends SyncRowColumns {
  id: string;
  name: string;
  account_type: AccountType;
  institution_name: string | null;
  account_number_last4: string | null;
  currency_code: CurrencyCode;
  opening_balance_minor: number;
  current_balance_minor: number;
  include_in_total_balance: number;
  include_in_available_balance: number;
  is_archived: number;
  color_token: string | null;
  icon_name: string | null;
  sort_order: number;
}

const VALID_ACCOUNT_TYPES: ReadonlySet<AccountType> = new Set([
  'bank',
  'cash',
  'savings',
  'digital_wallet',
]);

function mapAccountRow(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    accountType: row.account_type,
    institutionName: row.institution_name,
    accountNumberLast4: row.account_number_last4,
    currencyCode: row.currency_code,
    openingBalanceMinor: assertSafeMinorAmount(row.opening_balance_minor, 'openingBalanceMinor'),
    currentBalanceMinor: assertSafeMinorAmount(row.current_balance_minor, 'currentBalanceMinor'),
    includeInTotalBalance: row.include_in_total_balance === 1,
    includeInAvailableBalance: row.include_in_available_balance === 1,
    isArchived: row.is_archived === 1,
    colorToken: row.color_token,
    iconName: row.icon_name,
    sortOrder: row.sort_order,
    ...mapSyncMetadata(row),
  };
}

function validateLast4(last4: string | null | undefined): string | null {
  if (last4 === undefined || last4 === null || last4 === '') {
    return null;
  }
  const trimmed = last4.trim();
  if (!/^\d{4}$/.test(trimmed)) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      'accountNumberLast4 must be exactly 4 digits.',
    );
  }
  return trimmed;
}

export function createAccountRepository(adapter: DbAdapter = appDbAdapter): IAccountRepository {
  return {
    async list(options) {
      return adapter.read(async (db) => {
        const clauses = ['deleted_at IS NULL'];
        const params: (string | number)[] = [];

        if (!options?.includeArchived) {
          clauses.push('is_archived = 0');
        }
        if (options?.currencyCode) {
          clauses.push('currency_code = ?');
          params.push(assertCurrencyCode(options.currencyCode));
        }

        const rows = await db.getAllAsync<AccountRow>(
          `SELECT * FROM accounts WHERE ${clauses.join(' AND ')} ORDER BY is_archived ASC, sort_order ASC, name ASC;`,
          params,
        );
        return rows.map(mapAccountRow);
      });
    },

    async getById(id: UUID) {
      return adapter.read(async (db) => {
        const row = await db.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        return row ? mapAccountRow(row) : null;
      });
    },

    async create(input) {
      const name = assertNonEmptyString(input.name, 'Account name');
      if (!VALID_ACCOUNT_TYPES.has(input.accountType)) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Invalid accountType: ${String(input.accountType)}.`,
        );
      }
      const currencyCode = assertCurrencyCode(input.currencyCode ?? 'LKR');
      const openingBalanceMinor = assertSafeMinorAmount(
        input.openingBalanceMinor,
        'openingBalanceMinor',
      );
      const last4 = validateLast4(input.accountNumberLast4);
      const includeInTotal = input.includeInTotalBalance ?? true ? 1 : 0;
      const includeInAvailable = input.includeInAvailableBalance ?? true ? 1 : 0;
      const sortOrder = input.sortOrder ?? 0;

      const id = generateUuid();
      const now = utcNowIso();

      return adapter.write(async (txn) => {
        await txn.runAsync(
          `INSERT INTO accounts (
            id, name, account_type, institution_name, account_number_last4, currency_code,
            opening_balance_minor, current_balance_minor,
            include_in_total_balance, include_in_available_balance, is_archived,
            color_token, icon_name, sort_order,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            id,
            name,
            input.accountType,
            input.institutionName?.trim() || null,
            last4,
            currencyCode,
            openingBalanceMinor,
            openingBalanceMinor,
            includeInTotal,
            includeInAvailable,
            input.colorToken ?? null,
            input.iconName ?? null,
            sortOrder,
            now,
            now,
          ],
        );

        const created = await txn.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ?;',
          [id],
        );
        if (!created) {
          throw new AppDatabaseError('DB_TRANSACTION_FAILED', 'Created account could not be read back.');
        }
        return mapAccountRow(created);
      });
    },

    async update(id, patch) {
      return adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Account ${id} not found.`);
        }

        const nextName =
          patch.name !== undefined ? assertNonEmptyString(patch.name, 'Account name') : existing.name;
        const nextType = patch.accountType ?? existing.account_type;
        if (!VALID_ACCOUNT_TYPES.has(nextType)) {
          throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid accountType: ${String(nextType)}.`);
        }
        const nextInstitution =
          patch.institutionName !== undefined
            ? patch.institutionName?.trim() || null
            : existing.institution_name;
        const nextLast4 =
          patch.accountNumberLast4 !== undefined
            ? validateLast4(patch.accountNumberLast4)
            : existing.account_number_last4;
        const nextTotal =
          patch.includeInTotalBalance !== undefined
            ? patch.includeInTotalBalance
              ? 1
              : 0
            : existing.include_in_total_balance;
        const nextAvailable =
          patch.includeInAvailableBalance !== undefined
            ? patch.includeInAvailableBalance
              ? 1
              : 0
            : existing.include_in_available_balance;
        const nextArchived =
          patch.isArchived !== undefined ? (patch.isArchived ? 1 : 0) : existing.is_archived;
        const nextColor =
          patch.colorToken !== undefined ? patch.colorToken : existing.color_token;
        const nextIcon = patch.iconName !== undefined ? patch.iconName : existing.icon_name;
        const nextSort = patch.sortOrder ?? existing.sort_order;
        const now = utcNowIso();

        await txn.runAsync(
          `UPDATE accounts SET
            name = ?,
            account_type = ?,
            institution_name = ?,
            account_number_last4 = ?,
            include_in_total_balance = ?,
            include_in_available_balance = ?,
            is_archived = ?,
            color_token = ?,
            icon_name = ?,
            sort_order = ?,
            updated_at = ?,
            sync_status = 'dirty',
            sync_version = sync_version + 1
          WHERE id = ? AND deleted_at IS NULL;`,
          [
            nextName,
            nextType,
            nextInstitution,
            nextLast4,
            nextTotal,
            nextAvailable,
            nextArchived,
            nextColor,
            nextIcon,
            nextSort,
            now,
            id,
          ],
        );

        const updated = await txn.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ?;',
          [id],
        );
        if (!updated) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Account ${id} not found after update.`);
        }
        return mapAccountRow(updated);
      });
    },

    async softDelete(id: UUID) {
      await adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ? AND deleted_at IS NULL;',
          [id],
        );
        if (!existing) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Account ${id} not found.`);
        }

        const txRef = await txn.getFirstAsync<{ cnt: number }>(
          'SELECT COUNT(1) AS cnt FROM transactions WHERE (account_id = ? OR counterparty_account_id = ?) AND deleted_at IS NULL;',
          [id, id],
        );
        if ((txRef?.cnt ?? 0) > 0) {
          throw new AppDatabaseError(
            'DB_CONSTRAINT_VIOLATION',
            'Cannot delete an account with existing transactions; archive it instead.',
          );
        }

        const ruleRef = await txn.getFirstAsync<{ cnt: number }>(
          'SELECT COUNT(1) AS cnt FROM recurring_rules WHERE account_id = ? AND deleted_at IS NULL;',
          [id],
        );
        if ((ruleRef?.cnt ?? 0) > 0) {
          throw new AppDatabaseError(
            'DB_CONSTRAINT_VIOLATION',
            'Cannot delete an account referenced by active recurring rules; archive it instead.',
          );
        }

        const now = utcNowIso();
        await txn.runAsync(
          `UPDATE accounts SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1 WHERE id = ?;`,
          [now, now, id],
        );
      });
    },

    async getBalanceTotals(currencyCode: CurrencyCode): Promise<AccountBalanceTotals> {
      const validCurrency = assertCurrencyCode(currencyCode);
      return adapter.read(async (db) => {
        const rows = await db.getAllAsync<{
          account_type: AccountType;
          current_balance_minor: number;
          include_in_total_balance: number;
          include_in_available_balance: number;
        }>(
          `SELECT account_type, current_balance_minor, include_in_total_balance, include_in_available_balance
           FROM accounts
           WHERE deleted_at IS NULL AND is_archived = 0 AND currency_code = ?;`,
          [validCurrency],
        );

        let totalBig = 0n;
        let availableBig = 0n;
        let savingsBig = 0n;

        for (const row of rows) {
          const bal = BigInt(assertSafeMinorAmount(row.current_balance_minor, 'currentBalanceMinor'));
          if (row.include_in_total_balance === 1) {
            totalBig += bal;
          }
          if (row.include_in_available_balance === 1) {
            availableBig += bal;
          }
          if (row.account_type === 'savings') {
            savingsBig += bal;
          }
        }

        return {
          currencyCode: validCurrency,
          totalBalanceMinor: assertSafeMinorAmount(Number(totalBig), 'totalBalanceMinor'),
          availableBalanceMinor: assertSafeMinorAmount(Number(availableBig), 'availableBalanceMinor'),
          savingsBalanceMinor: assertSafeMinorAmount(Number(savingsBig), 'savingsBalanceMinor'),
          accountCount: rows.length,
        };
      });
    },

    async reconcileAccountBalance(accountId: UUID) {
      return adapter.read(async (db) => {
        const account = await db.getFirstAsync<{
          opening_balance_minor: number;
          current_balance_minor: number;
        }>(
          'SELECT opening_balance_minor, current_balance_minor FROM accounts WHERE id = ? AND deleted_at IS NULL;',
          [accountId],
        );
        if (!account) {
          throw new AppDatabaseError('DB_NOT_FOUND', `Account ${accountId} not found.`);
        }

        const ledgerRows = await db.getAllAsync<{
          type: 'income' | 'expense' | 'internal_transfer';
          transfer_leg: 'debit' | 'credit' | null;
          amount_minor: number;
        }>(
          `SELECT type, transfer_leg, amount_minor
           FROM transactions
           WHERE account_id = ? AND status = 'completed' AND deleted_at IS NULL;`,
          [accountId],
        );

        let computed = BigInt(assertSafeMinorAmount(account.opening_balance_minor, 'openingBalanceMinor'));
        for (const row of ledgerRows) {
          const amt = BigInt(assertSafeMinorAmount(row.amount_minor, 'amountMinor'));
          if (row.type === 'income') {
            computed += amt;
          } else if (row.type === 'expense') {
            computed -= amt;
          } else if (row.type === 'internal_transfer') {
            computed += row.transfer_leg === 'credit' ? amt : -amt;
          }
        }

        const storedBalanceMinor = assertSafeMinorAmount(
          account.current_balance_minor,
          'currentBalanceMinor',
        );
        const ledgerComputedBalanceMinor = assertSafeMinorAmount(
          Number(computed),
          'ledgerComputedBalanceMinor',
        );

        return {
          storedBalanceMinor,
          ledgerComputedBalanceMinor,
          isBalanced: storedBalanceMinor === ledgerComputedBalanceMinor,
        };
      });
    },
  };
}

export const accountRepository: IAccountRepository = createAccountRepository();