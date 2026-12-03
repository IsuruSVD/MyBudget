import type { MigrationDefinition } from './v000_bootstrap';

/**
 * Phase 02 baseline schema migration (MB-009).
 * Creates all 12 domain tables and 22 indexes defined in docs/DB_ARCHITECTURE.md (Section 4),
 * complementing schema_migrations and sync_checkpoints from v000 (14 tables total).
 */
export const v001InitialSchemaMigration: MigrationDefinition = {
  version: 1,
  name: 'v001_initial_schema',
  checksum: 'mb-009-v001-initial-schema-v1',
  up: async (txn) => {
    await txn.execAsync(`
      -- 1. APP SETTINGS
      CREATE TABLE IF NOT EXISTS app_settings (
          id                      TEXT PRIMARY KEY NOT NULL,
          primary_currency        TEXT NOT NULL DEFAULT 'LKR' CHECK (length(primary_currency) = 3),
          theme_preference        TEXT NOT NULL DEFAULT 'system' CHECK (theme_preference IN ('light', 'dark', 'system')),
          month_start_day         INTEGER NOT NULL DEFAULT 1 CHECK (month_start_day BETWEEN 1 AND 28),
          notifications_enabled   INTEGER NOT NULL DEFAULT 1 CHECK (notifications_enabled IN (0, 1)),
          default_reminder_hour   INTEGER NOT NULL DEFAULT 9 CHECK (default_reminder_hour BETWEEN 0 AND 23),
          default_reminder_minute INTEGER NOT NULL DEFAULT 0 CHECK (default_reminder_minute BETWEEN 0 AND 59),
          biometric_lock_enabled  INTEGER NOT NULL DEFAULT 0 CHECK (biometric_lock_enabled IN (0, 1)),
          ai_insights_opt_in      INTEGER NOT NULL DEFAULT 0 CHECK (ai_insights_opt_in IN (0, 1)),
          created_at              TEXT NOT NULL,
          updated_at              TEXT NOT NULL,
          deleted_at              TEXT NULL,
          sync_status             TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version            INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at          TEXT NULL,
          device_id               TEXT NULL
      );

      -- 2. ACCOUNTS & WALLETS
      CREATE TABLE IF NOT EXISTS accounts (
          id                              TEXT PRIMARY KEY NOT NULL,
          name                            TEXT NOT NULL CHECK (length(trim(name)) > 0),
          account_type                    TEXT NOT NULL CHECK (account_type IN ('bank', 'cash', 'savings', 'digital_wallet')),
          institution_name                TEXT NULL,
          account_number_last4            TEXT NULL CHECK (account_number_last4 IS NULL OR length(account_number_last4) = 4),
          currency_code                   TEXT NOT NULL DEFAULT 'LKR' CHECK (length(currency_code) = 3),
          opening_balance_minor           INTEGER NOT NULL DEFAULT 0,
          current_balance_minor           INTEGER NOT NULL DEFAULT 0,
          include_in_total_balance        INTEGER NOT NULL DEFAULT 1 CHECK (include_in_total_balance IN (0, 1)),
          include_in_available_balance    INTEGER NOT NULL DEFAULT 1 CHECK (include_in_available_balance IN (0, 1)),
          is_archived                     INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
          color_token                     TEXT NULL,
          icon_name                       TEXT NULL,
          sort_order                      INTEGER NOT NULL DEFAULT 0,
          created_at                      TEXT NOT NULL,
          updated_at                      TEXT NOT NULL,
          deleted_at                      TEXT NULL,
          sync_status                     TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version                    INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at                  TEXT NULL,
          device_id                       TEXT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_accounts_active_sort
          ON accounts(is_archived, sort_order, name)
          WHERE deleted_at IS NULL;

      CREATE INDEX IF NOT EXISTS idx_accounts_sync_dirty
          ON accounts(sync_status, updated_at)
          WHERE sync_status != 'synced';

      -- 3. CATEGORIES (INCOME & EXPENSE)
      CREATE TABLE IF NOT EXISTS categories (
          id                  TEXT PRIMARY KEY NOT NULL,
          name                TEXT NOT NULL CHECK (length(trim(name)) > 0),
          kind                TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
          parent_category_id  TEXT NULL REFERENCES categories(id) ON DELETE RESTRICT,
          icon_name           TEXT NOT NULL,
          color_token         TEXT NOT NULL,
          is_system           INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
          is_archived         INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
          sort_order          INTEGER NOT NULL DEFAULT 0,
          created_at          TEXT NOT NULL,
          updated_at          TEXT NOT NULL,
          deleted_at          TEXT NULL,
          sync_status         TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version        INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at      TEXT NULL,
          device_id           TEXT NULL,
          CHECK (parent_category_id IS NULL OR parent_category_id != id)
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_unique_active_name
          ON categories(lower(trim(name)), kind)
          WHERE deleted_at IS NULL;

      CREATE INDEX IF NOT EXISTS idx_categories_kind_sort
          ON categories(kind, is_archived, sort_order)
          WHERE deleted_at IS NULL;

      -- 4. RECURRING RULES
      CREATE TABLE IF NOT EXISTS recurring_rules (
          id                      TEXT PRIMARY KEY NOT NULL,
          title                   TEXT NOT NULL CHECK (length(trim(title)) > 0),
          type                    TEXT NOT NULL CHECK (type IN ('income', 'expense')),
          account_id              TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
          category_id             TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
          amount_minor            INTEGER NOT NULL CHECK (amount_minor > 0),
          currency_code           TEXT NOT NULL DEFAULT 'LKR' CHECK (length(currency_code) = 3),
          frequency               TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'quarterly', 'semi_annual', 'yearly', 'custom')),
          interval_count          INTEGER NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
          custom_unit             TEXT NULL CHECK (custom_unit IS NULL OR custom_unit IN ('day', 'week', 'month', 'year')),
          anchor_day              INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
          anchor_month            INTEGER NULL CHECK (anchor_month IS NULL OR anchor_month BETWEEN 1 AND 12),
          start_date              TEXT NOT NULL CHECK (length(start_date) = 10),
          next_due_date           TEXT NOT NULL CHECK (length(next_due_date) = 10),
          end_date                TEXT NULL CHECK (end_date IS NULL OR (length(end_date) = 10 AND end_date >= start_date)),
          recording_mode          TEXT NOT NULL DEFAULT 'manual_confirm' CHECK (recording_mode IN ('manual_confirm', 'auto_record')),
          reminder_enabled        INTEGER NOT NULL DEFAULT 1 CHECK (reminder_enabled IN (0, 1)),
          reminder_days_before    INTEGER NOT NULL DEFAULT 1 CHECK (reminder_days_before BETWEEN 0 AND 30),
          reminder_time_local     TEXT NOT NULL DEFAULT '09:00' CHECK (length(reminder_time_local) = 5),
          is_active               INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          notes                   TEXT NULL,
          created_at              TEXT NOT NULL,
          updated_at              TEXT NOT NULL,
          deleted_at              TEXT NULL,
          sync_status             TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version            INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at          TEXT NULL,
          device_id               TEXT NULL,
          CHECK (
              (frequency = 'custom' AND custom_unit IS NOT NULL)
              OR (frequency != 'custom' AND custom_unit IS NULL)
          )
      );

      CREATE INDEX IF NOT EXISTS idx_recurring_rules_active_due
          ON recurring_rules(is_active, next_due_date)
          WHERE deleted_at IS NULL;

      -- 5. SAVINGS GOALS
      CREATE TABLE IF NOT EXISTS savings_goals (
          id                                  TEXT PRIMARY KEY NOT NULL,
          name                                TEXT NOT NULL CHECK (length(trim(name)) > 0),
          linked_account_id                   TEXT NULL REFERENCES accounts(id) ON DELETE SET NULL,
          target_amount_minor                 INTEGER NOT NULL CHECK (target_amount_minor > 0),
          current_saved_minor                 INTEGER NOT NULL DEFAULT 0 CHECK (current_saved_minor >= 0),
          currency_code                       TEXT NOT NULL DEFAULT 'LKR' CHECK (length(currency_code) = 3),
          target_date                         TEXT NULL CHECK (target_date IS NULL OR length(target_date) = 10),
          monthly_contribution_target_minor   INTEGER NULL CHECK (monthly_contribution_target_minor IS NULL OR monthly_contribution_target_minor > 0),
          status                              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'paused', 'archived')),
          icon_name                           TEXT NULL,
          color_token                         TEXT NULL,
          notes                               TEXT NULL,
          created_at                          TEXT NOT NULL,
          updated_at                          TEXT NOT NULL,
          deleted_at                          TEXT NULL,
          sync_status                         TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version                        INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at                      TEXT NULL,
          device_id                           TEXT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_savings_goals_status
          ON savings_goals(status, target_date)
          WHERE deleted_at IS NULL;

      -- 6. LOANS & DEBTS
      CREATE TABLE IF NOT EXISTS loans (
          id                          TEXT PRIMARY KEY NOT NULL,
          direction                   TEXT NOT NULL CHECK (direction IN ('borrowed', 'lent')),
          counterparty_name           TEXT NOT NULL CHECK (length(trim(counterparty_name)) > 0),
          title                       TEXT NOT NULL CHECK (length(trim(title)) > 0),
          linked_account_id           TEXT NULL REFERENCES accounts(id) ON DELETE SET NULL,
          principal_minor             INTEGER NOT NULL CHECK (principal_minor > 0),
          outstanding_principal_minor INTEGER NOT NULL CHECK (outstanding_principal_minor >= 0 AND outstanding_principal_minor <= principal_minor),
          interest_rate_bps           INTEGER NOT NULL DEFAULT 0 CHECK (interest_rate_bps >= 0),
          currency_code               TEXT NOT NULL DEFAULT 'LKR' CHECK (length(currency_code) = 3),
          start_date                  TEXT NOT NULL CHECK (length(start_date) = 10),
          end_date                    TEXT NULL CHECK (end_date IS NULL OR (length(end_date) = 10 AND end_date >= start_date)),
          repayment_frequency         TEXT NOT NULL DEFAULT 'monthly' CHECK (repayment_frequency IN ('weekly', 'monthly', 'quarterly', 'yearly', 'custom', 'lump_sum')),
          total_installments          INTEGER NULL CHECK (total_installments IS NULL OR total_installments >= 1),
          status                      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'defaulted', 'written_off')),
          reminder_enabled            INTEGER NOT NULL DEFAULT 1 CHECK (reminder_enabled IN (0, 1)),
          notes                       TEXT NULL,
          created_at                  TEXT NOT NULL,
          updated_at                  TEXT NOT NULL,
          deleted_at                  TEXT NULL,
          sync_status                 TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version                INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at              TEXT NULL,
          device_id                   TEXT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_loans_status_direction
          ON loans(status, direction, start_date)
          WHERE deleted_at IS NULL;

      -- 7. TRANSACTIONS LEDGER
      CREATE TABLE IF NOT EXISTS transactions (
          id                      TEXT PRIMARY KEY NOT NULL,
          account_id              TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
          counterparty_account_id TEXT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
          category_id             TEXT NULL REFERENCES categories(id) ON DELETE RESTRICT,
          type                    TEXT NOT NULL CHECK (type IN ('income', 'expense', 'internal_transfer')),
          transfer_group_id       TEXT NULL,
          transfer_leg            TEXT NULL CHECK (transfer_leg IS NULL OR transfer_leg IN ('debit', 'credit')),
          amount_minor            INTEGER NOT NULL CHECK (amount_minor > 0),
          currency_code           TEXT NOT NULL DEFAULT 'LKR' CHECK (length(currency_code) = 3),
          fx_rate_micros          INTEGER NULL CHECK (fx_rate_micros IS NULL OR fx_rate_micros > 0),
          base_amount_minor       INTEGER NULL CHECK (base_amount_minor IS NULL OR base_amount_minor > 0),
          transaction_date        TEXT NOT NULL CHECK (length(transaction_date) = 10),
          transaction_datetime    TEXT NOT NULL,
          title                   TEXT NOT NULL CHECK (length(trim(title)) > 0),
          notes                   TEXT NULL,
          source_name             TEXT NULL,
          status                  TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided')),
          recurring_rule_id       TEXT NULL REFERENCES recurring_rules(id) ON DELETE SET NULL,
          recurring_occurrence_id TEXT NULL,
          savings_goal_id         TEXT NULL REFERENCES savings_goals(id) ON DELETE SET NULL,
          loan_id                 TEXT NULL REFERENCES loans(id) ON DELETE SET NULL,
          loan_installment_id     TEXT NULL,
          receipt_uri             TEXT NULL,
          receipt_mime_type       TEXT NULL,
          is_recurring_generated  INTEGER NOT NULL DEFAULT 0 CHECK (is_recurring_generated IN (0, 1)),
          created_at              TEXT NOT NULL,
          updated_at              TEXT NOT NULL,
          deleted_at              TEXT NULL,
          sync_status             TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version            INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at          TEXT NULL,
          device_id               TEXT NULL,
          CHECK (
              (
                  type = 'internal_transfer'
                  AND transfer_group_id IS NOT NULL
                  AND transfer_leg IN ('debit', 'credit')
                  AND counterparty_account_id IS NOT NULL
                  AND counterparty_account_id != account_id
                  AND category_id IS NULL
                  AND is_recurring_generated = 0
              )
              OR
              (
                  type IN ('income', 'expense')
                  AND category_id IS NOT NULL
                  AND transfer_group_id IS NULL
                  AND transfer_leg IS NULL
                  AND counterparty_account_id IS NULL
              )
          )
      );

      CREATE INDEX IF NOT EXISTS idx_transactions_date_type
          ON transactions(transaction_date DESC, transaction_datetime DESC, type)
          WHERE deleted_at IS NULL AND status = 'completed';

      CREATE INDEX IF NOT EXISTS idx_transactions_account_date
          ON transactions(account_id, transaction_date DESC, transaction_datetime DESC)
          WHERE deleted_at IS NULL AND status = 'completed';

      CREATE INDEX IF NOT EXISTS idx_transactions_category_date
          ON transactions(category_id, transaction_date DESC)
          WHERE deleted_at IS NULL AND status = 'completed' AND type IN ('income', 'expense');

      CREATE INDEX IF NOT EXISTS idx_transactions_transfer_group
          ON transactions(transfer_group_id)
          WHERE transfer_group_id IS NOT NULL AND deleted_at IS NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_unique_occurrence
          ON transactions(recurring_occurrence_id)
          WHERE recurring_occurrence_id IS NOT NULL AND deleted_at IS NULL;

      CREATE INDEX IF NOT EXISTS idx_transactions_ai_variable_scan
          ON transactions(type, is_recurring_generated, loan_id, transaction_date)
          WHERE deleted_at IS NULL AND status = 'completed' AND type IN ('income', 'expense');

      CREATE INDEX IF NOT EXISTS idx_transactions_sync_dirty
          ON transactions(sync_status, updated_at)
          WHERE sync_status != 'synced';

      -- 8. RECURRING OCCURRENCE LEDGER
      CREATE TABLE IF NOT EXISTS recurring_occurrences (
          id                      TEXT PRIMARY KEY NOT NULL,
          recurring_rule_id       TEXT NOT NULL REFERENCES recurring_rules(id) ON DELETE CASCADE,
          scheduled_date          TEXT NOT NULL CHECK (length(scheduled_date) = 10),
          effective_due_date      TEXT NOT NULL CHECK (length(effective_due_date) = 10),
          snoozed_until_date      TEXT NULL CHECK (snoozed_until_date IS NULL OR length(snoozed_until_date) = 10),
          expected_amount_minor   INTEGER NOT NULL CHECK (expected_amount_minor > 0),
          paid_amount_minor       INTEGER NULL CHECK (paid_amount_minor IS NULL OR paid_amount_minor > 0),
          currency_code           TEXT NOT NULL DEFAULT 'LKR' CHECK (length(currency_code) = 3),
          status                  TEXT NOT NULL DEFAULT 'projected' CHECK (status IN ('projected', 'due', 'snoozed', 'paid', 'skipped', 'cancelled')),
          idempotency_key         TEXT NOT NULL,
          linked_transaction_id   TEXT NULL REFERENCES transactions(id) ON DELETE SET NULL,
          notification_id         TEXT NULL,
          confirmed_at            TEXT NULL,
          skipped_at              TEXT NULL,
          notes                   TEXT NULL,
          created_at              TEXT NOT NULL,
          updated_at              TEXT NOT NULL,
          deleted_at              TEXT NULL,
          sync_status             TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version            INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at          TEXT NULL,
          device_id               TEXT NULL,
          CHECK (
              (status = 'paid' AND linked_transaction_id IS NOT NULL AND paid_amount_minor IS NOT NULL AND confirmed_at IS NOT NULL)
              OR
              (status != 'paid' AND linked_transaction_id IS NULL)
          )
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_occurrences_idempotent_schedule
          ON recurring_occurrences(recurring_rule_id, scheduled_date)
          WHERE deleted_at IS NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS idx_occurrences_idempotency_key
          ON recurring_occurrences(idempotency_key)
          WHERE deleted_at IS NULL;

      CREATE INDEX IF NOT EXISTS idx_occurrences_due_window
          ON recurring_occurrences(status, effective_due_date)
          WHERE deleted_at IS NULL;

      -- 9. MONTHLY BUDGETS
      CREATE TABLE IF NOT EXISTS budgets (
          id                      TEXT PRIMARY KEY NOT NULL,
          category_id             TEXT NULL REFERENCES categories(id) ON DELETE RESTRICT,
          budget_month            TEXT NOT NULL CHECK (length(budget_month) = 7),
          limit_minor             INTEGER NOT NULL CHECK (limit_minor > 0),
          currency_code           TEXT NOT NULL DEFAULT 'LKR' CHECK (length(currency_code) = 3),
          warning_threshold_bps   INTEGER NOT NULL DEFAULT 8000 CHECK (warning_threshold_bps BETWEEN 100 AND 10000),
          rollover_enabled        INTEGER NOT NULL DEFAULT 0 CHECK (rollover_enabled IN (0, 1)),
          notes                   TEXT NULL,
          created_at              TEXT NOT NULL,
          updated_at              TEXT NOT NULL,
          deleted_at              TEXT NULL,
          sync_status             TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version            INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at          TEXT NULL,
          device_id               TEXT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_unique_month_category
          ON budgets(budget_month, COALESCE(category_id, '__OVERALL__'), currency_code)
          WHERE deleted_at IS NULL;

      -- 10. SAVINGS CONTRIBUTIONS
      CREATE TABLE IF NOT EXISTS savings_contributions (
          id                      TEXT PRIMARY KEY NOT NULL,
          savings_goal_id         TEXT NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
          source_account_id       TEXT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
          destination_account_id  TEXT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
          linked_transaction_id   TEXT NULL REFERENCES transactions(id) ON DELETE SET NULL,
          contribution_type       TEXT NOT NULL CHECK (contribution_type IN ('deposit', 'withdrawal')),
          amount_minor            INTEGER NOT NULL CHECK (amount_minor > 0),
          currency_code           TEXT NOT NULL DEFAULT 'LKR' CHECK (length(currency_code) = 3),
          contribution_date       TEXT NOT NULL CHECK (length(contribution_date) = 10),
          notes                   TEXT NULL,
          created_at              TEXT NOT NULL,
          updated_at              TEXT NOT NULL,
          deleted_at              TEXT NULL,
          sync_status             TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version            INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at          TEXT NULL,
          device_id               TEXT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_savings_contributions_goal_date
          ON savings_contributions(savings_goal_id, contribution_date DESC)
          WHERE deleted_at IS NULL;

      -- 11. LOAN REPAYMENT SCHEDULES (INSTALLMENTS)
      CREATE TABLE IF NOT EXISTS loan_installments (
          id                          TEXT PRIMARY KEY NOT NULL,
          loan_id                     TEXT NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
          installment_number          INTEGER NOT NULL CHECK (installment_number >= 1),
          due_date                    TEXT NOT NULL CHECK (length(due_date) = 10),
          scheduled_principal_minor   INTEGER NOT NULL DEFAULT 0 CHECK (scheduled_principal_minor >= 0),
          scheduled_interest_minor    INTEGER NOT NULL DEFAULT 0 CHECK (scheduled_interest_minor >= 0),
          scheduled_total_minor       INTEGER NOT NULL CHECK (scheduled_total_minor > 0),
          paid_amount_minor           INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount_minor >= 0),
          status                      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'overdue', 'waived')),
          linked_transaction_id       TEXT NULL REFERENCES transactions(id) ON DELETE SET NULL,
          paid_at                     TEXT NULL,
          notification_id             TEXT NULL,
          notes                       TEXT NULL,
          created_at                  TEXT NOT NULL,
          updated_at                  TEXT NOT NULL,
          deleted_at                  TEXT NULL,
          sync_status                 TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version                INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at              TEXT NULL,
          device_id                   TEXT NULL,
          CHECK (scheduled_principal_minor + scheduled_interest_minor = scheduled_total_minor)
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_loan_installments_unique_num
          ON loan_installments(loan_id, installment_number)
          WHERE deleted_at IS NULL;

      CREATE INDEX IF NOT EXISTS idx_loan_installments_due
          ON loan_installments(status, due_date)
          WHERE deleted_at IS NULL;

      -- 12. FORECAST SNAPSHOTS
      CREATE TABLE IF NOT EXISTS forecast_snapshots (
          id                              TEXT PRIMARY KEY NOT NULL,
          generated_at                    TEXT NOT NULL,
          horizon_months                  INTEGER NOT NULL CHECK (horizon_months IN (1, 3, 6, 12)),
          base_month                      TEXT NOT NULL CHECK (length(base_month) = 7),
          currency_code                   TEXT NOT NULL DEFAULT 'LKR' CHECK (length(currency_code) = 3),
          starting_balance_minor          INTEGER NOT NULL,
          projected_income_minor          INTEGER NOT NULL,
          projected_expense_minor         INTEGER NOT NULL,
          projected_net_minor             INTEGER NOT NULL,
          projected_ending_balance_minor  INTEGER NOT NULL,
          projected_savings_minor         INTEGER NOT NULL,
          confidence_level                TEXT NOT NULL CHECK (confidence_level IN ('high', 'medium', 'low')),
          confidence_score_bps            INTEGER NOT NULL CHECK (confidence_score_bps BETWEEN 0 AND 10000),
          assumptions_json                TEXT NOT NULL,
          breakdown_json                  TEXT NOT NULL,
          source_data_watermark           TEXT NOT NULL,
          created_at                      TEXT NOT NULL,
          updated_at                      TEXT NOT NULL,
          deleted_at                      TEXT NULL,
          sync_status                     TEXT NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict')),
          sync_version                    INTEGER NOT NULL DEFAULT 1 CHECK (sync_version >= 1),
          last_synced_at                  TEXT NULL,
          device_id                       TEXT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_forecast_snapshots_lookup
          ON forecast_snapshots(currency_code, horizon_months, base_month, generated_at DESC)
          WHERE deleted_at IS NULL;
    `);
  },
};