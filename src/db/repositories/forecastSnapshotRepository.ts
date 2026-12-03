import {
  AppDatabaseError,
  type CurrencyCode,
  type ForecastSnapshotRecord,
  type IForecastSnapshotRepository,
  type SyncMetadata,
} from '@/types';
import { appDbAdapter, type DbAdapter } from '../client';
import {
  assertCurrencyCode,
  assertMonthKey,
  assertNonEmptyString,
  assertSafeMinorAmount,
  generateUuid,
  mapSyncMetadata,
  utcNowIso,
  type SyncRowColumns,
} from '../utils';

interface ForecastSnapshotRow extends SyncRowColumns {
  id: string;
  generated_at: string;
  horizon_months: 1 | 3 | 6 | 12;
  base_month: string;
  currency_code: CurrencyCode;
  starting_balance_minor: number;
  projected_income_minor: number;
  projected_expense_minor: number;
  projected_net_minor: number;
  projected_ending_balance_minor: number;
  projected_savings_minor: number;
  confidence_level: 'high' | 'medium' | 'low';
  confidence_score_bps: number;
  assumptions_json: string;
  breakdown_json: string;
  source_data_watermark: string;
}

const VALID_HORIZONS = new Set([1, 3, 6, 12]);
const VALID_CONFIDENCE = new Set(['high', 'medium', 'low']);

function mapSnapshotRow(row: ForecastSnapshotRow): ForecastSnapshotRecord {
  return {
    id: row.id,
    generatedAt: row.generated_at,
    horizonMonths: row.horizon_months,
    baseMonth: row.base_month,
    currencyCode: row.currency_code,
    startingBalanceMinor: assertSafeMinorAmount(row.starting_balance_minor, 'startingBalanceMinor'),
    projectedIncomeMinor: assertSafeMinorAmount(row.projected_income_minor, 'projectedIncomeMinor'),
    projectedExpenseMinor: assertSafeMinorAmount(
      row.projected_expense_minor,
      'projectedExpenseMinor',
    ),
    projectedNetMinor: assertSafeMinorAmount(row.projected_net_minor, 'projectedNetMinor'),
    projectedEndingBalanceMinor: assertSafeMinorAmount(
      row.projected_ending_balance_minor,
      'projectedEndingBalanceMinor',
    ),
    projectedSavingsMinor: assertSafeMinorAmount(
      row.projected_savings_minor,
      'projectedSavingsMinor',
    ),
    confidenceLevel: row.confidence_level,
    confidenceScoreBps: row.confidence_score_bps,
    assumptionsJson: row.assumptions_json,
    breakdownJson: row.breakdown_json,
    sourceDataWatermark: row.source_data_watermark,
    ...mapSyncMetadata(row),
  };
}

export function createForecastSnapshotRepository(
  adapter: DbAdapter = appDbAdapter,
): IForecastSnapshotRepository {
  return {
    async getLatestValidSnapshot({
      horizonMonths,
      baseMonth,
      currencyCode,
      sourceDataWatermark,
    }) {
      if (!VALID_HORIZONS.has(horizonMonths)) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Invalid horizonMonths: ${String(horizonMonths)}.`,
        );
      }
      const validBaseMonth = assertMonthKey(baseMonth, 'baseMonth');
      const validCurrency = assertCurrencyCode(currencyCode);
      const validWatermark = assertNonEmptyString(sourceDataWatermark, 'sourceDataWatermark');

      return adapter.read(async (db) => {
        const row = await db.getFirstAsync<ForecastSnapshotRow>(
          `SELECT * FROM forecast_snapshots
           WHERE deleted_at IS NULL
             AND horizon_months = ?
             AND base_month = ?
             AND currency_code = ?
             AND source_data_watermark = ?
           ORDER BY generated_at DESC, created_at DESC
           LIMIT 1;`,
          [horizonMonths, validBaseMonth, validCurrency, validWatermark],
        );
        return row ? mapSnapshotRow(row) : null;
      });
    },

    async saveSnapshot(
      input: Omit<ForecastSnapshotRecord, keyof SyncMetadata | 'id'>,
    ): Promise<ForecastSnapshotRecord> {
      if (!VALID_HORIZONS.has(input.horizonMonths)) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Invalid horizonMonths: ${String(input.horizonMonths)}.`,
        );
      }
      const baseMonth = assertMonthKey(input.baseMonth, 'baseMonth');
      const currencyCode = assertCurrencyCode(input.currencyCode);
      const startingBalanceMinor = assertSafeMinorAmount(
        input.startingBalanceMinor,
        'startingBalanceMinor',
      );
      const projectedIncomeMinor = assertSafeMinorAmount(
        input.projectedIncomeMinor,
        'projectedIncomeMinor',
      );
      const projectedExpenseMinor = assertSafeMinorAmount(
        input.projectedExpenseMinor,
        'projectedExpenseMinor',
      );
      const projectedNetMinor = assertSafeMinorAmount(
        input.projectedNetMinor,
        'projectedNetMinor',
      );
      const projectedEndingBalanceMinor = assertSafeMinorAmount(
        input.projectedEndingBalanceMinor,
        'projectedEndingBalanceMinor',
      );
      const projectedSavingsMinor = assertSafeMinorAmount(
        input.projectedSavingsMinor,
        'projectedSavingsMinor',
      );
      if (!VALID_CONFIDENCE.has(input.confidenceLevel)) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          `Invalid confidenceLevel: ${String(input.confidenceLevel)}.`,
        );
      }
      if (
        !Number.isInteger(input.confidenceScoreBps) ||
        input.confidenceScoreBps < 0 ||
        input.confidenceScoreBps > 10000
      ) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          'confidenceScoreBps must be an integer between 0 and 10000.',
        );
      }
      const watermark = assertNonEmptyString(input.sourceDataWatermark, 'sourceDataWatermark');
      const id = generateUuid();
      const now = utcNowIso();

      return adapter.write(async (txn) => {
        await txn.runAsync(
          `INSERT INTO forecast_snapshots (
            id, generated_at, horizon_months, base_month, currency_code,
            starting_balance_minor, projected_income_minor, projected_expense_minor,
            projected_net_minor, projected_ending_balance_minor, projected_savings_minor,
            confidence_level, confidence_score_bps, assumptions_json, breakdown_json, source_data_watermark,
            created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
          [
            id,
            input.generatedAt,
            input.horizonMonths,
            baseMonth,
            currencyCode,
            startingBalanceMinor,
            projectedIncomeMinor,
            projectedExpenseMinor,
            projectedNetMinor,
            projectedEndingBalanceMinor,
            projectedSavingsMinor,
            input.confidenceLevel,
            input.confidenceScoreBps,
            input.assumptionsJson,
            input.breakdownJson,
            watermark,
            now,
            now,
          ],
        );

        const created = await txn.getFirstAsync<ForecastSnapshotRow>(
          'SELECT * FROM forecast_snapshots WHERE id = ?;',
          [id],
        );
        if (!created) {
          throw new AppDatabaseError(
            'DB_TRANSACTION_FAILED',
            'Saved forecast snapshot could not be read back.',
          );
        }
        return mapSnapshotRow(created);
      });
    },

    async invalidateStaleSnapshots(currentWatermark?: string): Promise<number> {
      const now = utcNowIso();
      return adapter.write(async (txn) => {
        if (currentWatermark !== undefined) {
          const res = await txn.runAsync(
            `UPDATE forecast_snapshots
             SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
             WHERE deleted_at IS NULL AND source_data_watermark != ?;`,
            [now, now, currentWatermark],
          );
          return res.changes;
        }

        const res = await txn.runAsync(
          `UPDATE forecast_snapshots
           SET deleted_at = ?, updated_at = ?, sync_status = 'dirty', sync_version = sync_version + 1
           WHERE deleted_at IS NULL;`,
          [now, now],
        );
        return res.changes;
      });
    },
  };
}

export const forecastSnapshotRepository: IForecastSnapshotRepository =
  createForecastSnapshotRepository();
