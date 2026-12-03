import type { Bps, CurrencyCode, IsoDateTimeString, MonthKey } from '@/types/domain';
import type { ConfidenceLevel, ForecastHorizonMonths, ForecastResult } from '@/services/forecasting/types';

export interface SanitizedCategoryShareDTO {
  categoryLabel: string;
  shareBps: Bps;
  trendDirection: 'up' | 'down' | 'flat';
}

/** Strictly PII-free aggregate snapshot permitted for optional opt-in cloud LLM calls */
export interface SanitizedFinancialContextDTO {
  currencyCode: CurrencyCode;
  baseMonth: MonthKey;
  horizonMonths: ForecastHorizonMonths;
  confidenceLevel: ConfidenceLevel;
  savingsRateBps: Bps;
  recurringCoverageBps: Bps;
  projectedNetDirection: 'surplus' | 'balanced' | 'deficit';
  topExpenseCategoryShares: SanitizedCategoryShareDTO[];
  hasActiveDebtCommitments: boolean;
  hasActiveSavingsGoals: boolean;
}

export interface FinancialInsightCard {
  id: string;
  title: string;
  summary: string;
  category: 'cashflow' | 'spending' | 'savings' | 'risk';
  source: 'offline_rule_engine' | 'cloud_llm_opt_in';
  generatedAt: IsoDateTimeString;
}

export type CloudInsightTransport = (
  context: SanitizedFinancialContextDTO,
  signal: AbortSignal,
) => Promise<unknown>;

export interface IFinancialIntelligenceProvider {
  readonly providerId: string;
  readonly isNetworkDependent: boolean;
  generateInsights(params: {
    forecast: ForecastResult;
    cloudOptInEnabled: boolean;
  }): Promise<FinancialInsightCard[]>;
}
