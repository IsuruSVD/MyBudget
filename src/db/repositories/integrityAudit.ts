import { appDbAdapter, type DbAdapter } from '../client';
import { utcNowIso } from '../utils';

export interface IntegrityAuditChecks {
  foreignKeyViolations: number;
  unbalancedAccounts: string[];
  brokenTransferGroups: string[];
  unpaidOccurrencesWithTransactions: number;
  duplicateRecurringPostings: number;
  inconsistentLoans: string[];
  floatMonetaryColumns: string[];
  floatMonetaryValues: number;
}

export interface IntegrityAuditReport {
  passed: boolean;
  checkedAt: string;
  checks: IntegrityAuditChecks;
  issues: string[];
}

/**
 * Runs read-only SQLite financial & relational integrity checks per DB_ARCHITECTURE.md Section 9.
 */
export async function runIntegrityAudit(
  adapter: DbAdapter = appDbAdapter,
): Promise<IntegrityAuditReport> {
  return adapter.read(async (db) => {
    const issues: string[] = [];

    // 1. PRAGMA foreign_key_check
    const fkRows = await db.getAllAsync<{
      table: string;
      rowid: number;
      parent: string;
      fkid: number;
    }>('PRAGMA foreign_key_check;');
    if (fkRows.length > 0) {
      issues.push(`Detected ${fkRows.length} foreign key violation(s).`);
    }

    // 2. Account balance reconciliation invariant
    const accountRows = await db.getAllAsync<{
      id: string;
      name: string;
      opening_balance_minor: number;
      current_balance_minor: number;
    }>('SELECT id, name, opening_balance_minor, current_balance_minor FROM accounts WHERE deleted_at IS NULL;');

    const unbalancedAccounts: string[] = [];
    for (const acc of accountRows) {
      const ledgerRows = await db.getAllAsync<{
        type: 'income' | 'expense' | 'internal_transfer';
        transfer_leg: 'debit' | 'credit' | null;
        amount_minor: number;
      }>(
        `SELECT type, transfer_leg, amount_minor
         FROM transactions
         WHERE account_id = ? AND status = 'completed' AND deleted_at IS NULL;`,
        [acc.id],
      );

      let computed = BigInt(acc.opening_balance_minor);
      for (const row of ledgerRows) {
        const amt = BigInt(row.amount_minor);
        if (row.type === 'income') computed += amt;
        else if (row.type === 'expense') computed -= amt;
        else if (row.type === 'internal_transfer') {
          computed += row.transfer_leg === 'credit' ? amt : -amt;
        }
      }

      if (computed !== BigInt(acc.current_balance_minor)) {
        unbalancedAccounts.push(acc.id);
        issues.push(
          `Account "${acc.name}" (${acc.id}) balance mismatch: stored=${acc.current_balance_minor}, computed=${computed.toString()}.`,
        );
      }
    }

    // 3. Internal transfer symmetry invariant
    const transferGroups = await db.getAllAsync<{
      transfer_group_id: string;
      leg_count: number;
      debit_count: number;
      credit_count: number;
      distinct_currencies: number;
      debit_sum: number;
      credit_sum: number;
    }>(
      `SELECT
        transfer_group_id,
        COUNT(1) AS leg_count,
        SUM(CASE WHEN transfer_leg = 'debit' THEN 1 ELSE 0 END) AS debit_count,
        SUM(CASE WHEN transfer_leg = 'credit' THEN 1 ELSE 0 END) AS credit_count,
        COUNT(DISTINCT currency_code) AS distinct_currencies,
        COALESCE(SUM(CASE WHEN transfer_leg = 'debit' THEN amount_minor ELSE 0 END), 0) AS debit_sum,
        COALESCE(SUM(CASE WHEN transfer_leg = 'credit' THEN amount_minor ELSE 0 END), 0) AS credit_sum
       FROM transactions
       WHERE type = 'internal_transfer' AND deleted_at IS NULL
       GROUP BY transfer_group_id;`,
    );

    const brokenTransferGroups: string[] = [];
    for (const grp of transferGroups) {
      const sameCurrencyMismatch =
        grp.distinct_currencies === 1 && grp.debit_sum !== grp.credit_sum;
      if (
        grp.leg_count !== 2 ||
        grp.debit_count !== 1 ||
        grp.credit_count !== 1 ||
        sameCurrencyMismatch
      ) {
        brokenTransferGroups.push(grp.transfer_group_id);
        issues.push(`Internal transfer group ${grp.transfer_group_id} failed symmetry invariant.`);
      }
    }

    // 4. Unpaid occurrence exclusion invariant
    const unpaidWithTx = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(1) AS cnt
       FROM recurring_occurrences
       WHERE status != 'paid' AND linked_transaction_id IS NOT NULL AND deleted_at IS NULL;`,
    );
    const unpaidOccurrencesWithTransactions = unpaidWithTx?.cnt ?? 0;
    if (unpaidOccurrencesWithTransactions > 0) {
      issues.push(
        `Detected ${unpaidOccurrencesWithTransactions} unpaid recurring occurrence(s) linked to a transaction.`,
      );
    }

    // 5. Idempotent posting invariant
    const dupOccurrences = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(1) AS cnt FROM (
        SELECT recurring_rule_id, scheduled_date
        FROM recurring_occurrences
        WHERE deleted_at IS NULL
        GROUP BY recurring_rule_id, scheduled_date
        HAVING COUNT(1) > 1
      );`,
    );
    const dupOccurrenceTx = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(1) AS cnt FROM (
        SELECT recurring_occurrence_id
        FROM transactions
        WHERE recurring_occurrence_id IS NOT NULL AND deleted_at IS NULL
        GROUP BY recurring_occurrence_id
        HAVING COUNT(1) > 1
      );`,
    );
    const duplicateRecurringPostings = (dupOccurrences?.cnt ?? 0) + (dupOccurrenceTx?.cnt ?? 0);
    if (duplicateRecurringPostings > 0) {
      issues.push(`Detected ${duplicateRecurringPostings} duplicate recurring posting(s).`);
    }

    // 6. Loans & installment balance consistency invariant
    const inconsistentLoans: string[] = [];
    const loanRows = await db.getAllAsync<{
      id: string;
      title: string;
      principal_minor: number;
      outstanding_principal_minor: number;
      status: string;
    }>(
      'SELECT id, title, principal_minor, outstanding_principal_minor, status FROM loans WHERE deleted_at IS NULL;',
    );
    for (const loan of loanRows) {
      if (
        loan.outstanding_principal_minor < 0 ||
        loan.outstanding_principal_minor > loan.principal_minor ||
        (loan.status === 'settled' && loan.outstanding_principal_minor !== 0)
      ) {
        inconsistentLoans.push(loan.id);
        issues.push(
          `Loan "${loan.title}" (${loan.id}) failed principal/status invariant: outstanding=${loan.outstanding_principal_minor}, principal=${loan.principal_minor}, status=${loan.status}.`,
        );
      }

      const badInstallments = await db.getFirstAsync<{ cnt: number }>(
        `SELECT COUNT(1) AS cnt
         FROM loan_installments
         WHERE loan_id = ?
           AND deleted_at IS NULL
           AND (
             paid_amount_minor < 0
             OR paid_amount_minor > scheduled_total_minor
             OR scheduled_principal_minor + scheduled_interest_minor != scheduled_total_minor
           );`,
        [loan.id],
      );
      if ((badInstallments?.cnt ?? 0) > 0) {
        if (!inconsistentLoans.includes(loan.id)) inconsistentLoans.push(loan.id);
        issues.push(
          `Loan "${loan.title}" (${loan.id}) has ${badInstallments?.cnt} inconsistent installment(s).`,
        );
      }
    }

    const orphanLoanTx = await db.getAllAsync<{ id: string; loan_installment_id: string }>(
      `SELECT t.id, t.loan_installment_id
       FROM transactions t
       LEFT JOIN loan_installments li
         ON li.id = t.loan_installment_id AND li.deleted_at IS NULL
       WHERE t.deleted_at IS NULL
         AND t.loan_installment_id IS NOT NULL
         AND (li.id IS NULL OR li.loan_id != t.loan_id);`,
    );
    for (const badTx of orphanLoanTx) {
      if (!inconsistentLoans.includes(badTx.id)) inconsistentLoans.push(badTx.id);
      issues.push(
        `Transaction ${badTx.id} references invalid/mismatched loan_installment_id ${badTx.loan_installment_id}.`,
      );
    }

    // 7. Zero float storage check (schema affinity + stored runtime values)
    const tableRows = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';",
    );
    const floatMonetaryColumns: string[] = [];
    for (const tbl of tableRows) {
      const cols = await db.getAllAsync<{ name: string; type: string }>(
        `PRAGMA table_info(${tbl.name});`,
      );
      for (const col of cols) {
        if (col.name.endsWith('_minor') && col.type.toUpperCase() !== 'INTEGER') {
          floatMonetaryColumns.push(`${tbl.name}.${col.name}:${col.type}`);
        }
      }
    }
    if (floatMonetaryColumns.length > 0) {
      issues.push(`Non-INTEGER minor column(s): ${floatMonetaryColumns.join(', ')}`);
    }

    const floatTxVals = await db.getFirstAsync<{ cnt: number }>(
      "SELECT COUNT(1) AS cnt FROM transactions WHERE typeof(amount_minor) = 'real';",
    );
    const floatAccVals = await db.getFirstAsync<{ cnt: number }>(
      "SELECT COUNT(1) AS cnt FROM accounts WHERE typeof(opening_balance_minor) = 'real' OR typeof(current_balance_minor) = 'real';",
    );
    const floatLoanVals = await db.getFirstAsync<{ cnt: number }>(
      "SELECT COUNT(1) AS cnt FROM loans WHERE typeof(principal_minor) = 'real' OR typeof(outstanding_principal_minor) = 'real';",
    );
    const floatLoanInstVals = await db.getFirstAsync<{ cnt: number }>(
      "SELECT COUNT(1) AS cnt FROM loan_installments WHERE typeof(scheduled_total_minor) = 'real' OR typeof(paid_amount_minor) = 'real';",
    );
    const floatMonetaryValues =
      (floatTxVals?.cnt ?? 0) +
      (floatAccVals?.cnt ?? 0) +
      (floatLoanVals?.cnt ?? 0) +
      (floatLoanInstVals?.cnt ?? 0);
    if (floatMonetaryValues > 0) {
      issues.push(`Detected ${floatMonetaryValues} real/float monetary value(s) stored in SQLite.`);
    }

    return {
      passed: issues.length === 0,
      checkedAt: utcNowIso(),
      checks: {
        foreignKeyViolations: fkRows.length,
        unbalancedAccounts,
        brokenTransferGroups,
        unpaidOccurrencesWithTransactions,
        duplicateRecurringPostings,
        inconsistentLoans,
        floatMonetaryColumns,
        floatMonetaryValues,
      },
      issues,
    };
  });
}
