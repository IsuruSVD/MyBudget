import { formatMinorAmount } from '@/utils/currency';
import { divRoundHalfUp } from '@/services/forecasting/integerMath';
import type { ForecastResult } from '@/services/forecasting/types';
import type { FinancialInsightCard, IFinancialIntelligenceProvider } from './types';

/**
 * 100% offline deterministic narrator generating explainable insight cards
 * strictly from verified ForecastResult numbers.
 */
export function buildOfflineInsightCards(forecast: ForecastResult): FinancialInsightCard[] {
  const cards: FinancialInsightCard[] = [];
  const cc = forecast.currencyCode;

  if (forecast.isColdStart) {
    cards.push({
      id: 'offline-cold-start',
      title: 'Forecast Using Scheduled Items Only',
      summary: `No completed full-month history exists prior to ${forecast.baseMonth}. Add transactions and recurring schedules to unlock higher-confidence projections.`,
      category: 'risk',
      source: 'offline_rule_engine',
      generatedAt: forecast.generatedAt,
    });
  } else if (forecast.projectedNetMinor < 0) {
    cards.push({
      id: 'offline-cashflow-deficit',
      title: 'Projected Cashflow Deficit',
      summary: `Projected expenses exceed income by ${formatMinorAmount(Math.abs(forecast.projectedNetMinor), { currencyCode: cc })} over the ${forecast.horizonMonths}-month horizon. Test expense reductions in the Future Simulator.`,
      category: 'risk',
      source: 'offline_rule_engine',
      generatedAt: forecast.generatedAt,
    });
  } else {
    const savingsRateBps =
      forecast.projectedIncomeMinor > 0
        ? divRoundHalfUp(
            BigInt(forecast.projectedSavingsMinor) * 10_000n,
            BigInt(forecast.projectedIncomeMinor),
          )
        : 0;
    const ratePctWhole = Math.round(savingsRateBps / 100);
    cards.push({
      id: 'offline-cashflow-surplus',
      title: 'Positive Net Projection',
      summary: `Projected net surplus of ${formatMinorAmount(forecast.projectedNetMinor, { currencyCode: cc })} (~${ratePctWhole}% of projected income) across ${forecast.horizonMonths} month(s).`,
      category: 'cashflow',
      source: 'offline_rule_engine',
      generatedAt: forecast.generatedAt,
    });
  }

  const topExpense = forecast.categoryTotals.find((c) => c.kind === 'expense');
  if (topExpense && forecast.projectedExpenseMinor > 0) {
    const shareBps = divRoundHalfUp(
      BigInt(topExpense.projectedTotalMinor) * 10_000n,
      BigInt(forecast.projectedExpenseMinor),
    );
    const sharePct = Math.round(shareBps / 100);
    cards.push({
      id: 'offline-top-expense',
      title: `Top Expense: ${topExpense.categoryName}`,
      summary: `${topExpense.categoryName} accounts for ~${sharePct}% (${formatMinorAmount(topExpense.projectedTotalMinor, { currencyCode: cc })}) of projected expenses (${formatMinorAmount(topExpense.projectedRecurringMinor, { currencyCode: cc })} scheduled + ${formatMinorAmount(topExpense.projectedVariableMinor, { currencyCode: cc })} variable).`,
      category: 'spending',
      source: 'offline_rule_engine',
      generatedAt: forecast.generatedAt,
    });
  }

  if (forecast.upcomingRecurringExpenseMinor > 0) {
    cards.push({
      id: 'offline-commitments',
      title: 'Scheduled Commitments Isolated',
      summary: `${formatMinorAmount(forecast.futureCommitmentsMinor, { currencyCode: cc })} in upcoming recurring bills and loan installments is tracked separately from variable spending averages.`,
      category: 'savings',
      source: 'offline_rule_engine',
      generatedAt: forecast.generatedAt,
    });
  }

  return cards.slice(0, 4);
}

export function createLocalInsightProvider(): IFinancialIntelligenceProvider {
  return {
    providerId: 'local-rule-based-narrator',
    isNetworkDependent: false,
    async generateInsights({ forecast }) {
      return buildOfflineInsightCards(forecast);
    },
  };
}
