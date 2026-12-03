import type { MigrationDefinition } from './v000_bootstrap';

/**
 * Phase 06 query & index tuning migration (MB-036).
 * Strictly additive partial/covering indexes preserving all 14 tables (22 -> 38 total indexes):
 * - Eliminates TEMP B-TREE sorts on paginated transaction lists (created_at DESC tiebreaker).
 * - Adds currency/date covering index for analytics cashflow, category history & budget queries.
 * - Eliminates full-table scans on integrityAudit loan/transfer checks and outbound sync dirty batches.
 */
export const v003QueryTuningIndexesMigration: MigrationDefinition = {
  version: 3,
  name: 'v003_query_tuning_indexes',
  checksum: 'mb-036-v003-query-tuning-indexes-v1',
  up: async (txn) => {
    await txn.execAsync(`
      -- Paginated transaction list ordering (eliminates TEMP B-TREE on created_at DESC)
      CREATE INDEX IF NOT EXISTS idx_transactions_list_order
          ON transactions(transaction_date DESC, transaction_datetime DESC, created_at DESC)
          WHERE deleted_at IS NULL AND status = 'completed';

      CREATE INDEX IF NOT EXISTS idx_transactions_account_list_order
          ON transactions(account_id, transaction_date DESC, transaction_datetime DESC, created_at DESC)
          WHERE deleted_at IS NULL AND status = 'completed';

      -- Covering index for analytics cashflow, category history/breakdown & budget spend queries
      CREATE INDEX IF NOT EXISTS idx_transactions_currency_date_report
          ON transactions(currency_code, transaction_date, type, category_id, amount_minor, is_recurring_generated, loan_id, transfer_leg)
          WHERE deleted_at IS NULL AND status = 'completed';

      -- Integrity audit partial indexes (orphan loan tx & transfer group symmetry)
      CREATE INDEX IF NOT EXISTS idx_transactions_loan_installment
          ON transactions(loan_installment_id, loan_id)
          WHERE deleted_at IS NULL AND loan_installment_id IS NOT NULL;

      CREATE INDEX IF NOT EXISTS idx_transactions_transfer_audit
          ON transactions(transfer_group_id, transfer_leg, currency_code, amount_minor)
          WHERE type = 'internal_transfer' AND deleted_at IS NULL;

      -- Exact dirty-queue partial indexes across all 11 syncable tables (WHERE sync_status = 'dirty')
      CREATE INDEX IF NOT EXISTS idx_app_settings_dirty_queue
          ON app_settings(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_accounts_dirty_queue
          ON accounts(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_categories_dirty_queue
          ON categories(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_transactions_dirty_queue
          ON transactions(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_budgets_dirty_queue
          ON budgets(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_recurring_rules_dirty_queue
          ON recurring_rules(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_recurring_occurrences_dirty_queue
          ON recurring_occurrences(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_savings_goals_dirty_queue
          ON savings_goals(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_savings_contributions_dirty_queue
          ON savings_contributions(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_loans_dirty_queue
          ON loans(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';

      CREATE INDEX IF NOT EXISTS idx_loan_installments_dirty_queue
          ON loan_installments(updated_at ASC, id ASC)
          WHERE sync_status = 'dirty';
    `);
  },
};
