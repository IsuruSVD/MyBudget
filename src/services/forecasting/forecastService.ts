import type {
  CurrencyCode,
  IAnalyticsReadRepository,
  IForecastSnapshotRepository,
  IsoDateString,
  MonthKey,
  UUID,
} from '@/types';
import { getMonthBounds, parseCivilDate } from '@/utils/calendarMath';
import { todayIsoDate } from '@/utils/dates';
import {
  addMonthsToMonthKey,
  generateForecast,
  toDashboardForecastCardDTO,
} from './forecastingEngine';
import {
  DEFAULT_FORECAST_CONFIG,
  type DashboardForecastCardDTO,
  type ForecastEngineConfig,
  type ForecastHorizonMonths,
  type ForecastResult,
} from './types';

interface CachedBreakdownEnvelope {
  version: 1;
  configKey: string;
  forecast: ForecastResult;
}

export interface ForecastServiceDeps {
  analyticsRepo: IAnalyticsReadRepository;
  snapshotRepo?: IForecastSnapshotRepository;
  nowIsoFn?: () => string;
}

export interface GetForecastParams {
  asOfDate?: IsoDateString;
  currencyCode?: CurrencyCode;
  horizonMonths: ForecastHorizonMonths;
  forceRefresh?: boolean;
  config?: Partial<ForecastEngineConfig>;
}

export interface ForecastServiceResponse {
  forecast: ForecastResult;
  fromCache: boolean;
  snapshotId: UUID | null;
}

function buildConfigKey(config?: Partial<ForecastEngineConfig>): string {
  const merged: ForecastEngineConfig = { ...DEFAULT_FORECAST_CONFIG, ...(config ?? {}) };
  return JSON.stringify({
    lookbackMonths: merged.lookbackMonths,
    enableOutlierDampening: merged.enableOutlierDampening,
    enableSeasonality: merged.enableSeasonality,
    includeLentLoanInflows: merged.includeLentLoanInflows,
    deduplicateUnlinkedRecurringMatches: merged.deduplicateUnlinkedRecurringMatches,
  });
}

function tryParseCachedForecast(
  breakdownJson: string,
  expectedAsOfDate: IsoDateString,
  expectedConfigKey: string,
): ForecastResult | null {
  try {
    const parsed = JSON.parse(breakdownJson) as CachedBreakdownEnvelope | ForecastResult;
    if (
      parsed &&
      typeof parsed === 'object' &&
      'version' in parsed &&
      parsed.version === 1 &&
      'forecast' in parsed
    ) {
      if (
        parsed.configKey === expectedConfigKey &&
        parsed.forecast.asOfDate === expectedAsOfDate
      ) {
        return parsed.forecast;
      }
      return null;
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      'asOfDate' in parsed &&
      parsed.asOfDate === expectedAsOfDate &&
      expectedConfigKey === buildConfigKey(undefined)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export interface ForecastService {
  getOrGenerateForecast(params: GetForecastParams): Promise<ForecastServiceResponse>;
  getDashboardForecastCard(params?: {
    asOfDate?: IsoDateString;
    currencyCode?: CurrencyCode;
    forceRefresh?: boolean;
  }): Promise<{
    card: DashboardForecastCardDTO;
    forecast: ForecastResult;
    fromCache: boolean;
  }>;
}

export function createForecastService(deps: ForecastServiceDeps): ForecastService {
  const nowIso = deps.nowIsoFn ?? (() => new Date().toISOString());

  async function getOrGenerateForecast(
    params: GetForecastParams,
  ): Promise<ForecastServiceResponse> {
    const asOfDate = params.asOfDate ?? todayIsoDate();
    parseCivilDate(asOfDate);
    const currencyCode: CurrencyCode = params.currencyCode ?? 'LKR';
    const baseMonth: MonthKey = asOfDate.slice(0, 7);
    const configKey = buildConfigKey(params.config);

    const watermark = await deps.analyticsRepo.getSourceDataWatermark();

    if (!params.forceRefresh && deps.snapshotRepo) {
      const cached = await deps.snapshotRepo.getLatestValidSnapshot({
        horizonMonths: params.horizonMonths,
        baseMonth,
        currencyCode,
        sourceDataWatermark: watermark,
      });
      if (cached) {
        const cachedForecast = tryParseCachedForecast(cached.breakdownJson, asOfDate, configKey);
        if (cachedForecast) {
          return {
            forecast: cachedForecast,
            fromCache: true,
            snapshotId: cached.id,
          };
        }
      }
    }

    const fromHistoryMonth = addMonthsToMonthKey(baseMonth, -18);
    const commitmentFromDate = getMonthBounds(addMonthsToMonthKey(baseMonth, -12)).fromDate;
    const horizonEndDate = getMonthBounds(
      addMonthsToMonthKey(baseMonth, params.horizonMonths),
    ).toDate;

    const [
      accountSnapshot,
      monthlyCashflows,
      categoryHistory,
      scheduledRecurring,
      loanCommitments,
      savingsGoals,
    ] = await Promise.all([
      deps.analyticsRepo.getAccountBalanceSnapshot(currencyCode),
      deps.analyticsRepo.getMonthlyCashflowSeries({
        fromMonth: fromHistoryMonth,
        toMonth: baseMonth,
        currencyCode,
      }),
      deps.analyticsRepo.getCategorySpendHistory({
        fromMonth: fromHistoryMonth,
        toMonth: baseMonth,
        currencyCode,
      }),
      deps.analyticsRepo.getScheduledRecurringCommitments({
        fromDate: commitmentFromDate,
        toDate: horizonEndDate,
        currencyCode,
      }),
      deps.analyticsRepo.getActiveLoanCommitments({
        fromDate: commitmentFromDate,
        toDate: horizonEndDate,
        currencyCode,
      }),
      deps.analyticsRepo.getActiveSavingsGoalTargets(currencyCode),
    ]);

    const forecast = generateForecast({
      asOfDate,
      generatedAt: nowIso(),
      currencyCode,
      horizonMonths: params.horizonMonths,
      accountSnapshot,
      monthlyCashflows,
      categoryHistory,
      scheduledRecurring,
      loanCommitments,
      savingsGoals,
      sourceDataWatermark: watermark,
      config: params.config,
    });

    let snapshotId: UUID | null = null;
    if (deps.snapshotRepo) {
      const envelope: CachedBreakdownEnvelope = {
        version: 1,
        configKey,
        forecast,
      };
      const saved = await deps.snapshotRepo.saveSnapshot({
        generatedAt: forecast.generatedAt,
        horizonMonths: forecast.horizonMonths,
        baseMonth: forecast.baseMonth,
        currencyCode: forecast.currencyCode,
        startingBalanceMinor: forecast.startingTotalBalanceMinor,
        projectedIncomeMinor: forecast.projectedIncomeMinor,
        projectedExpenseMinor: forecast.projectedExpenseMinor,
        projectedNetMinor: forecast.projectedNetMinor,
        projectedEndingBalanceMinor: forecast.projectedEndingBalanceMinor,
        projectedSavingsMinor: forecast.projectedSavingsMinor,
        confidenceLevel: forecast.confidence.level,
        confidenceScoreBps: forecast.confidence.totalScoreBps,
        assumptionsJson: JSON.stringify({
          assumptions: forecast.assumptions,
          assumptionsSummary: forecast.assumptionsSummary,
          confidence: forecast.confidence,
        }),
        breakdownJson: JSON.stringify(envelope),
        sourceDataWatermark: watermark,
      });
      snapshotId = saved.id;
    }

    return {
      forecast,
      fromCache: false,
      snapshotId,
    };
  }

  async function getDashboardForecastCard(params?: {
    asOfDate?: IsoDateString;
    currencyCode?: CurrencyCode;
    forceRefresh?: boolean;
  }) {
    const res = await getOrGenerateForecast({
      asOfDate: params?.asOfDate,
      currencyCode: params?.currencyCode,
      horizonMonths: 1,
      forceRefresh: params?.forceRefresh,
    });
    return {
      card: toDashboardForecastCardDTO(res.forecast),
      forecast: res.forecast,
      fromCache: res.fromCache,
    };
  }

  return {
    getOrGenerateForecast,
    getDashboardForecastCard,
  };
}
