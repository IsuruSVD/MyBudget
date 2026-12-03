import { divRoundHalfUp } from '@/services/forecasting/integerMath';
import type { ForecastResult } from '@/services/forecasting/types';
import { createLocalInsightProvider } from './localInsightProvider';
import type {
  CloudInsightTransport,
  FinancialInsightCard,
  IFinancialIntelligenceProvider,
  SanitizedCategoryShareDTO,
  SanitizedFinancialContextDTO,
} from './types';

const DEFAULT_TIMEOUT_MS = 4000;
const VALID_CATEGORIES = new Set(['cashflow', 'spending', 'savings', 'risk']);

/**
 * Strips all PII (account names, merchant titles, notes, raw balances)
 * and builds an anonymized aggregate context safe for opt-in cloud inference.
 */
export function buildSanitizedFinancialContext(
  forecast: ForecastResult,
): SanitizedFinancialContextDTO {
  const savingsRateBps =
    forecast.projectedIncomeMinor > 0
      ? divRoundHalfUp(
          BigInt(forecast.projectedSavingsMinor) * 10_000n,
          BigInt(forecast.projectedIncomeMinor),
        )
      : 0;

  const projectedNetDirection: SanitizedFinancialContextDTO['projectedNetDirection'] =
    forecast.projectedNetMinor > 0
      ? 'surplus'
      : forecast.projectedNetMinor < 0
        ? 'deficit'
        : 'balanced';

  const expenseCats = forecast.categoryTotals
    .filter((c) => c.kind === 'expense' && c.projectedTotalMinor > 0)
    .slice(0, 5);

  const topExpenseCategoryShares: SanitizedCategoryShareDTO[] = expenseCats.map((c) => ({
    categoryLabel: c.categoryName.slice(0, 32),
    shareBps:
      forecast.projectedExpenseMinor > 0
        ? divRoundHalfUp(
            BigInt(c.projectedTotalMinor) * 10_000n,
            BigInt(forecast.projectedExpenseMinor),
          )
        : 0,
    trendDirection: 'flat',
  }));

  const hasActiveDebtCommitments = forecast.monthlyForecasts.some(
    (m) => m.projectedLoanOutflowMinor > 0,
  );
  const hasActiveSavingsGoals = forecast.monthlyForecasts.some(
    (m) => m.plannedGoalAllocationMinor > 0,
  );

  return {
    currencyCode: forecast.currencyCode,
    baseMonth: forecast.baseMonth,
    horizonMonths: forecast.horizonMonths,
    confidenceLevel: forecast.confidence.level,
    savingsRateBps,
    recurringCoverageBps: forecast.confidence.recurringCoverageBps,
    projectedNetDirection,
    topExpenseCategoryShares,
    hasActiveDebtCommitments,
    hasActiveSavingsGoals,
  };
}

function validateCloudCards(
  raw: unknown,
  generatedAt: string,
): FinancialInsightCard[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const validated: FinancialInsightCard[] = [];

  for (let i = 0; i < Math.min(raw.length, 3); i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') return null;
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.title !== 'string' ||
      rec.title.trim().length === 0 ||
      rec.title.length > 80 ||
      typeof rec.summary !== 'string' ||
      rec.summary.trim().length === 0 ||
      rec.summary.length > 280 ||
      typeof rec.category !== 'string' ||
      !VALID_CATEGORIES.has(rec.category)
    ) {
      return null;
    }
    validated.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : `cloud-insight-${i + 1}`,
      title: rec.title.trim(),
      summary: rec.summary.trim(),
      category: rec.category as FinancialInsightCard['category'],
      source: 'cloud_llm_opt_in',
      generatedAt,
    });
  }

  return validated.length > 0 ? validated : null;
}

/**
 * Pluggable opt-in cloud AI insight adapter.
 * Automatically falls back to LocalRuleBasedInsightProvider when opted out,
 * offline, unconfigured, timed out (>4s), or receiving invalid schema output.
 */
export function createCloudLlmInsightProvider(options?: {
  transport?: CloudInsightTransport;
  timeoutMs?: number;
  fallbackProvider?: IFinancialIntelligenceProvider;
}): IFinancialIntelligenceProvider {
  const fallback = options?.fallbackProvider ?? createLocalInsightProvider();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const transport = options?.transport;

  return {
    providerId: 'opt-in-cloud-llm-adapter',
    isNetworkDependent: true,
    async generateInsights({ forecast, cloudOptInEnabled }) {
      if (!cloudOptInEnabled || !transport) {
        return fallback.generateInsights({ forecast, cloudOptInEnabled: false });
      }

      const sanitized = buildSanitizedFinancialContext(forecast);
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;

      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('Cloud insight request timed out.'));
          }, timeoutMs);
        });

        const rawResponse = await Promise.race([
          transport(sanitized, controller.signal),
          timeoutPromise,
        ]);

        const validated = validateCloudCards(rawResponse, forecast.generatedAt);
        if (!validated) {
          return fallback.generateInsights({ forecast, cloudOptInEnabled: false });
        }
        return validated;
      } catch {
        return fallback.generateInsights({ forecast, cloudOptInEnabled: false });
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    },
  };
}
