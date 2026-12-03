# MyBudget — Offline-First SQLite Database Schema & Backend Architecture

**Project:** MyBudget – Personal Finance Management App  
**Task:** `MB-004` (Phase 01 — Foundation)  
**Owner:** `Techknowlk_BackEnd`  
**Status:** `Review` (Pending Gate `G1` cross-spec alignment & `Techknowlk_CEO` sign-off)  
**Canonical Shared Path:** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_DB_ARCHITECTURE.md`  
**Repository Mirror Path:** `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\docs\DB_ARCHITECTURE.md`  
**Schema Version:** `1` (`v1_initial_schema`)  
**Target Stack:** React Native + Expo (`expo-sqlite`), TypeScript (`strict: true`), Zustand, future Firebase Firestore Sync  
**Last Updated:** `2026-12-01`

---

## 1. Architectural Overview & Non-Negotiable Rules

MyBudget is an **offline-first** personal finance application. All user reads and writes execute against a local SQLite database via `expo-sqlite`, with deterministic integer arithmetic, ACID transaction boundaries, and built-in metadata for future Firebase cloud synchronization.

### 1.1 Non-Negotiable Financial & Data Integrity Rules

1. **Integer Minor Currency Units Only (`*_minor`):**
   - Every monetary value in SQLite and TypeScript MUST be stored and computed as a signed 64-bit SQLite `INTEGER` (within JS safe integer bounds `Number.MAX_SAFE_INTEGER = 9,007,199,254,740,991`), representing the currency's smallest indivisible unit (e.g., LKR cents/paisa, AUD/USD cents).
   - **Zero floating-point math:** `REAL` / `FLOAT` SQLite column types are prohibited for financial amounts, balances, budgets, or totals.
   - **Rates & Percentages as Integers:**
     - Percentages / utilization warning thresholds / annual interest rates use **basis points (`*_bps`)**, where `10000 = 100.00%` and `1 = 0.01%`.
     - FX conversion rates (future multi-currency) use **micros (`*_micros`)**, where `1_000_000 = 1.000000`.
   - **Input Parsing Rule:** Decimal user input (e.g. `"1250.50"`) MUST be parsed via deterministic string splitting (major digits + minor digits padded/validated to currency scale), never `Math.round(parseFloat(input) * 100)`.

2. **Supported Currency Scale Table (`LKR` Primary, Multi-Currency Ready):**
   | `currency_code` | Currency Name | Minor Unit | Scale Exponent | Minor Units per Major (`1.00`) |
   | :--- | :--- | :--- | :---: | :---: |
   | `LKR` | Sri Lankan Rupee *(Primary)* | Cent | `2` | `100` |
   | `AUD` | Australian Dollar | Cent | `2` | `100` |
| `USD` | US Dollar | Cent | `2` | `100` |
   | `EUR` | Euro | Cent | `2` | `100` |
   | `GBP` | British Pound | Penny | `2` | `100` |
   | `JPY` | Japanese Yen *(Future)* | Yen | `0` | `1` |

3. **Strict Internal Transfer Exclusion:**
   - Internal account transfers (`transactions.type = 'internal_transfer'`) are modeled as **paired double-entry legs** (`transfer_leg = 'debit'` on source account, `transfer_leg = 'credit'` on destination account, sharing `transfer_group_id`).
   - All income, expense, budget utilization, cashflow report, and forecasting variable-average queries MUST filter `type IN ('income', 'expense') AND status = 'completed' AND deleted_at IS NULL`.
   - Internal transfers adjust account balances (`accounts.current_balance_minor`) atomically without ever inflating income or expense totals.

4. **Strict Separation of Recurring Definitions, Occurrence Ledger, and Completed Transactions:**
   - `recurring_rules` holds schedule definitions.
   - `recurring_occurrences` holds projected, due, snoozed, skipped, cancelled, and paid schedule instances.
   - `transactions` holds **only actual completed (or explicitly voided) financial movements**.
   - **Unpaid Guarantee:** A SQLite `CHECK` constraint enforces that any occurrence with `status != 'paid'` MUST have `linked_transaction_id IS NULL`. Unpaid recurring bills can **never** appear in `transactions` or expense totals.

5. **Idempotent Recurrence Posting & Calendar Safety:**
   - Duplicate postings are prevented by two unique constraints:
     - `UNIQUE(recurring_rule_id, scheduled_date) WHERE deleted_at IS NULL` on `recurring_occurrences`
     - `UNIQUE(idempotency_key) WHERE deleted_at IS NULL` (`idempotency_key = '<rule_id>:<scheduled_date>'`)
     - `UNIQUE(recurring_occurrence_id) WHERE recurring_occurrence_id IS NOT NULL AND deleted_at IS NULL` on `transactions`
   - Month-end clamping (e.g., `31` -> Feb `28`/`29` -> Mar `31`) preserves `anchor_day` on `recurring_rules` while recording the clamped `scheduled_date` on each `recurring_occurrences` row.

6. **Double-Counting Prevention Tagging (for `TechknowLK_AI`):**
   - Every transaction created from a recurring occurrence sets `is_recurring_generated = 1` and `recurring_occurrence_id = <occurrence.id>`.
   - Every transaction linked to a tracked loan disbursement or installment repayment sets `loan_id = <loan.id>` (and `loan_installment_id` when applicable).
   - `IAnalyticsReadRepository` (`getMonthlyCashflowSeries` and `getCategorySpendHistory`) strictly excludes **both** `is_recurring_generated = 1` **and** `loan_id IS NOT NULL` when computing `variableIncomeMinor`, `variableExpenseMinor`, and `CategoryMonthlySpendDTO.variableAmountMinor`, ensuring recurring bills and active loan installments are never double-counted alongside `getScheduledRecurringCommitments` and `getActiveLoanCommitments`.

7. **SQLite Engine & ACID Transaction Configuration:**
   - Always execute on database open:
     ```sql
     PRAGMA foreign_keys = ON;
     PRAGMA journal_mode = WAL;
     PRAGMA synchronous = NORMAL;
     PRAGMA busy_timeout = 5000;
     ```
   - Every multi-step write (transaction + balance update, internal transfer pair, occurrence payment, savings contribution, loan installment payment) MUST run inside `BEGIN IMMEDIATE` ... `COMMIT`, rolling back cleanly on any error.

---

## 2. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    app_settings {
        TEXT id PK
        TEXT primary_currency
        TEXT theme_preference
        INTEGER month_start_day
        INTEGER notifications_enabled
        INTEGER ai_insights_opt_in
    }

    accounts {
        TEXT id PK
        TEXT name
        TEXT account_type
        TEXT currency_code
        INTEGER opening_balance_minor
        INTEGER current_balance_minor
        INTEGER include_in_total_balance
        INTEGER include_in_available_balance
        INTEGER is_archived
        TEXT sync_status
    }

    categories {
        TEXT id PK
        TEXT name
        TEXT kind
        TEXT parent_category_id FK
        TEXT icon_name
        TEXT color_token
        INTEGER is_system
        INTEGER is_archived
        TEXT sync_status
    }

    transactions {
        TEXT id PK
        TEXT account_id FK
        TEXT counterparty_account_id FK
        TEXT category_id FK
        TEXT type
        TEXT transfer_group_id
        TEXT transfer_leg
        INTEGER amount_minor
        TEXT currency_code
        TEXT transaction_date
        TEXT status
        TEXT recurring_rule_id FK
        TEXT recurring_occurrence_id FK
        TEXT savings_goal_id FK
        TEXT loan_id FK
        TEXT loan_installment_id FK
        INTEGER is_recurring_generated
        TEXT sync_status
    }

    budgets {
        TEXT id PK
        TEXT category_id FK
        TEXT budget_month
        INTEGER limit_minor
        TEXT currency_code
        INTEGER warning_threshold_bps
        INTEGER rollover_enabled
        TEXT sync_status
    }

    recurring_rules {
        TEXT id PK
        TEXT title
        TEXT type
        TEXT account_id FK
        TEXT category_id FK
        INTEGER amount_minor
        TEXT currency_code
        TEXT frequency
        INTEGER interval_count
        TEXT custom_unit
        INTEGER anchor_day
        INTEGER anchor_month
        TEXT start_date
        TEXT next_due_date
        TEXT end_date
        TEXT recording_mode
        INTEGER is_active
        TEXT sync_status
    }

    recurring_occurrences {
        TEXT id PK
        TEXT recurring_rule_id FK
        TEXT scheduled_date
        TEXT effective_due_date
        TEXT snoozed_until_date
        INTEGER expected_amount_minor
        INTEGER paid_amount_minor
        TEXT status
        TEXT idempotency_key
        TEXT linked_transaction_id FK
        TEXT sync_status
    }

    savings_goals {
        TEXT id PK
        TEXT name
        TEXT linked_account_id FK
        INTEGER target_amount_minor
        INTEGER current_saved_minor
        TEXT currency_code
        TEXT target_date
        INTEGER monthly_contribution_target_minor
        TEXT status
        TEXT sync_status
    }

    savings_contributions {
        TEXT id PK
        TEXT savings_goal_id FK
        TEXT source_account_id FK
        TEXT destination_account_id FK
        TEXT linked_transaction_id FK
        TEXT contribution_type
        INTEGER amount_minor
        TEXT contribution_date
        TEXT sync_status
    }

    loans {
        TEXT id PK
        TEXT direction
        TEXT counterparty_name
        TEXT title
        TEXT linked_account_id FK
        INTEGER principal_minor
        INTEGER outstanding_principal_minor
        INTEGER interest_rate_bps
        TEXT currency_code
        TEXT start_date
        TEXT repayment_frequency
        TEXT status
        TEXT sync_status
    }

    loan_installments {
        TEXT id PK
        TEXT loan_id FK
        INTEGER installment_number
        TEXT due_date
        INTEGER scheduled_total_minor
        INTEGER paid_amount_minor
        TEXT status
        TEXT linked_transaction_id FK
        TEXT sync_status
    }

    forecast_snapshots {
        TEXT id PK
        TEXT generated_at
        INTEGER horizon_months
        TEXT base_month
        TEXT currency_code
        INTEGER projected_income_minor
        INTEGER projected_expense_minor
        INTEGER projected_ending_balance_minor
        TEXT confidence_level
        TEXT source_data_watermark
    }

    accounts ||--o{ transactions : "holds ledger entries"
    accounts ||--o{ recurring_rules : "funds or receives"
    accounts ||--o{ savings_goals : "optional linked wallet"
    accounts ||--o{ loans : "optional disbursement/repayment account"
    categories ||--o{ categories : "optional parent"
    categories ||--o{ transactions : "classifies income/expense"
    categories ||--o{ budgets : "monthly limit"
    categories ||--o{ recurring_rules : "default category"
    recurring_rules ||--o{ recurring_occurrences : "generates schedule instances"
    recurring_occurrences ||--o| transactions : "posts upon payment"
    savings_goals ||--o{ savings_contributions : "tracks deposits/withdrawals"
    savings_contributions ||--o| transactions : "optional linked transfer"
    loans ||--o{ loan_installments : "amortizes schedule"
    loan_installments ||--o| transactions : "records payment"
```

---

## 3. Standard Sync & Audit Column Contract

Every domain table (`app_settings`, `accounts`, `categories`, `transactions`, `budgets`, `recurring_rules`, `recurring_occurrences`, `savings_goals`, `savings_contributions`, `loans`, `loan_installments`, `forecast_snapshots`) carries the following uniform sync metadata block:

| Column | SQLite Type | Constraints | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY NOT NULL` | Client-generated UUID v4 (`xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`) |
| `created_at` | `TEXT` | `NOT NULL` | Creation timestamp in ISO-8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`) |
| `updated_at` | `TEXT` | `NOT NULL` | Last mutation timestamp in ISO-8601 UTC |
| `deleted_at` | `TEXT` | `NULL` | Soft-delete tombstone UTC timestamp; `NULL` means active |
| `sync_status` | `TEXT` | `NOT NULL DEFAULT 'dirty' CHECK (sync_status IN ('dirty', 'synced', 'conflict'))` | Dirty tracking for future Firebase outbox sync |
| `sync_version` | `INTEGER` | `NOT NULL DEFAULT 1 CHECK (sync_version >= 1)` | Monotonic integer bumped on every local edit |
| `last_synced_at` | `TEXT` | `NULL` | Timestamp of last confirmed Firebase sync |
| `device_id` | `TEXT` | `NULL` | Originating installation device UUID |

---

## 4. Complete Normalized SQLite DDL (`v1_initial_schema`)

> **Migration Policy:** Migrations are **strictly additive and idempotent**. Version `v1` creates all tables and indexes below inside a single migration transaction and records the applied version in `schema_migrations`.

```sql
PRAGMA foreign_keys = ON;

-- ============================================================================
-- 0. LOCAL INFRASTRUCTURE TABLES (NOT SYNCED TO CLOUD)
-- ============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
    version     INTEGER PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    checksum    TEXT NOT NULL,
    applied_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_checkpoints (
    key         TEXT PRIMARY KEY NOT NULL,
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

-- ============================================================================
-- 1. APP SETTINGS (SINGLE PROFILE ROW, SYNC-READY)
-- ============================================================================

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

-- ============================================================================
-- 2. ACCOUNTS & WALLETS
-- ============================================================================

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

-- ============================================================================
-- 3. CATEGORIES (INCOME & EXPENSE)
-- ============================================================================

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

-- ============================================================================
-- 4. RECURRING RULES (SCHEDULE DEFINITIONS)
-- ============================================================================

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

-- ============================================================================
-- 5. SAVINGS GOALS
-- ============================================================================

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

-- ============================================================================
-- 6. LOANS & DEBTS
-- ============================================================================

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

-- ============================================================================
-- 7. TRANSACTIONS LEDGER (COMPLETED & VOIDED FINANCIAL MOVEMENTS ONLY)
-- ============================================================================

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

-- ============================================================================
-- 8. RECURRING OCCURRENCE LEDGER (PROJECTED / DUE / SNOOZED / SKIPPED / PAID)
-- ============================================================================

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

-- ============================================================================
-- 9. MONTHLY BUDGETS
-- ============================================================================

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

-- ============================================================================
-- 10. SAVINGS CONTRIBUTIONS
-- ============================================================================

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

-- ============================================================================
-- 11. LOAN REPAYMENT SCHEDULES (INSTALLMENTS)
-- ============================================================================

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

-- ============================================================================
-- 12. FORECAST SNAPSHOTS (CACHE & EXPLAINABILITY LOG)
-- ============================================================================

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
```

### 4.2 Additive Query & Index Tuning Migration (`v3`, `MB-036`)

Version `v3` (`v003_query_tuning_indexes`) adds 16 non-destructive partial/covering indexes (38 total indexes across the unchanged 14 tables) to eliminate `TEMP B-TREE` sorts and table scans identified during `EXPLAIN QUERY PLAN` hardening:

- **Transaction pagination & reports:** `idx_transactions_list_order`, `idx_transactions_account_list_order`, `idx_transactions_currency_date_report`.
- **Integrity audit partial indexes:** `idx_transactions_loan_installment`, `idx_transactions_transfer_audit`.
- **Outbound sync dirty queues (`WHERE sync_status = 'dirty'`):** `idx_*_dirty_queue` on `(updated_at ASC, id ASC)` for all 11 syncable tables.

### 4.1 Default System Seed Data (`v1` Seed)

1. **`app_settings`:** Insert 1 default row (`primary_currency = 'LKR'`, `theme_preference = 'system'`, `month_start_day = 1`, `notifications_enabled = 1`).
2. **Default `categories` (`is_system = 1`):**
   - **Income:** `Salary`, `Freelance & Side Income`, `Business Income`, `Investments & Interest`, `Gifts & Allowances`, `Other Income`.
   - **Expense:** `Food & Dining`, `Groceries`, `Transport & Fuel`, `Utilities & Bills`, `Housing & Rent`, `Healthcare`, `Education`, `Shopping`, `Entertainment`, `Family & Dependents`, `Loan Repayment`, `Other Expense`.
3. System categories may be archived (`is_archived = 1`) only if unused, or kept visible; hard deletion is blocked when referenced by `transactions` or `recurring_rules` (`ON DELETE RESTRICT`).

---

## 5. Recurrence Scheduler & Calendar Edge-Case Specification

### 5.1 Month-End & Leap-Year Date Clamping Rules

Date arithmetic MUST operate on calendar tuples `(year, month, day)` in local civil calendar form (`YYYY-MM-DD`) without timezone-offset shifting (`Date.UTC` or pure integer calendar math):

- **`daysInMonth(year, month)`:**
  - `isLeapYear(y) = (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0)`
  - Feb returns `29` on leap years, `28` otherwise; `{4, 6, 9, 11}` return `30`; others return `31`.
- **Month-Stepping Rule (`monthly`, `quarterly` = 3 months, `semi_annual` = 6 months, `yearly` = 12 months, `custom` with `month`/`year`):**
  - Always step from `anchor_day` stored on `recurring_rules`, **never** from the previously clamped day!
  - `targetDay = Math.min(rule.anchor_day, daysInMonth(targetYear, targetMonth))`.
  - **Example (Non-Leap Year 2025):** `start_date = 2025-01-31` (`anchor_day = 31`) -> `2025-02-28` -> `2025-03-31` -> `2025-04-30` -> `2025-05-31`.
  - **Example (Leap Year 2024):** `start_date = 2024-01-31` (`anchor_day = 31`) -> `2024-02-29` -> `2024-03-31`.
  - **Example (Yearly Leap Day):** `start_date = 2024-02-29` (`anchor_day = 29`, `anchor_month = 2`) -> `2025-02-28` -> `2026-02-28` -> `2027-02-28` -> `2028-02-29`.
- **Day/Week-Stepping Rule (`daily`, `weekly`, `custom` with `day`/`week`):**
  - Add exact `interval_count` days (`weekly` = `7 * interval_count` days) via pure Julian/epoch-day integer addition.

### 5.2 Occurrence Lifecycle & Idempotency State Machine

```text
[recurring_rules]
       │
       │ materializeOccurrences(horizonEndDate)
       ▼ (INSERT OR IGNORE using idempotency_key = rule_id + ":" + scheduled_date)
  [projected] ──(today >= effective_due_date)──► [due]
       │                                           │
       ├──── snooze(newDate) ─────────────────────► [snoozed] (effective_due_date = newDate)
       │                                           │
       ├──── skip() ──────────────────────────────► [skipped] (linked_transaction_id = NULL)
       │                                           │
       └──── markPaid() / auto_record sweep ──────► [paid] ──► Atomic TX creates 1 row in [transactions]
                                                               + updates [accounts.current_balance_minor]
```

- **Auto-Record Sweep (`recording_mode = 'auto_record'`):** Runs on app foreground / dashboard open inside `BEGIN IMMEDIATE`. Only posts occurrences where `effective_due_date <= todayLocalDate` and `status IN ('projected', 'due', 'snoozed')`.
- **Duplicate Prevention:** Even if two concurrent calls run, `UNIQUE(idempotency_key)` and `UNIQUE(recurring_occurrence_id)` on `transactions` ensure at most **one** posted transaction per scheduled date.
- **Unpaid Items Guarantee:** `projected`, `due`, `snoozed`, `skipped`, and `cancelled` occurrences have `linked_transaction_id IS NULL` and NEVER modify account balances or appear in completed expense reports.

---

## 6. Future Firebase Cloud Sync Readiness

1. **Firestore Document Mapping:**
   - Top-level user scope: `users/{firebaseUid}/{tableName}/{recordId}`
   - Synced tables: `app_settings`, `accounts`, `categories`, `transactions`, `budgets`, `recurring_rules`, `recurring_occurrences`, `savings_goals`, `savings_contributions`, `loans`, `loan_installments`.
   - Local-only tables (excluded from sync): `schema_migrations`, `sync_checkpoints`. (`forecast_snapshots` is optional/derived locally from synced ledger state).
2. **Outbound Delta Protocol:**
   - Any local insert/update/soft-delete sets `sync_status = 'dirty'`, `updated_at = utcNow()`, and increments `sync_version = sync_version + 1`.
   - Sync worker reads rows `WHERE sync_status = 'dirty' ORDER BY updated_at ASC LIMIT ?`, pushes batches to Firestore, and on acknowledgement updates `sync_status = 'synced'`, `last_synced_at = utcNow()` (only if `sync_version` did not change mid-flight).
3. **Inbound Pull & Conflict Resolution Policy:**
   - Cursor stored in `sync_checkpoints('firebase_last_pull_at')`.
   - **Non-ledger metadata** (`app_settings`, `categories`, `budgets`, `savings_goals`): Deterministic Last-Write-Wins (LWW) comparing `(updated_at, sync_version, device_id)`.
   - **Financial ledger & balances** (`transactions`, `accounts`): Paired `transfer_group_id` legs must be applied atomically as a pair; after any remote transaction pull, `accounts.current_balance_minor` is recomputed deterministically from `opening_balance_minor + SUM(completed_ledger_deltas)` inside one SQLite transaction so balances never drift across devices.
4. **Soft Deletes & Tombstones:**
   - User-triggered deletes set `deleted_at = utcNow()` and `sync_status = 'dirty'`.
   - Tombstones remain locally at least until `sync_status = 'synced'` + configurable retention window (e.g., 90 days) before optional vacuuming.

---

## 7. Typed DAL & Service Interface Contracts (for `Techknowlk_MobileDev`)

Recommended module layout in `MyBudget`:
- `src/types/domain.ts` — Branded/strict domain types & enums
- `src/types/analytics.ts` — Read-only AI & Reporting DTOs
- `src/db/client.ts` — `openDatabase`, `withWriteTransaction`, `withReadQuery`
- `src/db/migrations/index.ts` — Additive idempotent migration runner
- `src/db/repositories/*.ts` — Implementations of the interfaces below

### 7.1 Shared Core Types & Error Contract

```typescript
// src/types/domain.ts

export type CurrencyCode = 'LKR' | 'AUD' | 'USD' | 'EUR' | 'GBP' | 'JPY';

/** Integer minor currency unit (e.g., LKR cents/paisa). NEVER float. */
export type MinorAmount = number;

/** Integer basis points (10000 = 100.00%, 8000 = 80.00%). NEVER float. */
export type Bps = number;

/** Integer micros for FX rates (1_000_000 = 1.000000). NEVER float. */
export type Micros = number;

/** Civil calendar date 'YYYY-MM-DD' */
export type IsoDateString = string;

/** Month key 'YYYY-MM' */
export type MonthKey = string;

/** UTC ISO-8601 timestamp 'YYYY-MM-DDTHH:mm:ss.sssZ' */
export type IsoDateTimeString = string;

export type UUID = string;
export type SyncStatus = 'dirty' | 'synced' | 'conflict';

export interface SyncMetadata {
  createdAt: IsoDateTimeString;
  updatedAt: IsoDateTimeString;
  deletedAt: IsoDateTimeString | null;
  syncStatus: SyncStatus;
  syncVersion: number;
  lastSyncedAt: IsoDateTimeString | null;
  deviceId: string | null;
}

export type DbErrorCode =
  | 'DB_VALIDATION_ERROR'
  | 'DB_CONSTRAINT_VIOLATION'
  | 'DB_NOT_FOUND'
  | 'DB_DUPLICATE_OCCURRENCE'
  | 'DB_TRANSFER_SAME_ACCOUNT'
  | 'DB_CURRENCY_MISMATCH'
  | 'DB_CATEGORY_KIND_MISMATCH'
  | 'DB_INTEGRITY_MISMATCH'
  | 'DB_TRANSACTION_FAILED';

export class AppDatabaseError extends Error {
  public readonly code: DbErrorCode;
  public readonly causeDetail?: unknown;

  constructor(code: DbErrorCode, message: string, causeDetail?: unknown) {
    super(message);
    this.name = 'AppDatabaseError';
    this.code = code;
    this.causeDetail = causeDetail;
  }
}
```

### 7.2 Domain Entities & Repository Interfaces

```typescript
// src/types/repositories.ts

export type AccountType = 'bank' | 'cash' | 'savings' | 'digital_wallet';
export type CategoryKind = 'income' | 'expense';
export type TransactionType = 'income' | 'expense' | 'internal_transfer';
export type TransactionStatus = 'completed' | 'voided';
export type RecurrenceFrequency =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'semi_annual'
  | 'yearly'
  | 'custom';
export type RecurrenceCustomUnit = 'day' | 'week' | 'month' | 'year';
export type RecordingMode = 'manual_confirm' | 'auto_record';
export type OccurrenceStatus = 'projected' | 'due' | 'snoozed' | 'paid' | 'skipped' | 'cancelled';
export type SavingsGoalStatus = 'active' | 'completed' | 'paused' | 'archived';
export type LoanDirection = 'borrowed' | 'lent';
export type LoanStatus = 'active' | 'settled' | 'defaulted' | 'written_off';
export type LoanInstallmentStatus = 'pending' | 'partial' | 'paid' | 'overdue' | 'waived';
export type ThemePreference = 'light' | 'dark' | 'system';

export interface Account extends SyncMetadata {
  id: UUID;
  name: string;
  accountType: AccountType;
  institutionName: string | null;
  accountNumberLast4: string | null;
  currencyCode: CurrencyCode;
  openingBalanceMinor: MinorAmount;
  currentBalanceMinor: MinorAmount;
  includeInTotalBalance: boolean;
  includeInAvailableBalance: boolean;
  isArchived: boolean;
  colorToken: string | null;
  iconName: string | null;
  sortOrder: number;
}

export interface Category extends SyncMetadata {
  id: UUID;
  name: string;
  kind: CategoryKind;
  parentCategoryId: UUID | null;
  iconName: string;
  colorToken: string;
  isSystem: boolean;
  isArchived: boolean;
  sortOrder: number;
}

export interface Transaction extends SyncMetadata {
  id: UUID;
  accountId: UUID;
  counterpartyAccountId: UUID | null;
  categoryId: UUID | null;
  type: TransactionType;
  transferGroupId: UUID | null;
  transferLeg: 'debit' | 'credit' | null;
  amountMinor: MinorAmount;
  currencyCode: CurrencyCode;
  fxRateMicros: Micros | null;
  baseAmountMinor: MinorAmount | null;
  transactionDate: IsoDateString;
  transactionDatetime: IsoDateTimeString;
  title: string;
  notes: string | null;
  sourceName: string | null;
  status: TransactionStatus;
  recurringRuleId: UUID | null;
  recurringOccurrenceId: UUID | null;
  savingsGoalId: UUID | null;
  loanId: UUID | null;
  loanInstallmentId: UUID | null;
  receiptUri: string | null;
  receiptMimeType: string | null;
  isRecurringGenerated: boolean;
}

export interface IAccountRepository {
  list(options?: { includeArchived?: boolean; currencyCode?: CurrencyCode }): Promise<Account[]>;
  getById(id: UUID): Promise<Account | null>;
  create(input: {
    name: string;
    accountType: AccountType;
    institutionName?: string | null;
    accountNumberLast4?: string | null;
    currencyCode?: CurrencyCode;
    openingBalanceMinor: MinorAmount;
    includeInTotalBalance?: boolean;
    includeInAvailableBalance?: boolean;
    colorToken?: string | null;
    iconName?: string | null;
  }): Promise<Account>;
  update(
    id: UUID,
    patch: Partial<
      Pick<
        Account,
        | 'name'
        | 'accountType'
        | 'institutionName'
        | 'accountNumberLast4'
        | 'includeInTotalBalance'
        | 'includeInAvailableBalance'
        | 'isArchived'
        | 'colorToken'
        | 'iconName'
        | 'sortOrder'
      >
    >
  ): Promise<Account>;
  softDelete(id: UUID): Promise<void>;
  getBalanceTotals(currencyCode: CurrencyCode): Promise<{
    currencyCode: CurrencyCode;
    totalBalanceMinor: MinorAmount;
    availableBalanceMinor: MinorAmount;
    accountCount: number;
  }>;
  reconcileAccountBalance(accountId: UUID): Promise<{
    storedBalanceMinor: MinorAmount;
    ledgerComputedBalanceMinor: MinorAmount;
    isBalanced: boolean;
  }>;
}

export interface ICategoryRepository {
  list(options?: { kind?: CategoryKind; includeArchived?: boolean }): Promise<Category[]>;
  getById(id: UUID): Promise<Category | null>;
  create(input: {
    name: string;
    kind: CategoryKind;
    parentCategoryId?: UUID | null;
    iconName: string;
    colorToken: string;
  }): Promise<Category>;
  update(
    id: UUID,
    patch: Partial<Pick<Category, 'name' | 'iconName' | 'colorToken' | 'isArchived' | 'sortOrder'>>
  ): Promise<Category>;
  softDelete(id: UUID): Promise<void>;
}

export interface TransactionFilter {
  type?: TransactionType | 'income_or_expense';
  accountId?: UUID;
  categoryId?: UUID;
  currencyCode?: CurrencyCode;
  fromDate?: IsoDateString;
  toDate?: IsoDateString;
  searchQuery?: string;
  includeVoided?: boolean;
  limit?: number;
  offset?: number;
}

export interface ITransactionRepository {
  list(filter: TransactionFilter): Promise<Transaction[]>;
  getById(id: UUID): Promise<Transaction | null>;
  createIncomeOrExpense(input: {
    type: 'income' | 'expense';
    accountId: UUID;
    categoryId: UUID;
    amountMinor: MinorAmount; // MUST be > 0 integer
    transactionDate: IsoDateString;
    title: string;
    notes?: string | null;
    sourceName?: string | null;
    receiptUri?: string | null;
    receiptMimeType?: string | null;
  }): Promise<Transaction>;
  createInternalTransfer(input: {
    fromAccountId: UUID;
    toAccountId: UUID;
    amountMinor: MinorAmount; // MUST be > 0 integer
    destinationAmountMinor?: MinorAmount; // Required only if cross-currency
    fxRateMicros?: Micros;
    transactionDate: IsoDateString;
    title?: string;
    notes?: string | null;
  }): Promise<{
    transferGroupId: UUID;
    debitLeg: Transaction;
    creditLeg: Transaction;
  }>;
  updateIncomeOrExpense(
    id: UUID,
    patch: Partial<{
      accountId: UUID;
      categoryId: UUID;
      amountMinor: MinorAmount;
      transactionDate: IsoDateString;
      title: string;
      notes: string | null;
      sourceName: string | null;
      receiptUri: string | null;
      receiptMimeType: string | null;
    }>
  ): Promise<Transaction>;
  softDelete(id: UUID): Promise<void>; // If internal_transfer, soft-deletes BOTH legs atomically & reverts balances
  getPeriodTotals(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    currencyCode: CurrencyCode;
    accountId?: UUID;
  }): Promise<{
    totalIncomeMinor: MinorAmount;
    totalExpenseMinor: MinorAmount;
    netCashflowMinor: MinorAmount;
    /** Informational only; NEVER added to income or expense */
    internalTransferVolumeMinor: MinorAmount;
  }>;
}

export interface BudgetWithUtilization extends SyncMetadata {
  id: UUID;
  categoryId: UUID | null;
  categoryName: string | null;
  budgetMonth: MonthKey;
  limitMinor: MinorAmount;
  spentMinor: MinorAmount;
  remainingMinor: MinorAmount; // Can be negative when overspent
  utilizationBps: Bps; // Integer: Math.trunc((spentMinor * 10000) / limitMinor)
  warningThresholdBps: Bps;
  statusFlag: 'on_track' | 'warning' | 'exceeded';
  currencyCode: CurrencyCode;
  rolloverEnabled: boolean;
  notes: string | null;
}

export interface IBudgetRepository {
  upsertMonthlyBudget(input: {
    categoryId: UUID | null;
    budgetMonth: MonthKey;
    limitMinor: MinorAmount;
    currencyCode: CurrencyCode;
    warningThresholdBps?: Bps;
    rolloverEnabled?: boolean;
    notes?: string | null;
  }): Promise<BudgetWithUtilization>;
  listMonthBudgets(budgetMonth: MonthKey, currencyCode: CurrencyCode): Promise<BudgetWithUtilization[]>;
  getHistoricalComparison(params: {
    categoryId: UUID | null;
    months: MonthKey[];
    currencyCode: CurrencyCode;
  }): Promise<Array<{ budgetMonth: MonthKey; limitMinor: MinorAmount | null; spentMinor: MinorAmount }>>;
  softDelete(id: UUID): Promise<void>;
}

export interface RecurringRule extends SyncMetadata {
  id: UUID;
  title: string;
  type: 'income' | 'expense';
  accountId: UUID;
  categoryId: UUID;
  amountMinor: MinorAmount;
  currencyCode: CurrencyCode;
  frequency: RecurrenceFrequency;
  intervalCount: number;
  customUnit: RecurrenceCustomUnit | null;
  anchorDay: number;
  anchorMonth: number | null;
  startDate: IsoDateString;
  nextDueDate: IsoDateString;
  endDate: IsoDateString | null;
  recordingMode: RecordingMode;
  reminderEnabled: boolean;
  reminderDaysBefore: number;
  reminderTimeLocal: string;
  isActive: boolean;
  notes: string | null;
}

export interface RecurringOccurrence extends SyncMetadata {
  id: UUID;
  recurringRuleId: UUID;
  scheduledDate: IsoDateString;
  effectiveDueDate: IsoDateString;
  snoozedUntilDate: IsoDateString | null;
  expectedAmountMinor: MinorAmount;
  paidAmountMinor: MinorAmount | null;
  currencyCode: CurrencyCode;
  status: OccurrenceStatus;
  idempotencyKey: string;
  linkedTransactionId: UUID | null;
  notificationId: string | null;
  confirmedAt: IsoDateTimeString | null;
  skippedAt: IsoDateTimeString | null;
  notes: string | null;
}

export interface IRecurringRepository {
  listRules(options?: { activeOnly?: boolean }): Promise<RecurringRule[]>;
  createRule(input: {
    title: string;
    type: 'income' | 'expense';
    accountId: UUID;
    categoryId: UUID;
    amountMinor: MinorAmount;
    frequency: RecurrenceFrequency;
    intervalCount?: number;
    customUnit?: RecurrenceCustomUnit | null;
    startDate: IsoDateString;
    endDate?: IsoDateString | null;
    recordingMode?: RecordingMode;
    reminderEnabled?: boolean;
    reminderDaysBefore?: number;
    reminderTimeLocal?: string;
    notes?: string | null;
  }): Promise<RecurringRule>;
  updateRule(id: UUID, patch: Partial<RecurringRule>): Promise<RecurringRule>;
  materializeOccurrences(horizonEndDate: IsoDateString): Promise<RecurringOccurrence[]>;
  runAutoRecordSweep(todayLocalDate: IsoDateString): Promise<{
    postedOccurrences: RecurringOccurrence[];
    createdTransactions: Transaction[];
  }>;
  markOccurrencePaid(input: {
    occurrenceId: UUID;
    paidAmountMinor?: MinorAmount;
    paidDate?: IsoDateString;
    accountId?: UUID;
    notes?: string | null;
  }): Promise<{ occurrence: RecurringOccurrence; transaction: Transaction }>;
  skipOccurrence(occurrenceId: UUID, notes?: string | null): Promise<RecurringOccurrence>;
  snoozeOccurrence(occurrenceId: UUID, snoozeUntilDate: IsoDateString): Promise<RecurringOccurrence>;
  listUpcomingOccurrences(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    statuses?: OccurrenceStatus[];
  }): Promise<RecurringOccurrence[]>;
  listPaymentHistory(ruleId: UUID): Promise<RecurringOccurrence[]>;
}

export interface SavingsGoal extends SyncMetadata {
  id: UUID;
  name: string;
  linkedAccountId: UUID | null;
  targetAmountMinor: MinorAmount;
  currentSavedMinor: MinorAmount;
  currencyCode: CurrencyCode;
  targetDate: IsoDateString | null;
  monthlyContributionTargetMinor: MinorAmount | null;
  status: SavingsGoalStatus;
  iconName: string | null;
  colorToken: string | null;
  notes: string | null;
}

export interface SavingsContribution extends SyncMetadata {
  id: UUID;
  savingsGoalId: UUID;
  sourceAccountId: UUID | null;
  destinationAccountId: UUID | null;
  linkedTransactionId: UUID | null;
  contributionType: 'deposit' | 'withdrawal';
  amountMinor: MinorAmount;
  currencyCode: CurrencyCode;
  contributionDate: IsoDateString;
  notes: string | null;
}

export interface ISavingsGoalRepository {
  listGoals(status?: SavingsGoalStatus): Promise<SavingsGoal[]>;
  createGoal(input: {
    name: string;
    linkedAccountId?: UUID | null;
    targetAmountMinor: MinorAmount;
    currencyCode?: CurrencyCode;
    targetDate?: IsoDateString | null;
    monthlyContributionTargetMinor?: MinorAmount | null;
    iconName?: string | null;
    colorToken?: string | null;
    notes?: string | null;
  }): Promise<SavingsGoal>;
  recordContribution(input: {
    savingsGoalId: UUID;
    contributionType: 'deposit' | 'withdrawal';
    amountMinor: MinorAmount;
    contributionDate: IsoDateString;
    sourceAccountId?: UUID | null;
    destinationAccountId?: UUID | null;
    /** If true and source != destination, creates atomic internal_transfer pair */
    transferFundsBetweenAccounts?: boolean;
    notes?: string | null;
  }): Promise<{ goal: SavingsGoal; contribution: SavingsContribution }>;
  listContributions(goalId: UUID): Promise<SavingsContribution[]>;
}

export interface Loan extends SyncMetadata {
  id: UUID;
  direction: LoanDirection;
  counterpartyName: string;
  title: string;
  linkedAccountId: UUID | null;
  principalMinor: MinorAmount;
  outstandingPrincipalMinor: MinorAmount;
  interestRateBps: Bps;
  currencyCode: CurrencyCode;
  startDate: IsoDateString;
  endDate: IsoDateString | null;
  repaymentFrequency: 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom' | 'lump_sum';
  totalInstallments: number | null;
  status: LoanStatus;
  reminderEnabled: boolean;
  notes: string | null;
}

export interface LoanInstallment extends SyncMetadata {
  id: UUID;
  loanId: UUID;
  installmentNumber: number;
  dueDate: IsoDateString;
  scheduledPrincipalMinor: MinorAmount;
  scheduledInterestMinor: MinorAmount;
  scheduledTotalMinor: MinorAmount;
  paidAmountMinor: MinorAmount;
  status: LoanInstallmentStatus;
  linkedTransactionId: UUID | null;
  paidAt: IsoDateTimeString | null;
  notificationId: string | null;
  notes: string | null;
}

export interface ILoanRepository {
  listLoans(options?: { direction?: LoanDirection; status?: LoanStatus }): Promise<Loan[]>;
  createLoanWithSchedule(input: {
    loan: {
      direction: LoanDirection;
      counterpartyName: string;
      title: string;
      linkedAccountId?: UUID | null;
      principalMinor: MinorAmount;
      interestRateBps?: Bps;
      currencyCode?: CurrencyCode;
      startDate: IsoDateString;
      endDate?: IsoDateString | null;
      repaymentFrequency: Loan['repaymentFrequency'];
      reminderEnabled?: boolean;
      notes?: string | null;
    };
    installments: Array<{
      installmentNumber: number;
      dueDate: IsoDateString;
      scheduledPrincipalMinor: MinorAmount;
      scheduledInterestMinor: MinorAmount;
      scheduledTotalMinor: MinorAmount;
    }>;
  }): Promise<{ loan: Loan; installments: LoanInstallment[] }>;
  recordInstallmentPayment(input: {
    installmentId: UUID;
    accountId: UUID;
    categoryId: UUID;
    amountMinor: MinorAmount;
    principalPortionMinor: MinorAmount;
    paymentDate: IsoDateString;
    notes?: string | null;
  }): Promise<{ loan: Loan; installment: LoanInstallment; transaction: Transaction }>;
  listInstallments(loanId: UUID): Promise<LoanInstallment[]>;
}

export interface AppSettings extends SyncMetadata {
  id: UUID;
  primaryCurrency: CurrencyCode;
  themePreference: ThemePreference;
  monthStartDay: number;
  notificationsEnabled: boolean;
  defaultReminderHour: number;
  defaultReminderMinute: number;
  biometricLockEnabled: boolean;
  aiInsightsOptIn: boolean;
}

export interface ISettingsRepository {
  getSettings(): Promise<AppSettings>;
  updateSettings(
    patch: Partial<
      Pick<
        AppSettings,
        | 'primaryCurrency'
        | 'themePreference'
        | 'monthStartDay'
        | 'notificationsEnabled'
        | 'defaultReminderHour'
        | 'defaultReminderMinute'
        | 'biometricLockEnabled'
        | 'aiInsightsOptIn'
      >
    >
  ): Promise<AppSettings>;
}
```

---

## 8. Read-Only Analytics & Forecasting DTOs (for `TechknowLK_AI`)

All queries exposed through `IAnalyticsReadRepository` are **strictly read-only**, return **integer minor currency units**, and enforce:
1. Exclusion of `type = 'internal_transfer'`, `status != 'completed'`, and `deleted_at IS NOT NULL`.
2. Explicit isolation of variable baselines (`is_recurring_generated = 0 AND loan_id IS NULL`) from recurring-generated transactions (`is_recurring_generated = 1`) and loan-linked transactions (`loan_id IS NOT NULL`): `getMonthlyCashflowSeries` and `getCategorySpendHistory` strictly exclude `loan_id IS NOT NULL` alongside `is_recurring_generated = 1` when computing `variableIncomeMinor`, `variableExpenseMinor`, and `CategoryMonthlySpendDTO.variableAmountMinor`, so active loan installments are never double-counted with `getActiveLoanCommitments`.
3. Exclusion of unpaid recurring occurrences from completed history, exposing them strictly via `getScheduledRecurringCommitments`.

```typescript
// src/types/analytics.ts

export interface AccountBalanceSnapshotDTO {
  currencyCode: CurrencyCode;
  asOfDatetime: IsoDateTimeString;
  totalBalanceMinor: MinorAmount;
  availableBalanceMinor: MinorAmount;
  accounts: Array<{
    accountId: UUID;
    name: string;
    accountType: AccountType;
    currentBalanceMinor: MinorAmount;
    includeInTotalBalance: boolean;
    includeInAvailableBalance: boolean;
  }>;
}

export interface MonthlyCashflowBucketDTO {
  month: MonthKey; // 'YYYY-MM'
  currencyCode: CurrencyCode;
  /** Completed income = variableIncomeMinor + recurringIncomeMinor + loanReceiptIncomeMinor */
  totalIncomeMinor: MinorAmount;
  /** Strictly excludes is_recurring_generated = 1 AND loan_id IS NOT NULL */
  variableIncomeMinor: MinorAmount;
  /** is_recurring_generated = 1 AND loan_id IS NULL */
  recurringIncomeMinor: MinorAmount;
  /** Completed inflows where loan_id IS NOT NULL (isolated from variable averages) */
  loanReceiptIncomeMinor: MinorAmount;
  /** Completed expense = variableExpenseMinor + recurringExpenseMinor + loanRepaymentExpenseMinor */
  totalExpenseMinor: MinorAmount;
  /** Strictly excludes is_recurring_generated = 1 AND loan_id IS NOT NULL */
  variableExpenseMinor: MinorAmount;
  /** is_recurring_generated = 1 AND loan_id IS NULL */
  recurringExpenseMinor: MinorAmount;
  /** Completed outflows where loan_id IS NOT NULL (isolated from variable averages) */
  loanRepaymentExpenseMinor: MinorAmount;
  /** totalIncomeMinor - totalExpenseMinor */
  netCashflowMinor: MinorAmount;
  /** Informational only; NEVER included in income or expense */
  internalTransferVolumeMinor: MinorAmount;
  completedTransactionCount: number;
}

export interface CategoryMonthlySpendDTO {
  categoryId: UUID;
  categoryName: string;
  kind: CategoryKind;
  month: MonthKey;
  currencyCode: CurrencyCode;
  /** Strictly excludes is_recurring_generated = 1 AND loan_id IS NOT NULL */
  variableAmountMinor: MinorAmount;
  /** is_recurring_generated = 1 AND loan_id IS NULL */
  recurringAmountMinor: MinorAmount;
  /** Completed amounts where loan_id IS NOT NULL (isolated from variable averages) */
  loanAmountMinor: MinorAmount;
  totalAmountMinor: MinorAmount;
  transactionCount: number;
}

export interface ScheduledRecurringCommitmentDTO {
  ruleId: UUID;
  occurrenceId: UUID | null; // null if extrapolated beyond materialized rows
  title: string;
  type: 'income' | 'expense';
  accountId: UUID;
  categoryId: UUID;
  categoryName: string;
  scheduledDate: IsoDateString;
  effectiveDueDate: IsoDateString;
  expectedAmountMinor: MinorAmount;
  currencyCode: CurrencyCode;
  frequency: RecurrenceFrequency;
  recordingMode: RecordingMode;
  status: 'projected' | 'due' | 'snoozed'; // Strictly excludes paid/skipped/cancelled
}

export interface LoanCommitmentDTO {
  loanId: UUID;
  installmentId: UUID;
  direction: LoanDirection;
  title: string;
  dueDate: IsoDateString;
  remainingScheduledMinor: MinorAmount; // scheduledTotalMinor - paidAmountMinor
  currencyCode: CurrencyCode;
  status: 'pending' | 'partial' | 'overdue';
}

export interface SavingsCommitmentDTO {
  goalId: UUID;
  name: string;
  targetAmountMinor: MinorAmount;
  currentSavedMinor: MinorAmount;
  remainingToGoalMinor: MinorAmount;
  monthlyContributionTargetMinor: MinorAmount | null;
  targetDate: IsoDateString | null;
  currencyCode: CurrencyCode;
}

export interface ForecastSnapshotRecord extends SyncMetadata {
  id: UUID;
  generatedAt: IsoDateTimeString;
  horizonMonths: 1 | 3 | 6 | 12;
  baseMonth: MonthKey;
  currencyCode: CurrencyCode;
  startingBalanceMinor: MinorAmount;
  projectedIncomeMinor: MinorAmount;
  projectedExpenseMinor: MinorAmount;
  projectedNetMinor: MinorAmount;
  projectedEndingBalanceMinor: MinorAmount;
  projectedSavingsMinor: MinorAmount;
  confidenceLevel: 'high' | 'medium' | 'low';
  confidenceScoreBps: Bps;
  assumptionsJson: string;
  breakdownJson: string;
  sourceDataWatermark: string;
}

export interface IAnalyticsReadRepository {
  getAccountBalanceSnapshot(currencyCode: CurrencyCode): Promise<AccountBalanceSnapshotDTO>;
  getMonthlyCashflowSeries(params: {
    fromMonth: MonthKey;
    toMonth: MonthKey;
    currencyCode: CurrencyCode;
  }): Promise<MonthlyCashflowBucketDTO[]>;
  getCategorySpendHistory(params: {
    fromMonth: MonthKey;
    toMonth: MonthKey;
    currencyCode: CurrencyCode;
    kind?: CategoryKind;
  }): Promise<CategoryMonthlySpendDTO[]>;
  getScheduledRecurringCommitments(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    currencyCode: CurrencyCode;
  }): Promise<ScheduledRecurringCommitmentDTO[]>;
  getActiveLoanCommitments(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    currencyCode: CurrencyCode;
  }): Promise<LoanCommitmentDTO[]>;
  getActiveSavingsGoalTargets(currencyCode: CurrencyCode): Promise<SavingsCommitmentDTO[]>;
  getSourceDataWatermark(): Promise<string>;
}

export interface IForecastSnapshotRepository {
  getLatestValidSnapshot(params: {
    horizonMonths: 1 | 3 | 6 | 12;
    baseMonth: MonthKey;
    currencyCode: CurrencyCode;
    sourceDataWatermark: string;
  }): Promise<ForecastSnapshotRecord | null>;
  saveSnapshot(
    input: Omit<ForecastSnapshotRecord, keyof SyncMetadata | 'id'>
  ): Promise<ForecastSnapshotRecord>;
}
```

---

## 9. QA Integrity Assertions & Verification Hooks (for `Techknowlk_QA`)

The backend DAL exposes a read-only diagnostic check suite (`runIntegrityAudit()`) to verify non-negotiable invariants during automated tests and Phase `G2`–`G6` QA gates:

1. **Foreign Key & Schema Check:** `PRAGMA foreign_key_check;` MUST return `0` rows.
2. **Account Balance Reconciliation Invariant:** For every account `A`:
   ```sql
   A.opening_balance_minor + COALESCE(SUM(
     CASE
       WHEN t.type = 'income' THEN t.amount_minor
       WHEN t.type = 'expense' THEN -t.amount_minor
       WHEN t.type = 'internal_transfer' AND t.transfer_leg = 'credit' THEN t.amount_minor
       WHEN t.type = 'internal_transfer' AND t.transfer_leg = 'debit' THEN -t.amount_minor
       ELSE 0
     END
   ), 0) = A.current_balance_minor
   ```
   *(over `transactions t WHERE t.account_id = A.id AND t.status = 'completed' AND t.deleted_at IS NULL`)*.
3. **Internal Transfer Symmetry Invariant:** Every active `transfer_group_id` MUST have exactly `2` rows (`1` `'debit'` leg + `1` `'credit'` leg) and `0` impact on `SUM(income) - SUM(expense)`.
4. **Unpaid Occurrence Exclusion Invariant:** Zero rows in `recurring_occurrences` with `status != 'paid'` may appear in `transactions` (`linked_transaction_id IS NULL`).
5. **Idempotent Posting Invariant:** Zero duplicate `(recurring_rule_id, scheduled_date)` active rows in `recurring_occurrences`, and zero duplicate `recurring_occurrence_id` active rows in `transactions`.
6. **Zero Float Storage Check:** `typeof` / integer check across all `*_minor` fields confirms `Number.isSafeInteger(val)` and zero `REAL` column affinities on monetary columns in `sqlite_master`.
