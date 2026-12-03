import type {
  Bps,
  CategoryKind,
  IsoDateString,
  MinorAmount,
  MonthKey,
  UUID,
} from '@/types';
import {
  addMonthsClamped,
  daysInMonth,
  getMonthBounds,
  parseCivilDate,
  parseMonthKey,
} from '@/utils/calendarMath';
import { formatMinorAmount } from '@/utils/currency';
import {
  applyBps,
  apportionLargestRemainder,
  assertNonNegativeMinor,
  assertSafeMinor,
  bigIntToSafeMinor,
  clampInt,
  computeIntegerQuartiles,
  computeMeanAndStdDev,
  divRoundHalfUp,
} from './integerMath';
import {
  DEFAULT_FORECAST_CONFIG,
  type CategoryForecastDTO,
  type ConfidenceBreakdownDTO,
  type ConfidenceLabel,
  type ConfidenceLevel,
  type CurrentMonthRemainderDTO,
  type DashboardForecastCardDTO,
  type ForecastAssumption,
  type ForecastEngineConfig,
  type ForecastEngineInput,
  type ForecastHorizonMonths,
  type ForecastMethodologyStep,
  type ForecastResult,
  type MonthlyForecastItemDTO,
  type ScheduledCommitmentSummaryItem,
} from './types';

const VALID_HORIZONS = new Set<ForecastHorizonMonths>([1, 3, 6, 12]);
const UNALLOCATED_VARIABLE_CATEGORY_ID = '__UNALLOCATED_VARIABLE__';
const UNALLOCATED_VARIABLE_INCOME_CATEGORY_ID = '__UNALLOCATED_VARIABLE_INCOME__';

export function addMonthsToMonthKey(monthKey: MonthKey, deltaMonths: number): MonthKey {
  const { year, month } = parseMonthKey(monthKey);
  const shifted = addMonthsClamped(year, month, 1, deltaMonths);
  return `${String(shifted.year).padStart(4, '0')}-${String(shifted.month).padStart(2, '0')}`;
}

function confidenceLabelFromLevel(level: ConfidenceLevel): ConfidenceLabel {
  if (level === 'high') return 'High';
  if (level === 'medium') return 'Medium';
  return 'Low';
}

function resolveHistoryDepthBps(k: number): Bps {
  if (k <= 0) return 0;
  if (k === 1) return 800;
  if (k === 2) return 1500;
  if (k === 3) return 2300;
  if (k <= 5) return 2900;
  return 3500;
}

function resolveStabilityBps(k: number, cvBps: Bps | null): Bps {
  if (k < 2 || cvBps === null) return 500;
  if (cvBps <= 1500) return 3000;
  if (cvBps <= 3000) return 2200;
  if (cvBps <= 5000) return 1200;
  return 400;
}

function resolveHorizonModifierBps(horizonMonths: ForecastHorizonMonths): Bps {
  switch (horizonMonths) {
    case 1:
      return 1500;
    case 3:
      return 1200;
    case 6:
      return 800;
    case 12:
      return 400;
  }
}

/**
 * Pure deterministic 1/3/6/12-month financial forecasting engine.
 * Consumes read-only IAnalyticsReadRepository DTOs and performs integer-only arithmetic.
 */
export function generateForecast(input: ForecastEngineInput): ForecastResult {
  if (!VALID_HORIZONS.has(input.horizonMonths)) {
    throw new RangeError(`Invalid horizonMonths: ${String(input.horizonMonths)}.`);
  }

  const asOfParts = parseCivilDate(input.asOfDate);
  const baseMonth: MonthKey = input.asOfDate.slice(0, 7);
  const endOfBaseMonth: IsoDateString = getMonthBounds(baseMonth).toDate;

  const config: ForecastEngineConfig = {
    ...DEFAULT_FORECAST_CONFIG,
    ...(input.config ?? {}),
  };

  const assumptions: ForecastAssumption[] = [];
  const methodologySteps: ForecastMethodologyStep[] = [];

  // 1. Validate balances from account snapshot
  const startingTotalBalanceMinor = assertSafeMinor(
    input.accountSnapshot.totalBalanceMinor,
    'startingTotalBalanceMinor',
  );
  const startingAvailableBalanceMinor = assertSafeMinor(
    input.accountSnapshot.availableBalanceMinor,
    'startingAvailableBalanceMinor',
  );
  const startingSavingsBalanceMinor = assertSafeMinor(
    input.accountSnapshot.savingsBalanceMinor,
    'startingSavingsBalanceMinor',
  );

  // 2. Deduplicate unlinked historical recurring hints if supplied
  const hintExpenseByMonth = new Map<MonthKey, bigint>();
  const hintIncomeByMonth = new Map<MonthKey, bigint>();
  const hintByMonthCat = new Map<string, bigint>();
  let totalDeduplicatedHintMinor = 0n;

  if (config.deduplicateUnlinkedRecurringMatches && input.unlinkedRecurringHints?.length) {
    for (const hint of input.unlinkedRecurringHints) {
      const amt = BigInt(assertNonNegativeMinor(hint.matchedAmountMinor, 'matchedAmountMinor'));
      if (amt === 0n) continue;
      totalDeduplicatedHintMinor += amt;
      if (hint.kind === 'income') {
        hintIncomeByMonth.set(hint.month, (hintIncomeByMonth.get(hint.month) ?? 0n) + amt);
      } else {
        hintExpenseByMonth.set(hint.month, (hintExpenseByMonth.get(hint.month) ?? 0n) + amt);
      }
      const key = `${hint.month}::${hint.categoryId}`;
      hintByMonthCat.set(key, (hintByMonthCat.get(key) ?? 0n) + amt);
    }
  }

  if (totalDeduplicatedHintMinor > 0n) {
    const impact = bigIntToSafeMinor(totalDeduplicatedHintMinor, 'unlinkedDeduplicatedMinor');
    assumptions.push({
      code: 'UNLINKED_HISTORICAL_RECURRING_DETECTED',
      severity: 'info',
      message: `Excluded ${formatMinorAmount(impact, { currencyCode: input.currencyCode })} of unlinked historical entries matching active recurring rules to prevent double-counting.`,
      impactMinor: impact,
    });
  }

  // 3. Partition historical cashflows: strictly exclude baseMonth (partial) from averages
  const sortedCashflows = [...input.monthlyCashflows].sort((a, b) => a.month.localeCompare(b.month));
  let excludedTransferBig = 0n;
  for (const bucket of sortedCashflows) {
    excludedTransferBig += BigInt(
      assertNonNegativeMinor(bucket.internalTransferVolumeMinor, 'internalTransferVolumeMinor'),
    );
  }
  const excludedInternalTransferVolumeMinor = bigIntToSafeMinor(
    excludedTransferBig,
    'excludedInternalTransferVolumeMinor',
  );

  const priorBuckets = sortedCashflows.filter((b) => b.month < baseMonth);
  const firstActiveIndex = priorBuckets.findIndex((b) => b.completedTransactionCount > 0);
  const activeHistory = firstActiveIndex >= 0 ? priorBuckets.slice(firstActiveIndex) : [];
  const fullCompletedMonthsCount = activeHistory.length;

  const lookbackStartMonth = addMonthsToMonthKey(baseMonth, -config.lookbackMonths);
  const lookbackBuckets = activeHistory.filter((b) => b.month >= lookbackStartMonth);
  const k = lookbackBuckets.length;
  const isColdStart = k === 0;

  const baseMonthBucket = sortedCashflows.find((b) => b.month === baseMonth);
  const mtdVariableExpenseMinor = baseMonthBucket
    ? assertNonNegativeMinor(baseMonthBucket.variableExpenseMinor, 'mtdVariableExpenseMinor')
    : 0;

  const rawVarExpenses = lookbackBuckets.map((b) => {
    const raw = BigInt(assertNonNegativeMinor(b.variableExpenseMinor, 'variableExpenseMinor'));
    const sub = hintExpenseByMonth.get(b.month) ?? 0n;
    return bigIntToSafeMinor(raw > sub ? raw - sub : 0n, 'adjustedVariableExpenseMinor');
  });
  const rawVarIncomes = lookbackBuckets.map((b) => {
    const raw = BigInt(assertNonNegativeMinor(b.variableIncomeMinor, 'variableIncomeMinor'));
    const sub = hintIncomeByMonth.get(b.month) ?? 0n;
    return bigIntToSafeMinor(raw > sub ? raw - sub : 0n, 'adjustedVariableIncomeMinor');
  });

  // 4. Outlier dampening (Winsorization) when K >= 4
  const dampenedVarExpenses = [...rawVarExpenses];
  const dampenedScaleBpsByMonth = new Map<MonthKey, Bps>();
  const dampenedMonths: MonthKey[] = [];

  if (config.enableOutlierDampening && k >= 4) {
    const { median, q3, iqr } = computeIntegerQuartiles(rawVarExpenses);
    if (median > 0) {
      const capMinor =
        k <= 5
          ? applyBps(median, 20_000)
          : Math.max(applyBps(median, 15_000), q3 + applyBps(iqr, 15_000));

      for (let i = 0; i < k; i += 1) {
        const val = rawVarExpenses[i] ?? 0;
        const bucket = lookbackBuckets[i];
        if (!bucket) continue;
        if (capMinor > 0 && val > capMinor) {
          dampenedVarExpenses[i] = capMinor;
          dampenedMonths.push(bucket.month);
          dampenedScaleBpsByMonth.set(
            bucket.month,
            divRoundHalfUp(BigInt(capMinor) * 10_000n, BigInt(val)),
          );
        } else {
          dampenedScaleBpsByMonth.set(bucket.month, 10_000);
        }
      }
    }
  }

  if (dampenedMonths.length > 0) {
    assumptions.push({
      code: 'OUTLIER_DAMPENED',
      severity: 'info',
      message: `Dampened one-off variable spending spike(s) in ${dampenedMonths.join(', ')} to protect multi-month averages.`,
    });
  }

  // 5. Recency-Weighted Moving Average (WMA) for variable expense & conservative variable income
  let baselineVariableExpenseMinor: MinorAmount = 0;
  let baselineVariableIncomeMinor: MinorAmount = 0;
  let totalWeight = 0n;

  if (k > 0) {
    let expWeightedSum = 0n;
    let incWeightedSum = 0n;
    let activeVarIncomeMonths = 0;

    for (let i = 0; i < k; i += 1) {
      const w = BigInt(i + 1);
      totalWeight += w;
      expWeightedSum += w * BigInt(dampenedVarExpenses[i] ?? 0);
      const incVal = rawVarIncomes[i] ?? 0;
      incWeightedSum += w * BigInt(incVal);
      if (incVal > 0) activeVarIncomeMonths += 1;
    }

    baselineVariableExpenseMinor = divRoundHalfUp(expWeightedSum, totalWeight);
    const rawVarIncomeWma = divRoundHalfUp(incWeightedSum, totalWeight);

    if (rawVarIncomeWma > 0 && activeVarIncomeMonths * 2 < k) {
      baselineVariableIncomeMinor = applyBps(rawVarIncomeWma, 5_000);
      assumptions.push({
        code: 'SPORADIC_VARIABLE_INCOME_HAIRCUT',
        severity: 'info',
        message: `Applied a conservative 50% factor to sporadic non-recurring income (observed in ${activeVarIncomeMonths} of ${k} months).`,
        impactMinor: rawVarIncomeWma - baselineVariableIncomeMinor,
      });
    } else {
      baselineVariableIncomeMinor = rawVarIncomeWma;
    }
  }

  if (isColdStart) {
    assumptions.push({
      code: 'COLD_START_NO_HISTORY',
      severity: 'warning',
      message: `Insufficient completed full-month history (0 months before ${baseMonth}); projections rely on scheduled recurring commitments and current balances.`,
    });
  } else {
    const firstWin = lookbackBuckets[0]?.month ?? baseMonth;
    const lastWin = lookbackBuckets[k - 1]?.month ?? baseMonth;
    assumptions.push({
      code: 'LOOKBACK_WINDOW',
      severity: 'info',
      message: `Variable baseline computed from ${k} completed month(s) (${firstWin} to ${lastWin}); current month ${baseMonth} excluded from full-month averages.`,
    });
  }

  methodologySteps.push({
    stepId: 'STEP_1_VARIABLE_BASELINE',
    title: 'Historical Variable Baseline (Double-Count Isolated)',
    formulaSummary:
      k > 0
        ? `Recency WMA over ${k} completed month(s) using strictly is_recurring_generated = 0 AND loan_id IS NULL transactions.`
        : 'Cold-start fallback: 0 completed months prior to base month; variable baseline set to 0.',
    inputsUsed: {
      lookbackMonthsUsed: k,
      baseMonthExcluded: baseMonth,
      dampenedMonthsCount: dampenedMonths.length,
    },
    outputMinor: baselineVariableExpenseMinor,
  });

  // 6. Optional Year-over-Year Seasonality (enabled only when >= 12 completed months exist)
  const trailing12 = activeHistory.slice(-12);
  let mean12 = 0;
  if (fullCompletedMonthsCount >= 12 && config.enableSeasonality) {
    let sum12 = 0n;
    for (const b of trailing12) {
      const raw = BigInt(assertNonNegativeMinor(b.variableExpenseMinor, 'variableExpenseMinor'));
      const sub = hintExpenseByMonth.get(b.month) ?? 0n;
      sum12 += raw > sub ? raw - sub : 0n;
    }
    mean12 = divRoundHalfUp(sum12, BigInt(trailing12.length));
  }

  const seasonalityFactorsByMonthNum = new Map<number, Bps>();
  let anySeasonalityApplied = false;

  for (let calMonth = 1; calMonth <= 12; calMonth += 1) {
    if (fullCompletedMonthsCount < 12 || !config.enableSeasonality || mean12 <= 0) {
      seasonalityFactorsByMonthNum.set(calMonth, 10_000);
      continue;
    }
    const sameMonthSamples: MinorAmount[] = [];
    for (const b of activeHistory) {
      const parsed = parseMonthKey(b.month);
      if (parsed.month === calMonth) {
        const raw = BigInt(assertNonNegativeMinor(b.variableExpenseMinor, 'variableExpenseMinor'));
        const sub = hintExpenseByMonth.get(b.month) ?? 0n;
        sameMonthSamples.push(bigIntToSafeMinor(raw > sub ? raw - sub : 0n, 'sameMonthVarExp'));
      }
    }
    if (sameMonthSamples.length === 0) {
      seasonalityFactorsByMonthNum.set(calMonth, 10_000);
      continue;
    }
    let sampleSum = 0n;
    for (const s of sameMonthSamples) sampleSum += BigInt(s);
    const sameMonthAvg = divRoundHalfUp(sampleSum, BigInt(sameMonthSamples.length));
    const rawIdxBps = clampInt(
      divRoundHalfUp(BigInt(sameMonthAvg) * 10_000n, BigInt(mean12)),
      7500,
      13500,
    );
    const blendedBps = 7000 + applyBps(rawIdxBps, 3000);
    if (blendedBps !== 10_000) anySeasonalityApplied = true;
    seasonalityFactorsByMonthNum.set(calMonth, blendedBps);
  }

  if (anySeasonalityApplied) {
    assumptions.push({
      code: 'SEASONALITY_APPLIED',
      severity: 'info',
      message: `Applied conservative 30/70 seasonal weighting derived from ${fullCompletedMonthsCount} months of history.`,
    });
  } else {
    assumptions.push({
      code: 'SEASONALITY_SKIPPED',
      severity: 'info',
      message:
        fullCompletedMonthsCount < 12
          ? `Seasonality disabled (${fullCompletedMonthsCount}/12 completed months available); using uniform seasonal factor 1.00x.`
          : 'Seasonality adjustment resulted in 1.00x neutral factors.',
    });
  }

  // 7. Category weights for variable expense apportionment
  const lookbackIndexByMonth = new Map<MonthKey, number>();
  lookbackBuckets.forEach((b, idx) => lookbackIndexByMonth.set(b.month, idx));

  const categoryMetaMap = new Map<UUID, { categoryId: UUID; categoryName: string; kind: CategoryKind }>();
  const expenseCatWeightMap = new Map<UUID, bigint>();

  for (const row of input.categoryHistory) {
    categoryMetaMap.set(row.categoryId, {
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      kind: row.kind,
    });
    if (row.kind !== 'expense') continue;
    const lbIdx = lookbackIndexByMonth.get(row.month);
    if (lbIdx === undefined) continue;

    const rawVar = BigInt(assertNonNegativeMinor(row.variableAmountMinor, 'variableAmountMinor'));
    const hintSub = hintByMonthCat.get(`${row.month}::${row.categoryId}`) ?? 0n;
    const adjVar = rawVar > hintSub ? bigIntToSafeMinor(rawVar - hintSub, 'adjCatVar') : 0;
    const scaleBps = dampenedScaleBpsByMonth.get(row.month) ?? 10_000;
    const scaledVar = scaleBps === 10_000 ? adjVar : applyBps(adjVar, scaleBps);
    const weight = BigInt(lbIdx + 1) * BigInt(scaledVar);
    expenseCatWeightMap.set(row.categoryId, (expenseCatWeightMap.get(row.categoryId) ?? 0n) + weight);
  }

  // Register categories appearing in scheduled commitments
  for (const item of input.scheduledRecurring) {
    if (!categoryMetaMap.has(item.categoryId)) {
      categoryMetaMap.set(item.categoryId, {
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        kind: item.type,
      });
    }
  }

  const expenseCategoriesWithWeights = Array.from(expenseCatWeightMap.entries())
    .filter(([, w]) => w > 0n)
    .sort((a, b) => a[0].localeCompare(b[0]));
  const totalCatWeightBig = expenseCategoriesWithWeights.reduce((sum, [, w]) => sum + w, 0n);

  // 8. Partition forward commitments into Current-Month Remainder vs M_1 .. M_H
  const horizonMonthsList: MonthKey[] = [];
  for (let i = 1; i <= input.horizonMonths; i += 1) {
    horizonMonthsList.push(addMonthsToMonthKey(baseMonth, i));
  }
  const horizonMonthSet = new Set(horizonMonthsList);
  const horizonEndDate = getMonthBounds(horizonMonthsList[horizonMonthsList.length - 1] ?? baseMonth).toDate;

  let remRecurringIncomeBig = 0n;
  let remRecurringExpenseBig = 0n;
  let overdueIncludedCount = 0;

  const recIncomeByMonth = new Map<MonthKey, bigint>();
  const recExpenseByMonth = new Map<MonthKey, bigint>();
  const recByMonthCategory = new Map<string, bigint>();
  const scheduledItemsByMonth = new Map<MonthKey, ScheduledCommitmentSummaryItem[]>();
  const activeRuleIds = new Set<UUID>();
  let hasActiveRecurringIncomeRule = false;

  for (const item of input.scheduledRecurring) {
    // Safety filter: only unpaid active statuses may enter forward projections
    if (item.status !== 'projected' && item.status !== 'due' && item.status !== 'snoozed') {
      continue;
    }
    const amt = BigInt(assertNonNegativeMinor(item.expectedAmountMinor, 'expectedAmountMinor'));
    if (amt === 0n) continue;
    activeRuleIds.add(item.ruleId);
    if (item.type === 'income') hasActiveRecurringIncomeRule = true;

    if (item.effectiveDueDate <= endOfBaseMonth) {
      if (item.effectiveDueDate < input.asOfDate) {
        overdueIncludedCount += 1;
      }
      if (item.type === 'income') remRecurringIncomeBig += amt;
      else remRecurringExpenseBig += amt;
      continue;
    }

    if (item.effectiveDueDate > horizonEndDate) continue;
    const mKey = item.effectiveDueDate.slice(0, 7);
    if (!horizonMonthSet.has(mKey)) continue;

    if (item.type === 'income') {
      recIncomeByMonth.set(mKey, (recIncomeByMonth.get(mKey) ?? 0n) + amt);
    } else {
      recExpenseByMonth.set(mKey, (recExpenseByMonth.get(mKey) ?? 0n) + amt);
    }

    const catKey = `${mKey}::${item.categoryId}::${item.type}`;
    recByMonthCategory.set(catKey, (recByMonthCategory.get(catKey) ?? 0n) + amt);

    const list = scheduledItemsByMonth.get(mKey) ?? [];
    list.push({
      source: 'recurring_rule',
      sourceId: item.ruleId,
      title: item.title,
      type: item.type,
      dueDate: item.effectiveDueDate,
      amountMinor: assertSafeMinor(item.expectedAmountMinor, 'expectedAmountMinor'),
      categoryId: item.categoryId,
      status: item.status,
    });
    scheduledItemsByMonth.set(mKey, list);
  }

  let remLoanOutflowBig = 0n;
  let remLoanInflowBig = 0n;
  const loanOutflowByMonth = new Map<MonthKey, bigint>();
  const loanInflowByMonth = new Map<MonthKey, bigint>();
  let excludedLentLoanCount = 0;
  let excludedLentLoanBig = 0n;

  for (const loan of input.loanCommitments) {
    const amt = BigInt(assertNonNegativeMinor(loan.remainingScheduledMinor, 'remainingScheduledMinor'));
    if (amt === 0n || loan.dueDate > horizonEndDate) continue;

    if (loan.direction === 'lent') {
      if (!config.includeLentLoanInflows) {
        excludedLentLoanCount += 1;
        excludedLentLoanBig += amt;
        continue;
      }
      if (loan.dueDate <= endOfBaseMonth) {
        remLoanInflowBig += amt;
      } else {
        const mKey = loan.dueDate.slice(0, 7);
        if (horizonMonthSet.has(mKey)) {
          loanInflowByMonth.set(mKey, (loanInflowByMonth.get(mKey) ?? 0n) + amt);
          const list = scheduledItemsByMonth.get(mKey) ?? [];
          list.push({
            source: 'loan_installment',
            sourceId: loan.loanId,
            title: loan.title,
            type: 'income',
            dueDate: loan.dueDate,
            amountMinor: loan.remainingScheduledMinor,
            categoryId: null,
            status: loan.status,
          });
          scheduledItemsByMonth.set(mKey, list);
        }
      }
      continue;
    }

    if (loan.dueDate <= endOfBaseMonth) {
      if (loan.dueDate < input.asOfDate) {
        overdueIncludedCount += 1;
      }
      remLoanOutflowBig += amt;
    } else {
      const mKey = loan.dueDate.slice(0, 7);
      if (horizonMonthSet.has(mKey)) {
        loanOutflowByMonth.set(mKey, (loanOutflowByMonth.get(mKey) ?? 0n) + amt);
        const list = scheduledItemsByMonth.get(mKey) ?? [];
        list.push({
          source: 'loan_installment',
          sourceId: loan.loanId,
          title: loan.title,
          type: 'expense',
          dueDate: loan.dueDate,
          amountMinor: loan.remainingScheduledMinor,
          categoryId: null,
          status: loan.status,
        });
        scheduledItemsByMonth.set(mKey, list);
      }
    }
  }

  assumptions.push({
    code: 'DOUBLE_COUNT_GUARD_ACTIVE',
    severity: 'info',
    message: `Separated ${activeRuleIds.size} active recurring rule(s) from variable historical averages so scheduled bills are never counted twice.`,
  });

  if (excludedInternalTransferVolumeMinor > 0) {
    assumptions.push({
      code: 'INTERNAL_TRANSFERS_EXCLUDED',
      severity: 'info',
      message: `Excluded ${formatMinorAmount(excludedInternalTransferVolumeMinor, { currencyCode: input.currencyCode })} in internal account transfers from income and expense baselines.`,
      impactMinor: excludedInternalTransferVolumeMinor,
    });
  }

  if (overdueIncludedCount > 0) {
    assumptions.push({
      code: 'OVERDUE_COMMITMENTS_INCLUDED',
      severity: 'warning',
      message: `Included ${overdueIncludedCount} overdue unpaid commitment(s) prior to ${input.asOfDate} in current-month remainder obligations.`,
    });
  }

  if (excludedLentLoanCount > 0) {
    const excludedLentMinor = bigIntToSafeMinor(excludedLentLoanBig, 'excludedLentLoanMinor');
    assumptions.push({
      code: 'LENT_LOANS_EXCLUDED',
      severity: 'info',
      message: `Excluded ${excludedLentLoanCount} active lent-loan receivable(s) (${formatMinorAmount(excludedLentMinor, { currencyCode: input.currencyCode })}) from guaranteed income for conservatism.`,
      impactMinor: excludedLentMinor,
    });
  }

  // 9. Current-Month Remainder Stub
  const daysInBase = daysInMonth(asOfParts.year, asOfParts.month);
  const remainingDaysInMonth = Math.max(0, daysInBase - asOfParts.day);
  const remainingRatioBps = divRoundHalfUp(
    BigInt(remainingDaysInMonth) * 10_000n,
    BigInt(daysInBase),
  );

  const remRecurringIncomeMinor = bigIntToSafeMinor(
    remRecurringIncomeBig + remLoanInflowBig,
    'remRecurringIncomeMinor',
  );
  const remRecurringExpenseMinor = bigIntToSafeMinor(
    remRecurringExpenseBig,
    'remRecurringExpenseMinor',
  );
  const remLoanOutflowMinor = bigIntToSafeMinor(remLoanOutflowBig, 'remLoanOutflowMinor');
  const unspentBaseline = Math.max(0, baselineVariableExpenseMinor - mtdVariableExpenseMinor);
  const proRataBaseline = applyBps(baselineVariableExpenseMinor, remainingRatioBps);
  const estimatedVariableExpenseMinor = Math.min(unspentBaseline, proRataBaseline);

  const remainderNetMinor = assertSafeMinor(
    remRecurringIncomeMinor -
      (remRecurringExpenseMinor + remLoanOutflowMinor + estimatedVariableExpenseMinor),
    'remainderNetMinor',
  );
  const estimatedEndOfBaseMonthBalanceMinor = assertSafeMinor(
    startingTotalBalanceMinor + remainderNetMinor,
    'estimatedEndOfBaseMonthBalanceMinor',
  );

  const currentMonthRemainder: CurrentMonthRemainderDTO = {
    baseMonth,
    asOfDate: input.asOfDate,
    remainingDaysInMonth,
    remainingRatioBps,
    recurringIncomeMinor: remRecurringIncomeMinor,
    recurringExpenseMinor: remRecurringExpenseMinor,
    loanOutflowMinor: remLoanOutflowMinor,
    estimatedVariableExpenseMinor,
    remainderNetMinor,
    estimatedEndOfBaseMonthBalanceMinor,
    overdueIncludedCount,
  };

  methodologySteps.push({
    stepId: 'STEP_2_CURRENT_REMAINDER',
    title: 'Current-Month Remainder Stub',
    formulaSummary: `Bridges live balance (${input.asOfDate}) to end of ${baseMonth} using remaining recurring items, overdue bills, and min(unspent baseline, ${remainingDaysInMonth}/${daysInBase} pro-rata variable spend).`,
    inputsUsed: {
      remainingDaysInMonth,
      daysInBaseMonth: daysInBase,
      remainingRatioBps,
      mtdVariableExpenseMinor,
    },
    outputMinor: estimatedEndOfBaseMonthBalanceMinor,
  });

  // 10. Multi-Month Accumulation M_1 .. M_H
  const goalRemainingMap = new Map<UUID, MinorAmount>();
  for (const g of input.savingsGoals) {
    goalRemainingMap.set(
      g.goalId,
      assertNonNegativeMinor(g.remainingToGoalMinor, 'remainingToGoalMinor'),
    );
  }

  const monthlyForecasts: MonthlyForecastItemDTO[] = [];
  const categoryTotalsAccumulator = new Map<string, CategoryForecastDTO>();

  let runningBalanceBig = BigInt(estimatedEndOfBaseMonthBalanceMinor);
  let totalProjIncomeBig = 0n;
  let totalProjExpenseBig = 0n;
  let totalProjSavingsBig = 0n;
  let totalHorizonRecurringExpenseBig = 0n;
  let totalHorizonLoanOutflowBig = 0n;
  let totalDeterministicFlowBig = 0n;

  for (let idx = 0; idx < horizonMonthsList.length; idx += 1) {
    const mKey = horizonMonthsList[idx]!;
    const { month: calMonthNum } = parseMonthKey(mKey);
    const seasonalFactorBps = seasonalityFactorsByMonthNum.get(calMonthNum) ?? 10_000;

    const projRecInc = bigIntToSafeMinor(
      (recIncomeByMonth.get(mKey) ?? 0n) + (loanInflowByMonth.get(mKey) ?? 0n),
      'projectedRecurringIncomeMinor',
    );
    const projVarInc = baselineVariableIncomeMinor;
    const projInc = assertSafeMinor(projRecInc + projVarInc, 'projectedIncomeMinor');

    const projRecExp = bigIntToSafeMinor(
      recExpenseByMonth.get(mKey) ?? 0n,
      'projectedRecurringExpenseMinor',
    );
    const projLoanOut = bigIntToSafeMinor(
      loanOutflowByMonth.get(mKey) ?? 0n,
      'projectedLoanOutflowMinor',
    );
    const projVarExp =
      seasonalFactorBps === 10_000
        ? baselineVariableExpenseMinor
        : applyBps(baselineVariableExpenseMinor, seasonalFactorBps);
    const projExp = assertSafeMinor(projRecExp + projLoanOut + projVarExp, 'projectedExpenseMinor');

    const projNet = assertSafeMinor(projInc - projExp, 'projectedNetMinor');
    runningBalanceBig += BigInt(projNet);
    const endingBalanceMinor = bigIntToSafeMinor(runningBalanceBig, 'endingBalanceMinor');

    // Planned savings goal allocation
    let plannedGoalBig = 0n;
    for (const goal of input.savingsGoals) {
      if (!goal.monthlyContributionTargetMinor || goal.monthlyContributionTargetMinor <= 0) continue;
      const rem = goalRemainingMap.get(goal.goalId) ?? 0;
      if (rem <= 0) continue;
      const alloc = Math.min(rem, goal.monthlyContributionTargetMinor);
      goalRemainingMap.set(goal.goalId, rem - alloc);
      plannedGoalBig += BigInt(alloc);
    }
    const plannedGoalAllocationMinor = bigIntToSafeMinor(plannedGoalBig, 'plannedGoalAllocationMinor');
    const projectedSavingsMinor = projNet > 0 ? projNet : 0;
    const goalAllocatedSavingsMinor = Math.min(projectedSavingsMinor, plannedGoalAllocationMinor);
    const unallocatedSurplusMinor = projectedSavingsMinor - goalAllocatedSavingsMinor;

    // Apportion variable expense across categories via Largest Remainder (exact sum parity)
    const monthCategoryMap = new Map<string, CategoryForecastDTO>();
    if (projVarExp > 0) {
      if (totalCatWeightBig > 0n && expenseCategoriesWithWeights.length > 0) {
        const shares = apportionLargestRemainder(
          projVarExp,
          expenseCategoriesWithWeights.map(([, w]) => w),
        );
        expenseCategoriesWithWeights.forEach(([catId], sIdx) => {
          const varAmt = shares[sIdx] ?? 0;
          if (varAmt === 0) return;
          const meta = categoryMetaMap.get(catId);
          monthCategoryMap.set(`${catId}::expense`, {
            categoryId: catId,
            categoryName: meta?.categoryName ?? 'Expense',
            kind: 'expense',
            projectedRecurringMinor: 0,
            projectedVariableMinor: varAmt,
            projectedTotalMinor: varAmt,
          });
        });
      } else {
        monthCategoryMap.set(`${UNALLOCATED_VARIABLE_CATEGORY_ID}::expense`, {
          categoryId: UNALLOCATED_VARIABLE_CATEGORY_ID,
          categoryName: 'Variable Spending',
          kind: 'expense',
          projectedRecurringMinor: 0,
          projectedVariableMinor: projVarExp,
          projectedTotalMinor: projVarExp,
        });
      }
    }

    if (projVarInc > 0) {
      monthCategoryMap.set(`${UNALLOCATED_VARIABLE_INCOME_CATEGORY_ID}::income`, {
        categoryId: UNALLOCATED_VARIABLE_INCOME_CATEGORY_ID,
        categoryName: 'Variable Income',
        kind: 'income',
        projectedRecurringMinor: 0,
        projectedVariableMinor: projVarInc,
        projectedTotalMinor: projVarInc,
      });
    }

    // Add recurring category entries for month mKey
    for (const [catKey, amtBig] of recByMonthCategory.entries()) {
      const prefix = `${mKey}::`;
      if (!catKey.startsWith(prefix)) continue;
      const rest = catKey.slice(prefix.length);
      const sepIdx = rest.lastIndexOf('::');
      const catId = rest.slice(0, sepIdx);
      const kind = rest.slice(sepIdx + 2) as CategoryKind;
      const recAmt = bigIntToSafeMinor(amtBig, 'projectedRecurringMinor');
      const mapKey = `${catId}::${kind}`;
      const existing = monthCategoryMap.get(mapKey);
      if (existing) {
        existing.projectedRecurringMinor = assertSafeMinor(
          existing.projectedRecurringMinor + recAmt,
          'projectedRecurringMinor',
        );
        existing.projectedTotalMinor = assertSafeMinor(
          existing.projectedRecurringMinor + existing.projectedVariableMinor,
          'projectedTotalMinor',
        );
      } else {
        const meta = categoryMetaMap.get(catId);
        monthCategoryMap.set(mapKey, {
          categoryId: catId,
          categoryName: meta?.categoryName ?? (kind === 'income' ? 'Recurring Income' : 'Recurring Expense'),
          kind,
          projectedRecurringMinor: recAmt,
          projectedVariableMinor: 0,
          projectedTotalMinor: recAmt,
        });
      }
    }

    const categoryBreakdown = Array.from(monthCategoryMap.values()).sort((a, b) =>
      b.projectedTotalMinor !== a.projectedTotalMinor
        ? b.projectedTotalMinor - a.projectedTotalMinor
        : a.categoryName.localeCompare(b.categoryName),
    );

    for (const c of categoryBreakdown) {
      const aggKey = `${c.categoryId}::${c.kind}`;
      const agg = categoryTotalsAccumulator.get(aggKey);
      if (agg) {
        agg.projectedRecurringMinor = assertSafeMinor(
          agg.projectedRecurringMinor + c.projectedRecurringMinor,
          'aggRec',
        );
        agg.projectedVariableMinor = assertSafeMinor(
          agg.projectedVariableMinor + c.projectedVariableMinor,
          'aggVar',
        );
        agg.projectedTotalMinor = assertSafeMinor(
          agg.projectedTotalMinor + c.projectedTotalMinor,
          'aggTot',
        );
      } else {
        categoryTotalsAccumulator.set(aggKey, { ...c });
      }
    }

    const scheduledItems = [...(scheduledItemsByMonth.get(mKey) ?? [])].sort((a, b) =>
      a.dueDate !== b.dueDate ? a.dueDate.localeCompare(b.dueDate) : a.title.localeCompare(b.title),
    );

    monthlyForecasts.push({
      month: mKey,
      monthIndex: idx,
      projectedRecurringIncomeMinor: projRecInc,
      projectedVariableIncomeMinor: projVarInc,
      projectedIncomeMinor: projInc,
      projectedRecurringExpenseMinor: projRecExp,
      projectedLoanOutflowMinor: projLoanOut,
      projectedVariableExpenseMinor: projVarExp,
      projectedExpenseMinor: projExp,
      projectedNetMinor: projNet,
      endingBalanceMinor,
      plannedGoalAllocationMinor,
      goalAllocatedSavingsMinor,
      unallocatedSurplusMinor,
      projectedSavingsMinor,
      seasonalFactorBps,
      categoryBreakdown,
      scheduledItems,
    });

    totalProjIncomeBig += BigInt(projInc);
    totalProjExpenseBig += BigInt(projExp);
    totalProjSavingsBig += BigInt(projectedSavingsMinor);
    totalHorizonRecurringExpenseBig += BigInt(projRecExp);
    totalHorizonLoanOutflowBig += BigInt(projLoanOut);
    totalDeterministicFlowBig += BigInt(projRecInc) + BigInt(projRecExp) + BigInt(projLoanOut);
  }

  const projectedIncomeMinor = bigIntToSafeMinor(totalProjIncomeBig, 'projectedIncomeMinor');
  const projectedExpenseMinor = bigIntToSafeMinor(totalProjExpenseBig, 'projectedExpenseMinor');
  const projectedNetMinor = assertSafeMinor(projectedIncomeMinor - projectedExpenseMinor, 'projectedNetMinor');
  const projectedEndingBalanceMinor = bigIntToSafeMinor(runningBalanceBig, 'projectedEndingBalanceMinor');
  const projectedSavingsMinor = bigIntToSafeMinor(totalProjSavingsBig, 'projectedSavingsMinor');
  const upcomingRecurringExpenseMinor = bigIntToSafeMinor(
    totalHorizonRecurringExpenseBig + remRecurringExpenseBig,
    'upcomingRecurringExpenseMinor',
  );
  const futureCommitmentsMinor = bigIntToSafeMinor(
    BigInt(upcomingRecurringExpenseMinor) + totalHorizonLoanOutflowBig + remLoanOutflowBig,
    'futureCommitmentsMinor',
  );

  // 11. Confidence Scoring
  const historyDepthBps = resolveHistoryDepthBps(k);
  const { cvBps } = k >= 2 ? computeMeanAndStdDev(dampenedVarExpenses) : { cvBps: null };
  const stabilityBps = resolveStabilityBps(k, cvBps);

  const totalFlowBig = totalProjIncomeBig + totalProjExpenseBig;
  const coverageRatioBps =
    totalFlowBig > 0n ? divRoundHalfUp(totalDeterministicFlowBig * 10_000n, totalFlowBig) : 0;
  const flowCoverageScore = Math.min(1500, applyBps(coverageRatioBps, 2000));
  const recurringCoverageBps = flowCoverageScore + (hasActiveRecurringIncomeRule ? 500 : 0);
  const horizonModifierBps = resolveHorizonModifierBps(input.horizonMonths);
  const totalScoreBps = clampInt(
    historyDepthBps + stabilityBps + recurringCoverageBps + horizonModifierBps,
    0,
    10_000,
  );

  let level: ConfidenceLevel;
  let guardApplied: string | null = null;
  if (k === 0 || totalScoreBps < 4500) {
    level = 'low';
    if (k === 0 && totalScoreBps >= 4500) {
      guardApplied = 'Forced Low confidence because 0 completed full months exist.';
    }
  } else if (totalScoreBps >= 7500 && k >= 3) {
    level = 'high';
  } else {
    level = 'medium';
    if (totalScoreBps >= 7500 && k < 3) {
      guardApplied = `Capped at Medium confidence because only ${k} completed month(s) exist (< 3 required for High).`;
      assumptions.push({
        code: 'CONFIDENCE_GUARD_APPLIED',
        severity: 'info',
        message: guardApplied,
      });
    }
  }

  const confidence: ConfidenceBreakdownDTO = {
    historyDepthBps,
    stabilityBps,
    recurringCoverageBps,
    horizonModifierBps,
    totalScoreBps,
    fullHistoryMonthsUsed: k,
    variableSpendCvBps: cvBps,
    level,
    label: confidenceLabelFromLevel(level),
    guardApplied,
  };

  methodologySteps.push({
    stepId: 'STEP_3_MULTI_MONTH_PROJECTION',
    title: `${input.horizonMonths}-Month Recurring + Variable Accumulation`,
    formulaSummary:
      'For each future month: Income = Scheduled Recurring Income + Conservative Variable Income; Expense = Scheduled Recurring Bills + Loan Installments + Seasonally Adjusted Variable Spend.',
    inputsUsed: {
      horizonMonths: input.horizonMonths,
      activeRecurringRulesCount: activeRuleIds.size,
      activeSavingsGoalsCount: input.savingsGoals.length,
    },
    outputMinor: projectedNetMinor,
  });

  methodologySteps.push({
    stepId: 'STEP_4_CONFIDENCE_SCORE',
    title: 'Deterministic Confidence Scoring',
    formulaSummary:
      'Sum of History Depth (0–3500 bps) + Spend Stability via integer CV (0–3000 bps) + Recurring Coverage (0–2000 bps) + Horizon Decay (400–1500 bps), subject to >=3-month High guard.',
    inputsUsed: {
      historyDepthBps,
      stabilityBps,
      recurringCoverageBps,
      horizonModifierBps,
      variableSpendCvBps: cvBps ?? -1,
    },
    outputBps: totalScoreBps,
  });

  const categoryTotals = Array.from(categoryTotalsAccumulator.values()).sort((a, b) =>
    b.projectedTotalMinor !== a.projectedTotalMinor
      ? b.projectedTotalMinor - a.projectedTotalMinor
      : a.categoryName.localeCompare(b.categoryName),
  );

  // Prioritize warnings first, then core summary info for concise card modal display
  const orderedForSummary = [
    ...assumptions.filter((a) => a.severity === 'warning'),
    ...assumptions.filter((a) => a.severity === 'info'),
  ];
  const assumptionsSummary = orderedForSummary.slice(0, 5).map((a) => a.message);

  return {
    generatedAt: input.generatedAt,
    asOfDate: input.asOfDate,
    baseMonth,
    horizonMonths: input.horizonMonths,
    currencyCode: input.currencyCode,
    isColdStart,
    startingTotalBalanceMinor,
    startingAvailableBalanceMinor,
    startingSavingsBalanceMinor,
    currentMonthRemainder,
    projectedIncomeMinor,
    projectedExpenseMinor,
    projectedNetMinor,
    projectedEndingBalanceMinor,
    projectedSavingsMinor,
    upcomingRecurringExpenseMinor,
    futureCommitmentsMinor,
    excludedInternalTransferVolumeMinor,
    confidence,
    monthlyForecasts,
    categoryTotals,
    methodologySteps,
    assumptions,
    assumptionsSummary,
    sourceDataWatermark: input.sourceDataWatermark,
  };
}

/**
 * Maps a ForecastResult (typically horizonMonths = 1, or any horizon) 1:1
 * onto the Dashboard Forecast Card contract in docs/UIUX_DESIGN_SPEC.md Section 11.1.
 */
export function toDashboardForecastCardDTO(forecast: ForecastResult): DashboardForecastCardDTO {
  const m1 = forecast.monthlyForecasts[0];
  return {
    targetMonth: m1?.month ?? addMonthsToMonthKey(forecast.baseMonth, 1),
    currencyCode: forecast.currencyCode,
    isColdStart: forecast.isColdStart,
    projected_income_minor: m1?.projectedIncomeMinor ?? forecast.projectedIncomeMinor,
    projected_expense_minor: m1?.projectedExpenseMinor ?? forecast.projectedExpenseMinor,
    projected_remaining_minor: m1?.projectedNetMinor ?? forecast.projectedNetMinor,
    projected_ending_balance_minor:
      m1?.endingBalanceMinor ?? forecast.projectedEndingBalanceMinor,
    confidence_level: forecast.confidence.label,
    confidence_score_bps: forecast.confidence.totalScoreBps,
    assumptions: forecast.assumptionsSummary,
  };
}
