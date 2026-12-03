import type {
  AccountType,
  Bps,
  CategoryKind,
  CurrencyCode,
  IsoDateString,
  IsoDateTimeString,
  LoanDirection,
  MinorAmount,
  MonthKey,
  RecordingMode,
  RecurrenceFrequency,
  SyncMetadata,
  UUID,
} from './domain';

export interface AccountBalanceSnapshotDTO {
  currencyCode: CurrencyCode;
  asOfDatetime: IsoDateTimeString;
  totalBalanceMinor: MinorAmount;
  availableBalanceMinor: MinorAmount;
  savingsBalanceMinor: MinorAmount;
  accounts: Array<{
    accountId: UUID;
    name: string;
    accountType: AccountType;
    currentBalanceMinor: MinorAmount;
    includeInTotalBalance: boolean;
    includeInAvailableBalance: boolean;
  }>;
}

export interface MonthlyCashflowBucketDTO {
  month: MonthKey;
  currencyCode: CurrencyCode;
  /** Completed income = variableIncomeMinor + recurringIncomeMinor + loanReceiptIncomeMinor */
  totalIncomeMinor: MinorAmount;
  /** Strictly excludes is_recurring_generated = 1 AND loan_id IS NOT NULL */
  variableIncomeMinor: MinorAmount;
  /** is_recurring_generated = 1 AND loan_id IS NULL */
  recurringIncomeMinor: MinorAmount;
  /** Completed inflows where loan_id IS NOT NULL (isolated from variable averages) */
  loanReceiptIncomeMinor: MinorAmount;
  /** Completed expense = variableExpenseMinor + recurringExpenseMinor + loanRepaymentExpenseMinor */
  totalExpenseMinor: MinorAmount;
  /** Strictly excludes is_recurring_generated = 1 AND loan_id IS NOT NULL */
  variableExpenseMinor: MinorAmount;
  /** is_recurring_generated = 1 AND loan_id IS NULL */
  recurringExpenseMinor: MinorAmount;
  /** Completed outflows where loan_id IS NOT NULL (isolated from variable averages) */
  loanRepaymentExpenseMinor: MinorAmount;
  /** totalIncomeMinor - totalExpenseMinor */
  netCashflowMinor: MinorAmount;
  /** Informational only; NEVER included in income or expense */
  internalTransferVolumeMinor: MinorAmount;
  completedTransactionCount: number;
}

export interface CategoryMonthlySpendDTO {
  categoryId: UUID;
  categoryName: string;
  kind: CategoryKind;
  month: MonthKey;
  currencyCode: CurrencyCode;
  /** Strictly excludes is_recurring_generated = 1 AND loan_id IS NOT NULL */
  variableAmountMinor: MinorAmount;
  /** is_recurring_generated = 1 AND loan_id IS NULL */
  recurringAmountMinor: MinorAmount;
  /** Completed amounts where loan_id IS NOT NULL (isolated from variable averages) */
  loanAmountMinor: MinorAmount;
  totalAmountMinor: MinorAmount;
  transactionCount: number;
}

export interface ScheduledRecurringCommitmentDTO {
  ruleId: UUID;
  occurrenceId: UUID | null;
  title: string;
  type: 'income' | 'expense';
  accountId: UUID;
  categoryId: UUID;
  categoryName: string;
  scheduledDate: IsoDateString;
  effectiveDueDate: IsoDateString;
  expectedAmountMinor: MinorAmount;
  currencyCode: CurrencyCode;
  frequency: RecurrenceFrequency;
  recordingMode: RecordingMode;
  status: 'projected' | 'due' | 'snoozed';
}

export interface LoanCommitmentDTO {
  loanId: UUID;
  installmentId: UUID;
  direction: LoanDirection;
  title: string;
  dueDate: IsoDateString;
  remainingScheduledMinor: MinorAmount;
  currencyCode: CurrencyCode;
  status: 'pending' | 'partial' | 'overdue';
}

export interface SavingsCommitmentDTO {
  goalId: UUID;
  name: string;
  targetAmountMinor: MinorAmount;
  currentSavedMinor: MinorAmount;
  remainingToGoalMinor: MinorAmount;
  monthlyContributionTargetMinor: MinorAmount | null;
  targetDate: IsoDateString | null;
  currencyCode: CurrencyCode;
}

export interface ForecastSnapshotRecord extends SyncMetadata {
  id: UUID;
  generatedAt: IsoDateTimeString;
  horizonMonths: 1 | 3 | 6 | 12;
  baseMonth: MonthKey;
  currencyCode: CurrencyCode;
  startingBalanceMinor: MinorAmount;
  projectedIncomeMinor: MinorAmount;
  projectedExpenseMinor: MinorAmount;
  projectedNetMinor: MinorAmount;
  projectedEndingBalanceMinor: MinorAmount;
  projectedSavingsMinor: MinorAmount;
  confidenceLevel: 'high' | 'medium' | 'low';
  confidenceScoreBps: Bps;
  assumptionsJson: string;
  breakdownJson: string;
  sourceDataWatermark: string;
}

export type ReportGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface CashflowReportBucketDTO {
  periodKey: string;
  label: string;
  fromDate: IsoDateString;
  toDate: IsoDateString;
  currencyCode: CurrencyCode;
  totalIncomeMinor: MinorAmount;
  totalExpenseMinor: MinorAmount;
  netCashflowMinor: MinorAmount;
  /** Informational only; strictly excluded from income and expense */
  internalTransferVolumeMinor: MinorAmount;
  transactionCount: number;
}

export interface CategoryBreakdownReportItemDTO {
  categoryId: UUID;
  categoryName: string;
  kind: CategoryKind;
  iconName: string;
  colorToken: string;
  totalMinor: MinorAmount;
  shareBps: Bps;
  transactionCount: number;
}

export interface SavingsGrowthPointDTO {
  month: MonthKey;
  currencyCode: CurrencyCode;
  depositsMinor: MinorAmount;
  withdrawalsMinor: MinorAmount;
  netContributionMinor: MinorAmount;
  cumulativeSavedMinor: MinorAmount;
  contributionCount: number;
}

export interface AccountBalanceHistoryPointDTO {
  date: IsoDateString;
  currencyCode: CurrencyCode;
  totalBalanceMinor: MinorAmount;
  availableBalanceMinor: MinorAmount;
  savingsBalanceMinor: MinorAmount;
  netChangeMinor: MinorAmount;
}

export interface IAnalyticsReadRepository {
  getAccountBalanceSnapshot(currencyCode: CurrencyCode): Promise<AccountBalanceSnapshotDTO>;
  getMonthlyCashflowSeries(params: {
    fromMonth: MonthKey;
    toMonth: MonthKey;
    currencyCode: CurrencyCode;
  }): Promise<MonthlyCashflowBucketDTO[]>;
  getCategorySpendHistory(params: {
    fromMonth: MonthKey;
    toMonth: MonthKey;
    currencyCode: CurrencyCode;
    kind?: CategoryKind;
  }): Promise<CategoryMonthlySpendDTO[]>;
  getScheduledRecurringCommitments(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    currencyCode: CurrencyCode;
  }): Promise<ScheduledRecurringCommitmentDTO[]>;
  getActiveLoanCommitments(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    currencyCode: CurrencyCode;
  }): Promise<LoanCommitmentDTO[]>;
  getActiveSavingsGoalTargets(currencyCode: CurrencyCode): Promise<SavingsCommitmentDTO[]>;
  getSourceDataWatermark(): Promise<string>;
}

export interface AnalyticsReadRepository extends IAnalyticsReadRepository {
  getCashflowReport(params: {
    granularity: ReportGranularity;
    fromDate: IsoDateString;
    toDate: IsoDateString;
    currencyCode: CurrencyCode;
    accountId?: UUID;
  }): Promise<CashflowReportBucketDTO[]>;
  getCategoryBreakdownReport(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    currencyCode: CurrencyCode;
    kind?: CategoryKind;
    accountId?: UUID;
  }): Promise<CategoryBreakdownReportItemDTO[]>;
  getSavingsGrowthSeries(params: {
    fromMonth: MonthKey;
    toMonth: MonthKey;
    currencyCode: CurrencyCode;
    goalId?: UUID;
  }): Promise<SavingsGrowthPointDTO[]>;
  getAccountBalanceHistory(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    currencyCode: CurrencyCode;
    accountId?: UUID;
  }): Promise<AccountBalanceHistoryPointDTO[]>;
}

export interface IForecastSnapshotRepository {
  getLatestValidSnapshot(params: {
    horizonMonths: 1 | 3 | 6 | 12;
    baseMonth: MonthKey;
    currencyCode: CurrencyCode;
    sourceDataWatermark: string;
  }): Promise<ForecastSnapshotRecord | null>;
  saveSnapshot(
    input: Omit<ForecastSnapshotRecord, keyof SyncMetadata | 'id'>,
  ): Promise<ForecastSnapshotRecord>;
  invalidateStaleSnapshots(currentWatermark?: string): Promise<number>;
}