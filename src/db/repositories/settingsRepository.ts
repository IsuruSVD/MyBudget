import {
  AppDatabaseError,
  type AppSettings,
  type CurrencyCode,
  type ISettingsRepository,
  type ThemePreference,
} from '@/types';
import { appDbAdapter, type DbAdapter } from '../client';
import {
  assertCurrencyCode,
  mapSyncMetadata,
  utcNowIso,
  type SyncRowColumns,
} from '../utils';

interface AppSettingsRow extends SyncRowColumns {
  id: string;
  primary_currency: CurrencyCode;
  theme_preference: ThemePreference;
  month_start_day: number;
  notifications_enabled: number;
  default_reminder_hour: number;
  default_reminder_minute: number;
  biometric_lock_enabled: number;
  ai_insights_opt_in: number;
}

const VALID_THEME_PREFERENCES: ReadonlySet<ThemePreference> = new Set(['light', 'dark', 'system']);

function mapSettingsRow(row: AppSettingsRow): AppSettings {
  return {
    id: row.id,
    primaryCurrency: row.primary_currency,
    themePreference: row.theme_preference,
    monthStartDay: row.month_start_day,
    notificationsEnabled: row.notifications_enabled === 1,
    defaultReminderHour: row.default_reminder_hour,
    defaultReminderMinute: row.default_reminder_minute,
    biometricLockEnabled: row.biometric_lock_enabled === 1,
    aiInsightsOptIn: row.ai_insights_opt_in === 1,
    ...mapSyncMetadata(row),
  };
}

export function createSettingsRepository(adapter: DbAdapter = appDbAdapter): ISettingsRepository {
  return {
    async getSettings() {
      return adapter.read(async (db) => {
        const row = await db.getFirstAsync<AppSettingsRow>(
          'SELECT * FROM app_settings WHERE deleted_at IS NULL ORDER BY created_at ASC LIMIT 1;',
        );
        if (!row) {
          throw new AppDatabaseError(
            'DB_NOT_FOUND',
            'Application settings row not found. Ensure database migrations have run.',
          );
        }
        return mapSettingsRow(row);
      });
    },

    async updateSettings(patch) {
      return adapter.write(async (txn) => {
        const existing = await txn.getFirstAsync<AppSettingsRow>(
          'SELECT * FROM app_settings WHERE deleted_at IS NULL ORDER BY created_at ASC LIMIT 1;',
        );
        if (!existing) {
          throw new AppDatabaseError(
            'DB_NOT_FOUND',
            'Application settings row not found. Ensure database migrations have run.',
          );
        }

        const nextCurrency =
          patch.primaryCurrency !== undefined
            ? assertCurrencyCode(patch.primaryCurrency)
            : existing.primary_currency;

        const nextTheme = patch.themePreference ?? existing.theme_preference;
        if (!VALID_THEME_PREFERENCES.has(nextTheme)) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `Invalid themePreference: ${String(nextTheme)}.`,
          );
        }

        const nextMonthStartDay = patch.monthStartDay ?? existing.month_start_day;
        if (
          !Number.isInteger(nextMonthStartDay) ||
          nextMonthStartDay < 1 ||
          nextMonthStartDay > 28
        ) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            'monthStartDay must be an integer between 1 and 28.',
          );
        }

        const nextHour = patch.defaultReminderHour ?? existing.default_reminder_hour;
        if (!Number.isInteger(nextHour) || nextHour < 0 || nextHour > 23) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            'defaultReminderHour must be an integer between 0 and 23.',
          );
        }

        const nextMinute = patch.defaultReminderMinute ?? existing.default_reminder_minute;
        if (!Number.isInteger(nextMinute) || nextMinute < 0 || nextMinute > 59) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            'defaultReminderMinute must be an integer between 0 and 59.',
          );
        }

        const nextNotifications =
          patch.notificationsEnabled !== undefined
            ? patch.notificationsEnabled
              ? 1
              : 0
            : existing.notifications_enabled;
        const nextBiometric =
          patch.biometricLockEnabled !== undefined
            ? patch.biometricLockEnabled
              ? 1
              : 0
            : existing.biometric_lock_enabled;
        const nextAiOptIn =
          patch.aiInsightsOptIn !== undefined
            ? patch.aiInsightsOptIn
              ? 1
              : 0
            : existing.ai_insights_opt_in;

        const now = utcNowIso();

        await txn.runAsync(
          `UPDATE app_settings SET
            primary_currency = ?,
            theme_preference = ?,
            month_start_day = ?,
            notifications_enabled = ?,
            default_reminder_hour = ?,
            default_reminder_minute = ?,
            biometric_lock_enabled = ?,
            ai_insights_opt_in = ?,
            updated_at = ?,
            sync_status = 'dirty',
            sync_version = sync_version + 1
          WHERE id = ?;`,
          [
            nextCurrency,
            nextTheme,
            nextMonthStartDay,
            nextNotifications,
            nextHour,
            nextMinute,
            nextBiometric,
            nextAiOptIn,
            now,
            existing.id,
          ],
        );

        const updated = await txn.getFirstAsync<AppSettingsRow>(
          'SELECT * FROM app_settings WHERE id = ?;',
          [existing.id],
        );
        if (!updated) {
          throw new AppDatabaseError('DB_NOT_FOUND', 'Settings row missing after update.');
        }
        return mapSettingsRow(updated);
      });
    },
  };
}

export const settingsRepository: ISettingsRepository = createSettingsRepository();