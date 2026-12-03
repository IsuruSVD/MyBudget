import type { CategoryKind } from '@/types';
import { utcNowIso } from '../utils';
import type { MigrationDefinition } from './v000_bootstrap';

export const DEFAULT_APP_SETTINGS_ID = '00000000-0000-4000-8000-000000000001';

interface SeedCategory {
  id: string;
  name: string;
  kind: CategoryKind;
  iconName: string;
  colorToken: string;
  sortOrder: number;
}

export const DEFAULT_SYSTEM_CATEGORIES: readonly SeedCategory[] = [
  // Income (6)
  {
    id: '00000000-0000-4000-8000-000000000101',
    name: 'Salary',
    kind: 'income',
    iconName: 'cash-outline',
    colorToken: '#059669',
    sortOrder: 10,
  },
  {
    id: '00000000-0000-4000-8000-000000000102',
    name: 'Freelance & Side Income',
    kind: 'income',
    iconName: 'laptop-outline',
    colorToken: '#0F766E',
    sortOrder: 20,
  },
  {
    id: '00000000-0000-4000-8000-000000000103',
    name: 'Business Income',
    kind: 'income',
    iconName: 'briefcase-outline',
    colorToken: '#2563EB',
    sortOrder: 30,
  },
  {
    id: '00000000-0000-4000-8000-000000000104',
    name: 'Investments & Interest',
    kind: 'income',
    iconName: 'trending-up-outline',
    colorToken: '#0891B2',
    sortOrder: 40,
  },
  {
    id: '00000000-0000-4000-8000-000000000105',
    name: 'Gifts & Allowances',
    kind: 'income',
    iconName: 'gift-outline',
    colorToken: '#7C3AED',
    sortOrder: 50,
  },
  {
    id: '00000000-0000-4000-8000-000000000106',
    name: 'Other Income',
    kind: 'income',
    iconName: 'add-circle-outline',
    colorToken: '#64748B',
    sortOrder: 60,
  },

  // Expense (12)
  {
    id: '00000000-0000-4000-8000-000000000201',
    name: 'Food & Dining',
    kind: 'expense',
    iconName: 'restaurant-outline',
    colorToken: '#EA580C',
    sortOrder: 10,
  },
  {
    id: '00000000-0000-4000-8000-000000000202',
    name: 'Groceries',
    kind: 'expense',
    iconName: 'cart-outline',
    colorToken: '#65A30D',
    sortOrder: 20,
  },
  {
    id: '00000000-0000-4000-8000-000000000203',
    name: 'Transport & Fuel',
    kind: 'expense',
    iconName: 'car-outline',
    colorToken: '#2563EB',
    sortOrder: 30,
  },
  {
    id: '00000000-0000-4000-8000-000000000204',
    name: 'Utilities & Bills',
    kind: 'expense',
    iconName: 'flash-outline',
    colorToken: '#D97706',
    sortOrder: 40,
  },
  {
    id: '00000000-0000-4000-8000-000000000205',
    name: 'Housing & Rent',
    kind: 'expense',
    iconName: 'home-outline',
    colorToken: '#0F766E',
    sortOrder: 50,
  },
  {
    id: '00000000-0000-4000-8000-000000000206',
    name: 'Healthcare',
    kind: 'expense',
    iconName: 'medkit-outline',
    colorToken: '#DC2626',
    sortOrder: 60,
  },
  {
    id: '00000000-0000-4000-8000-000000000207',
    name: 'Education',
    kind: 'expense',
    iconName: 'school-outline',
    colorToken: '#4F46E5',
    sortOrder: 70,
  },
  {
    id: '00000000-0000-4000-8000-000000000208',
    name: 'Shopping',
    kind: 'expense',
    iconName: 'bag-handle-outline',
    colorToken: '#DB2777',
    sortOrder: 80,
  },
  {
    id: '00000000-0000-4000-8000-000000000209',
    name: 'Entertainment',
    kind: 'expense',
    iconName: 'film-outline',
    colorToken: '#7C3AED',
    sortOrder: 90,
  },
  {
    id: '00000000-0000-4000-8000-000000000210',
    name: 'Family & Dependents',
    kind: 'expense',
    iconName: 'people-outline',
    colorToken: '#0891B2',
    sortOrder: 100,
  },
  {
    id: '00000000-0000-4000-8000-000000000211',
    name: 'Loan Repayment',
    kind: 'expense',
    iconName: 'card-outline',
    colorToken: '#DC2626',
    sortOrder: 110,
  },
  {
    id: '00000000-0000-4000-8000-000000000212',
    name: 'Other Expense',
    kind: 'expense',
    iconName: 'ellipsis-horizontal-circle-outline',
    colorToken: '#64748B',
    sortOrder: 120,
  },
];

/**
 * Idempotent default seed migration: creates initial LKR app_settings row
 * and curated system categories for income & expense tracking.
 */
export const v002SeedDefaultsMigration: MigrationDefinition = {
  version: 2,
  name: 'v002_seed_defaults',
  checksum: 'mb-009-v002-seed-defaults-v1',
  up: async (txn) => {
    const now = utcNowIso();

    await txn.runAsync(
      `INSERT OR IGNORE INTO app_settings (
        id,
        primary_currency,
        theme_preference,
        month_start_day,
        notifications_enabled,
        default_reminder_hour,
        default_reminder_minute,
        biometric_lock_enabled,
        ai_insights_opt_in,
        created_at,
        updated_at,
        deleted_at,
        sync_status,
        sync_version,
        last_synced_at,
        device_id
      ) VALUES (?, 'LKR', 'system', 1, 1, 9, 0, 0, 0, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
      [DEFAULT_APP_SETTINGS_ID, now, now],
    );

    for (const cat of DEFAULT_SYSTEM_CATEGORIES) {
      await txn.runAsync(
        `INSERT OR IGNORE INTO categories (
          id,
          name,
          kind,
          parent_category_id,
          icon_name,
          color_token,
          is_system,
          is_archived,
          sort_order,
          created_at,
          updated_at,
          deleted_at,
          sync_status,
          sync_version,
          last_synced_at,
          device_id
        ) VALUES (?, ?, ?, NULL, ?, ?, 1, 0, ?, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
        [cat.id, cat.name, cat.kind, cat.iconName, cat.colorToken, cat.sortOrder, now, now],
      );
    }
  },
};