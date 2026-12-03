import type {
  Bps,
  CategoryKind,
  CurrencyCode,
  IsoDateString,
  IsoDateTimeString,
  MinorAmount,
  MonthKey,
  UUID,
} from '@/types/domain';
import type {
  AccountBalanceSnapshotDTO,
  CategoryMonthlySpendDTO,
  LoanCommitmentDTO,
  MonthlyCashflowBucketDTO,
  SavingsCommitmentDTO,
  ScheduledRecurringCommitmentDTO,
} from '@/types/analytics';

export type ForecastHorizonMonths = 1 | 3 | 6 | 12;
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ConfidenceLabel = 'High' | 'Medium' | 'Low';

export interface ForecastEngineConfig {
  /** Max completed calendar months used in WMA lookback (default: 6) */
  lookbackMonths: number;
  /** Enable outlier Winsorization when >= 4 completed months exist (default: true) */
  enableOutlierDampening: boolean;
  /** Enable YoY seasonality adjustment when >= 12 completed months exist (default: true) */
  enableSeasonality: boolean;
  /** Include active 'lent' loan installments as expected inflows (default: false) */
  includeLentLoanInflows: boolean;
  /** Deduplicate unlinked manual bills matching active recurring rules (default: true) */
  deduplicateUnlinkedRecurringMatches: boolean;
}

export const DEFAULT_FORECAST_CONFIG: ForecastEngineConfig = {
  lookbackMonths: 6,
  enableOutlierDampening: true,
  enableSeasonality: true,
  includeLentLoanInflows: false,
  deduplicateUnlinkedRecurringMatches: true,
};

export interface UnlinkedRecurringHint {
  ruleId: UUID;
  categoryId: UUID;
  month: MonthKey;
  matchedAmountMinor: MinorAmount;
  kind?: CategoryKind;
}

export interface ForecastEngineInput {
  asOfDate: IsoDateString;
  generatedAt: IsoDateTimeString;
  currencyCode: CurrencyCode;
  horizonMonths: ForecastHorizonMonths;
  accountSnapshot: AccountBalanceSnapshotDTO;
  /** Completed monthly cashflow buckets covering up to 18 months prior to baseMonth + baseMonth MTD */
  monthlyCashflows: MonthlyCashflowBucketDTO[];
  /** Completed category spend history for the same window */
  categoryHistory: CategoryMonthlySpendDTO[];
  /** Unpaid recurring commitments ('projected' | 'due' | 'snoozed') from <= baseMonth through M_H */
  scheduledRecurring: ScheduledRecurringCommitmentDTO[];
  /** Unpaid active loan installments through M_H */
  loanCommitments: LoanCommitmentDTO[];
  /** Active savings goals */
  savingsGoals: SavingsCommitmentDTO[];
  /** Optional pre-detected unlinked historical bill matches */
  unlinkedRecurringHints?: UnlinkedRecurringHint[];
  sourceDataWatermark: string;
  config?: Partial<ForecastEngineConfig>;
}

export interface CategoryForecastDTO {
  categoryId: UUID;
  categoryName: string;
  kind: CategoryKind;
  projectedRecurringMinor: MinorAmount;
  projectedVariableMinor: MinorAmount;
  projectedTotalMinor: MinorAmount;
}

export interface ScheduledCommitmentSummaryItem {
  source: 'recurring_rule' | 'loan_installment';
  sourceId: UUID;
  title: string;
  type: 'income' | 'expense';
  dueDate: IsoDateString;
  amountMinor: MinorAmount;
  categoryId: UUID | null;
  status: string;
}

export interface CurrentMonthRemainderDTO {
  baseMonth: MonthKey;
  asOfDate: IsoDateString;
  remainingDaysInMonth: number;
  remainingRatioBps: Bps;
  recurringIncomeMinor: MinorAmount;
  recurringExpenseMinor: MinorAmount;
  loanOutflowMinor: MinorAmount;
  estimatedVariableExpenseMinor: MinorAmount;
  remainderNetMinor: MinorAmount;
  estimatedEndOfBaseMonthBalanceMinor: MinorAmount;
  overdueIncludedCount: number;
}

export interface MonthlyForecastItemDTO {
  month: MonthKey;
  monthIndex: number; // 0 .. horizonMonths - 1
  projectedRecurringIncomeMinor: MinorAmount;
  projectedVariableIncomeMinor: MinorAmount;
  projectedIncomeMinor: MinorAmount;
  projectedRecurringExpenseMinor: MinorAmount;
  projectedLoanOutflowMinor: MinorAmount;
  projectedVariableExpenseMinor: MinorAmount;
  projectedExpenseMinor: MinorAmount;
  projectedNetMinor: MinorAmount;
  endingBalanceMinor: MinorAmount;
  plannedGoalAllocationMinor: MinorAmount;
  goalAllocatedSavingsMinor: MinorAmount;
  unallocatedSurplusMinor: MinorAmount;
  projectedSavingsMinor: MinorAmount;
  seasonalFactorBps: Bps;
  categoryBreakdown: CategoryForecastDTO[];
  scheduledItems: ScheduledCommitmentSummaryItem[];
}

export interface ConfidenceBreakdownDTO {
  historyDepthBps: Bps;
  stabilityBps: Bps;
  recurringCoverageBps: Bps;
  horizonModifierBps: Bps;
  totalScoreBps: Bps;
  fullHistoryMonthsUsed: number;
  variableSpendCvBps: Bps | null;
  level: ConfidenceLevel;
  label: ConfidenceLabel;
  guardApplied: string | null;
}

export interface ForecastMethodologyStep {
  stepId: string;
  title: string;
  formulaSummary: string;
  inputsUsed: Record<string, string | number | boolean>;
  outputMinor?: MinorAmount;
  outputBps?: Bps;
}

export type AssumptionCode =
  | 'LOOKBACK_WINDOW'
  | 'COLD_START_NO_HISTORY'
  | 'DOUBLE_COUNT_GUARD_ACTIVE'
  | 'INTERNAL_TRANSFERS_EXCLUDED'
  | 'OUTLIER_DAMPENED'
  | 'SPORADIC_VARIABLE_INCOME_HAIRCUT'
  | 'SEASONALITY_APPLIED'
  | 'SEASONALITY_SKIPPED'
  | 'OVERDUE_COMMITMENTS_INCLUDED'
  | 'LENT_LOANS_EXCLUDED'
  | 'UNLINKED_HISTORICAL_RECURRING_DETECTED'
  | 'CONFIDENCE_GUARD_APPLIED';

export interface ForecastAssumption {
  code: AssumptionCode;
  severity: 'info' | 'warning';
  message: string;
  impactMinor?: MinorAmount;
}

export interface ForecastResult {
  generatedAt: IsoDateTimeString;
  asOfDate: IsoDateString;
  baseMonth: MonthKey;
  horizonMonths: ForecastHorizonMonths;
  currencyCode: CurrencyCode;
  isColdStart: boolean;
  startingTotalBalanceMinor: MinorAmount;
  startingAvailableBalanceMinor: MinorAmount;
  startingSavingsBalanceMinor: MinorAmount;
  currentMonthRemainder: CurrentMonthRemainderDTO;
  /** Aggregate totals across M_1 .. M_H */
  projectedIncomeMinor: MinorAmount;
  projectedExpenseMinor: MinorAmount;
  projectedNetMinor: MinorAmount;
  projectedEndingBalanceMinor: MinorAmount;
  projectedSavingsMinor: MinorAmount;
  upcomingRecurringExpenseMinor: MinorAmount;
  futureCommitmentsMinor: MinorAmount;
  excludedInternalTransferVolumeMinor: MinorAmount;
  confidence: ConfidenceBreakdownDTO;
  monthlyForecasts: MonthlyForecastItemDTO[];
  categoryTotals: CategoryForecastDTO[];
  methodologySteps: ForecastMethodologyStep[];
  assumptions: ForecastAssumption[];
  assumptionsSummary: string[];
  sourceDataWatermark: string;
}

/** 1:1 adapter matching docs/UIUX_DESIGN_SPEC.md Section 4.1, 8.2 & 11.1 */
export interface DashboardForecastCardDTO {
  targetMonth: MonthKey;
  currencyCode: CurrencyCode;
  isColdStart: boolean;
  projected_income_minor: MinorAmount;
  projected_expense_minor: MinorAmount;
  /** Next-month projected net remaining (Income - Expense) */
  projected_remaining_minor: MinorAmount;
  projected_ending_balance_minor: MinorAmount;
  confidence_level: ConfidenceLabel;
  confidence_score_bps: Bps;
  assumptions: string[];
}
