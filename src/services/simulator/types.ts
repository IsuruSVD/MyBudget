import type {
  Bps,
  CurrencyCode,
  IsoDateString,
  MinorAmount,
  MonthKey,
  RecurrenceCustomUnit,
  RecurrenceFrequency,
  UUID,
} from '@/types/domain';
import type { SavingsCommitmentDTO } from '@/types/analytics';
import type { ForecastHorizonMonths, ForecastResult } from '@/services/forecasting/types';

export type ScenarioAdjustment =
  | {
      id: string;
      kind: 'salary_change';
      label: string;
      mode: 'fixed_minor' | 'percent_bps';
      target: 'recurring_income' | 'total_income';
      deltaMinor?: MinorAmount;
      deltaBps?: Bps;
      startMonthIndex: number;
      endMonthIndex?: number;
    }
  | {
      id: string;
      kind: 'expense_delta';
      label: string;
      mode: 'fixed_minor' | 'percent_bps';
      categoryId: UUID | null; // null = overall variable expenses
      deltaMinor?: MinorAmount; // negative = reduction, positive = increase
      deltaBps?: Bps;
      startMonthIndex: number;
      endMonthIndex?: number;
    }
  | {
      id: string;
      kind: 'savings_contribution';
      label: string;
      monthlyAmountMinor: MinorAmount;
      targetGoalId: UUID | null;
      startMonthIndex: number;
      endMonthIndex?: number;
    }
  | {
      id: string;
      kind: 'new_loan';
      label: string;
      direction: 'borrowed' | 'lent';
      principalMinor: MinorAmount;
      annualInterestRateBps: Bps;
      termMonths: number;
      startMonthIndex: number;
      repaymentMethod: 'amortized_emi' | 'flat_interest' | 'zero_interest';
      includeDisbursementInStartingMonth: boolean;
    }
  | {
      id: string;
      kind: 'recurring_addition';
      label: string;
      type: 'income' | 'expense';
      amountMinor: MinorAmount;
      frequency: RecurrenceFrequency;
      intervalCount: number;
      customUnit: RecurrenceCustomUnit | null;
      startDate: IsoDateString;
      endDate: IsoDateString | null;
      categoryId: UUID | null;
    }
  | {
      id: string;
      kind: 'large_planned_purchase';
      label: string;
      amountMinor: MinorAmount;
      targetMonthIndex: number;
      fundingSource: 'available_cash' | 'savings_drawdown';
      categoryId: UUID | null;
    };

export interface SimulationRequest {
  baselineForecast: ForecastResult;
  savingsGoals: SavingsCommitmentDTO[];
  adjustments: ScenarioAdjustment[];
}

export interface LoanScheduleInstallment {
  installmentNumber: number;
  principalMinor: MinorAmount;
  interestMinor: MinorAmount;
  totalMinor: MinorAmount;
  remainingPrincipalMinor: MinorAmount;
}

export interface LoanSchedulePreview {
  monthlyEmiMinor: MinorAmount;
  totalPrincipalMinor: MinorAmount;
  totalInterestMinor: MinorAmount;
  totalRepaymentMinor: MinorAmount;
  installments: LoanScheduleInstallment[];
}

export interface SimulatedMonthComparisonDTO {
  month: MonthKey;
  monthIndex: number;
  baselineIncomeMinor: MinorAmount;
  simulatedIncomeMinor: MinorAmount;
  baselineExpenseMinor: MinorAmount;
  simulatedExpenseMinor: MinorAmount;
  baselineNetMinor: MinorAmount;
  simulatedNetMinor: MinorAmount;
  baselineEndingBalanceMinor: MinorAmount;
  simulatedEndingBalanceMinor: MinorAmount;
  simulatedAvailableBalanceMinor: MinorAmount;
  simulatedSavingsPoolMinor: MinorAmount;
  balanceDeltaMinor: MinorAmount;
}

export type SimulationRiskCode =
  | 'NEGATIVE_BALANCE_RISK'
  | 'MONTHLY_DEFICIT_ALERT'
  | 'SAVINGS_EXCEEDS_SURPLUS'
  | 'GOAL_DELAYED';

export interface SimulationRiskFlag {
  code: SimulationRiskCode;
  severity: 'warning' | 'critical';
  month: MonthKey | null;
  message: string;
  amountMinor?: MinorAmount;
}

export interface SimulatedGoalImpactDTO {
  goalId: UUID;
  goalName: string;
  remainingToGoalMinor: MinorAmount;
  baselineEstimatedMonthsToGoal: number | null;
  simulatedEstimatedMonthsToGoal: number | null;
  deltaMonths: number | null;
}

export interface SimulationResult {
  currencyCode: CurrencyCode;
  horizonMonths: ForecastHorizonMonths;
  baselineEndingBalanceMinor: MinorAmount;
  simulatedEndingBalanceMinor: MinorAmount;
  endingBalanceDeltaMinor: MinorAmount;
  baselineTotalSavingsMinor: MinorAmount;
  simulatedTotalSavingsMinor: MinorAmount;
  totalSavingsDeltaMinor: MinorAmount;
  lowestSimulatedBalanceMinor: MinorAmount;
  lowestSimulatedBalanceMonth: MonthKey;
  deficitMonths: MonthKey[];
  monthlyComparisons: SimulatedMonthComparisonDTO[];
  goalImpacts: SimulatedGoalImpactDTO[];
  riskFlags: SimulationRiskFlag[];
}
