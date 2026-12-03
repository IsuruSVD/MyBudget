import { AppDatabaseError, type Bps, type Loan, type MinorAmount, type MonthKey, type UUID } from '@/types';
import {
  generateScheduledSequence,
  getMonthBounds,
  parseCivilDate,
  type RecurrenceStepRule,
} from '@/utils/calendarMath';
import { formatMinorAmount } from '@/utils/currency';
import {
  applyBps,
  apportionLargestRemainder,
  assertBps,
  assertNonNegativeMinor,
  assertSafeMinor,
  bigIntToSafeMinor,
  divRoundHalfUp,
  powFixedBigInt,
} from '@/services/forecasting/integerMath';
import type {
  LoanScheduleInstallment,
  LoanSchedulePreview,
  SimulatedGoalImpactDTO,
  SimulatedMonthComparisonDTO,
  SimulationRequest,
  SimulationResult,
  SimulationRiskFlag,
} from './types';

const EMI_FIXED_SCALE = 10n ** 12n;

function ceilDivMonths(remainingMinor: MinorAmount, monthlyRateMinor: MinorAmount): number | null {
  if (remainingMinor <= 0) return 0;
  if (monthlyRateMinor <= 0) return null;
  const rem = BigInt(remainingMinor);
  const rate = BigInt(monthlyRateMinor);
  return Number((rem + rate - 1n) / rate);
}

/**
 * Pure deterministic integer loan schedule calculator.
 * Guarantees SUM(installment.principalMinor) === principalMinor to the exact minor unit.
 */
/**
 * Number of scheduled repayment periods per year for a loan repayment frequency.
 */
export function getPeriodsPerYear(frequency: Loan['repaymentFrequency']): number {
  switch (frequency) {
    case 'weekly':
      return 52;
    case 'monthly':
      return 12;
    case 'quarterly':
      return 4;
    case 'yearly':
    case 'lump_sum':
      return 1;
    case 'custom':
      return 12;
  }
}

export function computeLoanSchedulePreview(params: {
  principalMinor: MinorAmount;
  annualInterestRateBps: Bps;
  termMonths: number;
  repaymentMethod: 'amortized_emi' | 'flat_interest' | 'zero_interest';
  periodsPerYear?: number;
}): LoanSchedulePreview {
  const periodsPerYear = params.periodsPerYear ?? 12;
  if (!Number.isInteger(periodsPerYear) || periodsPerYear < 1 || periodsPerYear > 366) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `periodsPerYear must be an integer between 1 and 366, received: ${periodsPerYear}.`,
    );
  }
  const principalMinor = assertNonNegativeMinor(params.principalMinor, 'principalMinor');
  if (principalMinor <= 0) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'Loan principalMinor must be > 0.');
  }
  const annualRateBps = assertBps(params.annualInterestRateBps, 'annualInterestRateBps');
  if (annualRateBps < 0) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'annualInterestRateBps must be >= 0.');
  }
  if (!Number.isInteger(params.termMonths) || params.termMonths < 1 || params.termMonths > 600) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `termMonths must be an integer between 1 and 600, received: ${params.termMonths}.`,
    );
  }

  const installments: LoanScheduleInstallment[] = [];

  if (params.repaymentMethod === 'zero_interest' || annualRateBps === 0) {
    const weights = Array.from({ length: params.termMonths }, () => 1n);
    const principalShares = apportionLargestRemainder(principalMinor, weights);
    let remaining = principalMinor;
    for (let i = 0; i < params.termMonths; i += 1) {
      const p = principalShares[i] ?? 0;
      remaining -= p;
      installments.push({
        installmentNumber: i + 1,
        principalMinor: p,
        interestMinor: 0,
        totalMinor: p,
        remainingPrincipalMinor: remaining,
      });
    }
    return {
      monthlyEmiMinor: installments[0]?.totalMinor ?? 0,
      totalPrincipalMinor: principalMinor,
      totalInterestMinor: 0,
      totalRepaymentMinor: principalMinor,
      installments,
    };
  }

  const annualDivisor = 10_000n * BigInt(periodsPerYear);

  if (params.repaymentMethod === 'flat_interest') {
    const totalInterest = divRoundHalfUp(
      BigInt(principalMinor) * BigInt(annualRateBps) * BigInt(params.termMonths),
      annualDivisor,
    );
    const weights = Array.from({ length: params.termMonths }, () => 1n);
    const principalShares = apportionLargestRemainder(principalMinor, weights);
    const interestShares = apportionLargestRemainder(totalInterest, weights);
    let remaining = principalMinor;
    for (let i = 0; i < params.termMonths; i += 1) {
      const p = principalShares[i] ?? 0;
      const intr = interestShares[i] ?? 0;
      remaining -= p;
      installments.push({
        installmentNumber: i + 1,
        principalMinor: p,
        interestMinor: intr,
        totalMinor: assertSafeMinor(p + intr, 'installmentTotalMinor'),
        remainingPrincipalMinor: remaining,
      });
    }
    return {
      monthlyEmiMinor: installments[0]?.totalMinor ?? 0,
      totalPrincipalMinor: principalMinor,
      totalInterestMinor: totalInterest,
      totalRepaymentMinor: assertSafeMinor(principalMinor + totalInterest, 'totalRepaymentMinor'),
      installments,
    };
  }

  // Amortized EMI using 10^12 bigint fixed-point precision
  const r = (BigInt(annualRateBps) * EMI_FIXED_SCALE + annualDivisor / 2n) / annualDivisor;
  const factor = powFixedBigInt(EMI_FIXED_SCALE + r, params.termMonths, EMI_FIXED_SCALE);
  const emi = divRoundHalfUp(
    BigInt(principalMinor) * r * factor,
    EMI_FIXED_SCALE * (factor - EMI_FIXED_SCALE),
  );

  let remaining = principalMinor;
  let totalInterestBig = 0n;

  for (let m = 1; m <= params.termMonths; m += 1) {
    const interest = divRoundHalfUp(BigInt(remaining) * r, EMI_FIXED_SCALE);
    let principal = m === params.termMonths ? remaining : emi - interest;
    if (principal > remaining) principal = remaining;
    if (principal < 0) principal = 0;
    const total = assertSafeMinor(principal + interest, 'installmentTotalMinor');
    remaining -= principal;
    totalInterestBig += BigInt(interest);

    installments.push({
      installmentNumber: m,
      principalMinor: principal,
      interestMinor: interest,
      totalMinor: total,
      remainingPrincipalMinor: remaining,
    });
  }

  const totalInterestMinor = bigIntToSafeMinor(totalInterestBig, 'totalInterestMinor');
  return {
    monthlyEmiMinor: emi,
    totalPrincipalMinor: principalMinor,
    totalInterestMinor,
    totalRepaymentMinor: assertSafeMinor(principalMinor + totalInterestMinor, 'totalRepaymentMinor'),
    installments,
  };
}

/**
 * Pure ephemeral what-if scenario simulator over a baseline ForecastResult.
 * Never mutates SQLite tables or ledger balances.
 */
export function runFutureSimulation(request: SimulationRequest): SimulationResult {
  const { baselineForecast, savingsGoals, adjustments } = request;
  const months = baselineForecast.monthlyForecasts;
  const horizonCount = months.length;

  if (horizonCount === 0) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      'baselineForecast.monthlyForecasts must contain at least 1 month.',
    );
  }

  const monthKeys = months.map((m) => m.month);
  const monthIndexMap = new Map<MonthKey, number>();
  monthKeys.forEach((mk, idx) => monthIndexMap.set(mk, idx));
  const horizonEndDate = getMonthBounds(monthKeys[horizonCount - 1]!).toDate;

  // Per-month mutable simulation accumulators (bigint for zero overflow)
  const simRecInc = months.map((m) => BigInt(m.projectedRecurringIncomeMinor));
  const simVarInc = months.map((m) => BigInt(m.projectedVariableIncomeMinor));
  const simRecExp = months.map((m) => BigInt(m.projectedRecurringExpenseMinor));
  const simLoanOut = months.map((m) => BigInt(m.projectedLoanOutflowMinor));
  const simVarExp = months.map((m) => BigInt(m.projectedVariableExpenseMinor));

  // Track per-category variable expenses for targeted category expense_delta adjustments
  const simCatVarByMonth = months.map((m) => {
    const map = new Map<UUID, bigint>();
    for (const c of m.categoryBreakdown) {
      if (c.kind === 'expense' && c.projectedVariableMinor > 0) {
        map.set(c.categoryId, BigInt(c.projectedVariableMinor));
      }
    }
    return map;
  });

  // Track extra monthly allocations (savings contributions) & savings-drawdown purchases
  const monthlySavingsContrib = months.map(() => 0n);
  const savingsDrawdownPurchase = months.map(() => 0n);
  const extraMonthlyGoalContrib = new Map<UUID, bigint>();
  const goalActiveMonthsCount = new Map<UUID, number>();
  const riskFlags: SimulationRiskFlag[] = [];

  for (const adj of adjustments) {
    switch (adj.kind) {
      case 'salary_change': {
        const start = Math.max(0, adj.startMonthIndex);
        const end = Math.min(horizonCount - 1, adj.endMonthIndex ?? horizonCount - 1);
        for (let t = start; t <= end; t += 1) {
          const baseM = months[t]!;
          const targetBase =
            adj.target === 'recurring_income'
              ? baseM.projectedRecurringIncomeMinor
              : baseM.projectedIncomeMinor;
          const delta =
            adj.mode === 'fixed_minor'
              ? BigInt(assertSafeMinor(adj.deltaMinor ?? 0, 'deltaMinor'))
              : BigInt(applyBps(targetBase, assertBps(adj.deltaBps ?? 0, 'deltaBps')));

          if (adj.target === 'recurring_income') {
            const nextVal = (simRecInc[t] ?? 0n) + delta;
            simRecInc[t] = nextVal > 0n ? nextVal : 0n;
          } else {
            // Apply to recurring first if positive, or split down to floor 0
            const totalBefore = (simRecInc[t] ?? 0n) + (simVarInc[t] ?? 0n);
            const totalAfter = totalBefore + delta > 0n ? totalBefore + delta : 0n;
            const netDelta = totalAfter - totalBefore;
            const nextRec = (simRecInc[t] ?? 0n) + netDelta;
            if (nextRec >= 0n) {
              simRecInc[t] = nextRec;
            } else {
              simRecInc[t] = 0n;
              const rem = (simVarInc[t] ?? 0n) + nextRec;
              simVarInc[t] = rem > 0n ? rem : 0n;
            }
          }
        }
        break;
      }

      case 'expense_delta': {
        const start = Math.max(0, adj.startMonthIndex);
        const end = Math.min(horizonCount - 1, adj.endMonthIndex ?? horizonCount - 1);
        for (let t = start; t <= end; t += 1) {
          if (adj.categoryId) {
            const catMap = simCatVarByMonth[t]!;
            const currentCat = catMap.get(adj.categoryId) ?? 0n;
            const delta =
              adj.mode === 'fixed_minor'
                ? BigInt(assertSafeMinor(adj.deltaMinor ?? 0, 'deltaMinor'))
                : BigInt(
                    applyBps(
                      bigIntToSafeMinor(currentCat, 'catVar'),
                      assertBps(adj.deltaBps ?? 0, 'deltaBps'),
                    ),
                  );
            const nextCat = currentCat + delta > 0n ? currentCat + delta : 0n;
            const actualDiff = nextCat - currentCat;
            catMap.set(adj.categoryId, nextCat);
            const nextVar = (simVarExp[t] ?? 0n) + actualDiff;
            simVarExp[t] = nextVar > 0n ? nextVar : 0n;
          } else {
            const curVar = simVarExp[t] ?? 0n;
            const delta =
              adj.mode === 'fixed_minor'
                ? BigInt(assertSafeMinor(adj.deltaMinor ?? 0, 'deltaMinor'))
                : BigInt(
                    applyBps(
                      bigIntToSafeMinor(curVar, 'curVar'),
                      assertBps(adj.deltaBps ?? 0, 'deltaBps'),
                    ),
                  );
            const nextVar = curVar + delta > 0n ? curVar + delta : 0n;
            simVarExp[t] = nextVar;
          }
        }
        break;
      }

      case 'savings_contribution': {
        const amt = BigInt(assertNonNegativeMinor(adj.monthlyAmountMinor, 'monthlyAmountMinor'));
        const start = Math.max(0, adj.startMonthIndex);
        const end = Math.min(horizonCount - 1, adj.endMonthIndex ?? horizonCount - 1);
        for (let t = start; t <= end; t += 1) {
          monthlySavingsContrib[t] = (monthlySavingsContrib[t] ?? 0n) + amt;
        }
        if (adj.targetGoalId && end >= start) {
          const span = end - start + 1;
          extraMonthlyGoalContrib.set(
            adj.targetGoalId,
            (extraMonthlyGoalContrib.get(adj.targetGoalId) ?? 0n) + amt * BigInt(span),
          );
          goalActiveMonthsCount.set(
            adj.targetGoalId,
            Math.max(goalActiveMonthsCount.get(adj.targetGoalId) ?? 0, span),
          );
        }
        break;
      }

      case 'new_loan': {
        const schedule = computeLoanSchedulePreview({
          principalMinor: adj.principalMinor,
          annualInterestRateBps: adj.annualInterestRateBps,
          termMonths: adj.termMonths,
          repaymentMethod: adj.repaymentMethod,
        });
        const start = Math.max(0, adj.startMonthIndex);
        if (adj.includeDisbursementInStartingMonth && start < horizonCount) {
          const p = BigInt(schedule.totalPrincipalMinor);
          if (adj.direction === 'borrowed') {
            simVarInc[start] = (simVarInc[start] ?? 0n) + p;
          } else {
            simLoanOut[start] = (simLoanOut[start] ?? 0n) + p;
          }
        }
        for (let i = 0; i < schedule.installments.length; i += 1) {
          const t = start + i;
          if (t >= horizonCount) break;
          const inst = schedule.installments[i]!;
          const total = BigInt(inst.totalMinor);
          if (adj.direction === 'borrowed') {
            simLoanOut[t] = (simLoanOut[t] ?? 0n) + total;
          } else {
            simRecInc[t] = (simRecInc[t] ?? 0n) + total;
          }
        }
        break;
      }

      case 'recurring_addition': {
        const amt = BigInt(assertNonNegativeMinor(adj.amountMinor, 'amountMinor'));
        if (amt === 0n) break;
        const startParts = parseCivilDate(adj.startDate);
        const stepRule: RecurrenceStepRule = {
          frequency: adj.frequency,
          intervalCount: adj.intervalCount,
          customUnit: adj.customUnit,
          anchorDay: startParts.day,
          anchorMonth: startParts.month,
        };
        const effectiveEnd =
          adj.endDate && adj.endDate < horizonEndDate ? adj.endDate : horizonEndDate;
        if (adj.startDate <= effectiveEnd) {
          const dates = generateScheduledSequence(stepRule, adj.startDate, effectiveEnd, 1000);
          for (const d of dates) {
            const idx = monthIndexMap.get(d.slice(0, 7));
            if (idx === undefined) continue;
            if (adj.type === 'income') {
              simRecInc[idx] = (simRecInc[idx] ?? 0n) + amt;
            } else {
              simRecExp[idx] = (simRecExp[idx] ?? 0n) + amt;
            }
          }
        }
        break;
      }

      case 'large_planned_purchase': {
        const amt = BigInt(assertNonNegativeMinor(adj.amountMinor, 'amountMinor'));
        if (adj.targetMonthIndex < 0 || adj.targetMonthIndex >= horizonCount) {
          throw new AppDatabaseError(
            'DB_VALIDATION_ERROR',
            `targetMonthIndex (${adj.targetMonthIndex}) is outside forecast horizon [0..${horizonCount - 1}].`,
          );
        }
        simVarExp[adj.targetMonthIndex] = (simVarExp[adj.targetMonthIndex] ?? 0n) + amt;
        if (adj.fundingSource === 'savings_drawdown') {
          savingsDrawdownPurchase[adj.targetMonthIndex] =
            (savingsDrawdownPurchase[adj.targetMonthIndex] ?? 0n) + amt;
        }
        break;
      }
    }
  }

  // Run monthly simulation balance chain
  const monthlyComparisons: SimulatedMonthComparisonDTO[] = [];
  let runningTotalBig = BigInt(baselineForecast.currentMonthRemainder.estimatedEndOfBaseMonthBalanceMinor);
  let runningAvailableBig =
    BigInt(baselineForecast.startingAvailableBalanceMinor) +
    BigInt(baselineForecast.currentMonthRemainder.remainderNetMinor);
  let runningSavingsPoolBig = BigInt(baselineForecast.startingSavingsBalanceMinor);

  let simTotalSavingsBig = 0n;
  let lowestSimulatedBalanceMinor: MinorAmount = Number.MAX_SAFE_INTEGER;
  let lowestSimulatedBalanceMonth: MonthKey = monthKeys[0]!;
  const deficitMonths: MonthKey[] = [];
  let surplusWarningEmitted = false;
  let deficitAlertEmitted = false;

  for (let t = 0; t < horizonCount; t += 1) {
    const baseM = months[t]!;
    const simInc = (simRecInc[t] ?? 0n) + (simVarInc[t] ?? 0n);
    const simExp = (simRecExp[t] ?? 0n) + (simLoanOut[t] ?? 0n) + (simVarExp[t] ?? 0n);
    const simNet = simInc - simExp;

    runningTotalBig += simNet;

    // Handle savings_drawdown purchase split cleanly so savings pool absorbs it first
    const savDraw = savingsDrawdownPurchase[t] ?? 0n;
    const netExclSavingsDraw = simNet + savDraw;
    runningAvailableBig += netExclSavingsDraw;

    if (savDraw > 0n) {
      const availableSavings = runningSavingsPoolBig > 0n ? runningSavingsPoolBig : 0n;
      const absorbedBySavings = savDraw <= availableSavings ? savDraw : availableSavings;
      const overflowToAvailable = savDraw - absorbedBySavings;
      runningSavingsPoolBig -= absorbedBySavings;
      runningAvailableBig -= overflowToAvailable;
    }

    const contrib = monthlySavingsContrib[t] ?? 0n;
    if (contrib > 0n) {
      if (simNet < contrib && !surplusWarningEmitted) {
        surplusWarningEmitted = true;
        riskFlags.push({
          code: 'SAVINGS_EXCEEDS_SURPLUS',
          severity: 'warning',
          month: baseM.month,
          message: `Planned monthly savings contribution exceeds simulated net surplus in ${baseM.month}; shortfall draws from existing available cash.`,
          amountMinor: bigIntToSafeMinor(contrib - (simNet > 0n ? simNet : 0n), 'savingsShortfall'),
        });
      }
      runningAvailableBig -= contrib;
      runningSavingsPoolBig += contrib;
    }

    if (simNet > 0n) {
      simTotalSavingsBig += simNet;
    }

    const simEndingBalance = bigIntToSafeMinor(runningTotalBig, 'simulatedEndingBalanceMinor');
    if (simEndingBalance < lowestSimulatedBalanceMinor) {
      lowestSimulatedBalanceMinor = simEndingBalance;
      lowestSimulatedBalanceMonth = baseM.month;
    }
    if (simEndingBalance < 0) {
      deficitMonths.push(baseM.month);
    }
    if (simNet < 0n && baseM.projectedNetMinor >= 0 && !deficitAlertEmitted) {
      deficitAlertEmitted = true;
      riskFlags.push({
        code: 'MONTHLY_DEFICIT_ALERT',
        severity: 'warning',
        month: baseM.month,
        message: `Scenario produces a monthly cashflow deficit in ${baseM.month} (${formatMinorAmount(bigIntToSafeMinor(simNet, 'simNet'), { currencyCode: baselineForecast.currencyCode })}).`,
        amountMinor: bigIntToSafeMinor(simNet, 'simNet'),
      });
    }

    monthlyComparisons.push({
      month: baseM.month,
      monthIndex: t,
      baselineIncomeMinor: baseM.projectedIncomeMinor,
      simulatedIncomeMinor: bigIntToSafeMinor(simInc, 'simulatedIncomeMinor'),
      baselineExpenseMinor: baseM.projectedExpenseMinor,
      simulatedExpenseMinor: bigIntToSafeMinor(simExp, 'simulatedExpenseMinor'),
      baselineNetMinor: baseM.projectedNetMinor,
      simulatedNetMinor: bigIntToSafeMinor(simNet, 'simulatedNetMinor'),
      baselineEndingBalanceMinor: baseM.endingBalanceMinor,
      simulatedEndingBalanceMinor: simEndingBalance,
      simulatedAvailableBalanceMinor: bigIntToSafeMinor(
        runningAvailableBig,
        'simulatedAvailableBalanceMinor',
      ),
      simulatedSavingsPoolMinor: bigIntToSafeMinor(
        runningSavingsPoolBig,
        'simulatedSavingsPoolMinor',
      ),
      balanceDeltaMinor: assertSafeMinor(
        simEndingBalance - baseM.endingBalanceMinor,
        'balanceDeltaMinor',
      ),
    });
  }

  if (lowestSimulatedBalanceMinor < 0) {
    riskFlags.unshift({
      code: 'NEGATIVE_BALANCE_RISK',
      severity: 'critical',
      month: lowestSimulatedBalanceMonth,
      message: `Negative Balance Risk: Simulated balance drops to ${formatMinorAmount(lowestSimulatedBalanceMinor, { currencyCode: baselineForecast.currencyCode })} in ${lowestSimulatedBalanceMonth}.`,
      amountMinor: lowestSimulatedBalanceMinor,
    });
  }

  // Evaluate Goal ETA impacts
  const goalImpacts: SimulatedGoalImpactDTO[] = [];
  const baseAvgMonthlySurplus =
    horizonCount > 0
      ? divRoundHalfUp(BigInt(Math.max(0, baselineForecast.projectedNetMinor)), BigInt(horizonCount))
      : 0;
  const simTotalNetBig = monthlyComparisons.reduce(
    (sum, m) => sum + BigInt(m.simulatedNetMinor),
    0n,
  );
  const simAvgMonthlySurplus =
    horizonCount > 0 && simTotalNetBig > 0n
      ? divRoundHalfUp(simTotalNetBig, BigInt(horizonCount))
      : 0;
  const netSurplusDeltaPerMonth = simAvgMonthlySurplus - baseAvgMonthlySurplus;

  for (const goal of savingsGoals) {
    const baseRate = goal.monthlyContributionTargetMinor ?? 0;
    const extraTotal = extraMonthlyGoalContrib.get(goal.goalId) ?? 0n;
    const span = goalActiveMonthsCount.get(goal.goalId) ?? horizonCount;
    const extraAvg = span > 0 && extraTotal > 0n ? divRoundHalfUp(extraTotal, BigInt(span)) : 0;

    // If user adjusted income/expense globally without an explicit savings_contribution for this goal,
    // reflect negative net deficit pressure only if simulated surplus drops below baseRate.
    let simRate = baseRate + extraAvg;
    if (extraAvg === 0 && baseRate > 0 && netSurplusDeltaPerMonth < 0 && simAvgMonthlySurplus < baseRate) {
      simRate = Math.max(0, simAvgMonthlySurplus);
    }

    const baseMonths = ceilDivMonths(goal.remainingToGoalMinor, baseRate);
    const simMonths = ceilDivMonths(goal.remainingToGoalMinor, simRate);
    const deltaMonths =
      baseMonths !== null && simMonths !== null ? simMonths - baseMonths : null;

    if ((deltaMonths !== null && deltaMonths > 0) || (baseMonths !== null && simMonths === null)) {
      riskFlags.push({
        code: 'GOAL_DELAYED',
        severity: 'warning',
        month: null,
        message: `Goal "${goal.name}" completion is delayed under this scenario.`,
      });
    }

    goalImpacts.push({
      goalId: goal.goalId,
      goalName: goal.name,
      remainingToGoalMinor: goal.remainingToGoalMinor,
      baselineEstimatedMonthsToGoal: baseMonths,
      simulatedEstimatedMonthsToGoal: simMonths,
      deltaMonths,
    });
  }

  const baselineEndingBalanceMinor = baselineForecast.projectedEndingBalanceMinor;
  const simulatedEndingBalanceMinor =
    monthlyComparisons[monthlyComparisons.length - 1]!.simulatedEndingBalanceMinor;
  const endingBalanceDeltaMinor = assertSafeMinor(
    simulatedEndingBalanceMinor - baselineEndingBalanceMinor,
    'endingBalanceDeltaMinor',
  );
  const baselineTotalSavingsMinor = baselineForecast.projectedSavingsMinor;
  const simulatedTotalSavingsMinor = bigIntToSafeMinor(
    simTotalSavingsBig,
    'simulatedTotalSavingsMinor',
  );
  const totalSavingsDeltaMinor = assertSafeMinor(
    simulatedTotalSavingsMinor - baselineTotalSavingsMinor,
    'totalSavingsDeltaMinor',
  );

  return {
    currencyCode: baselineForecast.currencyCode,
    horizonMonths: baselineForecast.horizonMonths,
    baselineEndingBalanceMinor,
    simulatedEndingBalanceMinor,
    endingBalanceDeltaMinor,
    baselineTotalSavingsMinor,
    simulatedTotalSavingsMinor,
    totalSavingsDeltaMinor,
    lowestSimulatedBalanceMinor,
    lowestSimulatedBalanceMonth,
    deficitMonths,
    monthlyComparisons,
    goalImpacts,
    riskFlags,
  };
}
