import type {
  AccountType,
  Bps,
  CategoryKind,
  CurrencyCode,
  IsoDateString,
  IsoDateTimeString,
  LoanDirection,
  LoanInstallmentStatus,
  LoanStatus,
  Micros,
  MinorAmount,
  MonthKey,
  OccurrenceStatus,
  RecordingMode,
  RecurrenceCustomUnit,
  RecurrenceFrequency,
  SavingsGoalStatus,
  SyncMetadata,
  ThemePreference,
  TransactionStatus,
  TransactionType,
  UUID,
} from './domain';

export interface Account extends SyncMetadata {
  id: UUID;
  name: string;
  accountType: AccountType;
  institutionName: string | null;
  accountNumberLast4: string | null;
  currencyCode: CurrencyCode;
  openingBalanceMinor: MinorAmount;
  currentBalanceMinor: MinorAmount;
  includeInTotalBalance: boolean;
  includeInAvailableBalance: boolean;
  isArchived: boolean;
  colorToken: string | null;
  iconName: string | null;
  sortOrder: number;
}

export interface Category extends SyncMetadata {
  id: UUID;
  name: string;
  kind: CategoryKind;
  parentCategoryId: UUID | null;
  iconName: string;
  colorToken: string;
  isSystem: boolean;
  isArchived: boolean;
  sortOrder: number;
}

export interface Transaction extends SyncMetadata {
  id: UUID;
  accountId: UUID;
  counterpartyAccountId: UUID | null;
  categoryId: UUID | null;
  type: TransactionType;
  transferGroupId: UUID | null;
  transferLeg: 'debit' | 'credit' | null;
  amountMinor: MinorAmount;
  currencyCode: CurrencyCode;
  fxRateMicros: Micros | null;
  baseAmountMinor: MinorAmount | null;
  transactionDate: IsoDateString;
  transactionDatetime: IsoDateTimeString;
  title: string;
  notes: string | null;
  sourceName: string | null;
  status: TransactionStatus;
  recurringRuleId: UUID | null;
  recurringOccurrenceId: UUID | null;
  savingsGoalId: UUID | null;
  loanId: UUID | null;
  loanInstallmentId: UUID | null;
  receiptUri: string | null;
  receiptMimeType: string | null;
  isRecurringGenerated: boolean;
}

export interface AccountBalanceTotals {
  currencyCode: CurrencyCode;
  totalBalanceMinor: MinorAmount;
  availableBalanceMinor: MinorAmount;
  savingsBalanceMinor: MinorAmount;
  accountCount: number;
}

export interface IAccountRepository {
  list(options?: { includeArchived?: boolean; currencyCode?: CurrencyCode }): Promise<Account[]>;
  getById(id: UUID): Promise<Account | null>;
  create(input: {
    name: string;
    accountType: AccountType;
    institutionName?: string | null;
    accountNumberLast4?: string | null;
    currencyCode?: CurrencyCode;
    openingBalanceMinor: MinorAmount;
    includeInTotalBalance?: boolean;
    includeInAvailableBalance?: boolean;
    colorToken?: string | null;
    iconName?: string | null;
    sortOrder?: number;
  }): Promise<Account>;
  update(
    id: UUID,
    patch: Partial<
      Pick<
        Account,
        | 'name'
        | 'accountType'
        | 'institutionName'
        | 'accountNumberLast4'
        | 'includeInTotalBalance'
        | 'includeInAvailableBalance'
        | 'isArchived'
        | 'colorToken'
        | 'iconName'
        | 'sortOrder'
      >
    >,
  ): Promise<Account>;
  softDelete(id: UUID): Promise<void>;
  getBalanceTotals(currencyCode: CurrencyCode): Promise<AccountBalanceTotals>;
  reconcileAccountBalance(accountId: UUID): Promise<{
    storedBalanceMinor: MinorAmount;
    ledgerComputedBalanceMinor: MinorAmount;
    isBalanced: boolean;
  }>;
}

export interface ICategoryRepository {
  list(options?: { kind?: CategoryKind; includeArchived?: boolean }): Promise<Category[]>;
  getById(id: UUID): Promise<Category | null>;
  create(input: {
    name: string;
    kind: CategoryKind;
    parentCategoryId?: UUID | null;
    iconName: string;
    colorToken: string;
    sortOrder?: number;
  }): Promise<Category>;
  update(
    id: UUID,
    patch: Partial<Pick<Category, 'name' | 'iconName' | 'colorToken' | 'isArchived' | 'sortOrder'>>,
  ): Promise<Category>;
  softDelete(id: UUID): Promise<void>;
}

export interface TransactionFilter {
  type?: TransactionType | 'income_or_expense';
  accountId?: UUID;
  categoryId?: UUID;
  currencyCode?: CurrencyCode;
  fromDate?: IsoDateString;
  toDate?: IsoDateString;
  searchQuery?: string;
  includeVoided?: boolean;
  limit?: number;
  offset?: number;
}

export interface PeriodTotalsSummary {
  totalIncomeMinor: MinorAmount;
  totalExpenseMinor: MinorAmount;
  netCashflowMinor: MinorAmount;
  /** Informational only; NEVER added to income or expense */
  internalTransferVolumeMinor: MinorAmount;
}

export interface MonthlyPeriodBucket {
  month: MonthKey;
  totalIncomeMinor: MinorAmount;
  totalExpenseMinor: MinorAmount;
  netCashflowMinor: MinorAmount;
  internalTransferVolumeMinor: MinorAmount;
}

export interface ITransactionRepository {
  list(filter?: TransactionFilter): Promise<Transaction[]>;
  getById(id: UUID): Promise<Transaction | null>;
  createIncomeOrExpense(input: {
    type: 'income' | 'expense';
    accountId: UUID;
    categoryId: UUID;
    amountMinor: MinorAmount;
    transactionDate: IsoDateString;
    transactionDatetime?: IsoDateTimeString;
    title: string;
    notes?: string | null;
    sourceName?: string | null;
    receiptUri?: string | null;
    receiptMimeType?: string | null;
  }): Promise<Transaction>;
  createInternalTransfer(input: {
    fromAccountId: UUID;
    toAccountId: UUID;
    amountMinor: MinorAmount;
    destinationAmountMinor?: MinorAmount;
    fxRateMicros?: Micros;
    transactionDate: IsoDateString;
    transactionDatetime?: IsoDateTimeString;
    title?: string;
    notes?: string | null;
  }): Promise<{
    transferGroupId: UUID;
    debitLeg: Transaction;
    creditLeg: Transaction;
  }>;
  updateIncomeOrExpense(
    id: UUID,
    patch: Partial<{
      accountId: UUID;
      categoryId: UUID;
      amountMinor: MinorAmount;
      transactionDate: IsoDateString;
      title: string;
      notes: string | null;
      sourceName: string | null;
      receiptUri: string | null;
      receiptMimeType: string | null;
    }>,
  ): Promise<Transaction>;
  softDelete(id: UUID): Promise<void>;
  getPeriodTotals(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    currencyCode: CurrencyCode;
    accountId?: UUID;
  }): Promise<PeriodTotalsSummary>;
  getMonthlySummary(params: {
    year: number;
    currencyCode: CurrencyCode;
    accountId?: UUID;
  }): Promise<MonthlyPeriodBucket[]>;
}

export interface BudgetWithUtilization extends SyncMetadata {
  id: UUID;
  categoryId: UUID | null;
  categoryName: string | null;
  budgetMonth: MonthKey;
  limitMinor: MinorAmount;
  spentMinor: MinorAmount;
  remainingMinor: MinorAmount;
  utilizationBps: Bps;
  warningThresholdBps: Bps;
  statusFlag: 'on_track' | 'warning' | 'exceeded';
  currencyCode: CurrencyCode;
  rolloverEnabled: boolean;
  notes: string | null;
}

export interface IBudgetRepository {
  upsertMonthlyBudget(input: {
    categoryId: UUID | null;
    budgetMonth: MonthKey;
    limitMinor: MinorAmount;
    currencyCode: CurrencyCode;
    warningThresholdBps?: Bps;
    rolloverEnabled?: boolean;
    notes?: string | null;
  }): Promise<BudgetWithUtilization>;
  listMonthBudgets(budgetMonth: MonthKey, currencyCode: CurrencyCode): Promise<BudgetWithUtilization[]>;
  getHistoricalComparison(params: {
    categoryId: UUID | null;
    months: MonthKey[];
    currencyCode: CurrencyCode;
  }): Promise<Array<{ budgetMonth: MonthKey; limitMinor: MinorAmount | null; spentMinor: MinorAmount }>>;
  softDelete(id: UUID): Promise<void>;
}

export interface RecurringRule extends SyncMetadata {
  id: UUID;
  title: string;
  type: 'income' | 'expense';
  accountId: UUID;
  categoryId: UUID;
  amountMinor: MinorAmount;
  currencyCode: CurrencyCode;
  frequency: RecurrenceFrequency;
  intervalCount: number;
  customUnit: RecurrenceCustomUnit | null;
  anchorDay: number;
  anchorMonth: number | null;
  startDate: IsoDateString;
  nextDueDate: IsoDateString;
  endDate: IsoDateString | null;
  recordingMode: RecordingMode;
  reminderEnabled: boolean;
  reminderDaysBefore: number;
  reminderTimeLocal: string;
  isActive: boolean;
  notes: string | null;
}

export interface RecurringOccurrence extends SyncMetadata {
  id: UUID;
  recurringRuleId: UUID;
  scheduledDate: IsoDateString;
  effectiveDueDate: IsoDateString;
  snoozedUntilDate: IsoDateString | null;
  expectedAmountMinor: MinorAmount;
  paidAmountMinor: MinorAmount | null;
  currencyCode: CurrencyCode;
  status: OccurrenceStatus;
  idempotencyKey: string;
  linkedTransactionId: UUID | null;
  notificationId: string | null;
  confirmedAt: IsoDateTimeString | null;
  skippedAt: IsoDateTimeString | null;
  notes: string | null;
}

export interface IRecurringRepository {
  listRules(options?: { activeOnly?: boolean }): Promise<RecurringRule[]>;
  createRule(input: {
    title: string;
    type: 'income' | 'expense';
    accountId: UUID;
    categoryId: UUID;
    amountMinor: MinorAmount;
    frequency: RecurrenceFrequency;
    intervalCount?: number;
    customUnit?: RecurrenceCustomUnit | null;
    startDate: IsoDateString;
    endDate?: IsoDateString | null;
    recordingMode?: RecordingMode;
    reminderEnabled?: boolean;
    reminderDaysBefore?: number;
    reminderTimeLocal?: string;
    notes?: string | null;
  }): Promise<RecurringRule>;
  updateRule(id: UUID, patch: Partial<RecurringRule>): Promise<RecurringRule>;
  materializeOccurrences(horizonEndDate: IsoDateString): Promise<RecurringOccurrence[]>;
  runAutoRecordSweep(todayLocalDate: IsoDateString): Promise<{
    postedOccurrences: RecurringOccurrence[];
    createdTransactions: Transaction[];
  }>;
  markOccurrencePaid(input: {
    occurrenceId: UUID;
    paidAmountMinor?: MinorAmount;
    paidDate?: IsoDateString;
    accountId?: UUID;
    notes?: string | null;
  }): Promise<{ occurrence: RecurringOccurrence; transaction: Transaction }>;
  skipOccurrence(occurrenceId: UUID, notes?: string | null): Promise<RecurringOccurrence>;
  snoozeOccurrence(occurrenceId: UUID, snoozeUntilDate: IsoDateString): Promise<RecurringOccurrence>;
  listUpcomingOccurrences(params: {
    fromDate: IsoDateString;
    toDate: IsoDateString;
    statuses?: OccurrenceStatus[];
  }): Promise<RecurringOccurrence[]>;
  listPaymentHistory(ruleId: UUID): Promise<RecurringOccurrence[]>;
}

export interface SavingsGoal extends SyncMetadata {
  id: UUID;
  name: string;
  linkedAccountId: UUID | null;
  targetAmountMinor: MinorAmount;
  currentSavedMinor: MinorAmount;
  currencyCode: CurrencyCode;
  targetDate: IsoDateString | null;
  monthlyContributionTargetMinor: MinorAmount | null;
  status: SavingsGoalStatus;
  iconName: string | null;
  colorToken: string | null;
  notes: string | null;
}

export interface SavingsContribution extends SyncMetadata {
  id: UUID;
  savingsGoalId: UUID;
  sourceAccountId: UUID | null;
  destinationAccountId: UUID | null;
  linkedTransactionId: UUID | null;
  contributionType: 'deposit' | 'withdrawal';
  amountMinor: MinorAmount;
  currencyCode: CurrencyCode;
  contributionDate: IsoDateString;
  notes: string | null;
}

export interface GoalCompletionEstimate {
  goalId: UUID;
  targetAmountMinor: MinorAmount;
  currentSavedMinor: MinorAmount;
  remainingMinor: MinorAmount;
  progressBps: Bps;
  monthlyContributionTargetMinor: MinorAmount | null;
  monthsNeeded: number | null;
  estimatedCompletionMonth: MonthKey | null;
  estimatedCompletionDate: IsoDateString | null;
  isTargetMet: boolean;
}

export interface ISavingsGoalRepository {
  listGoals(status?: SavingsGoalStatus): Promise<SavingsGoal[]>;
  getGoalById(id: UUID): Promise<SavingsGoal | null>;
  createGoal(input: {
    name: string;
    linkedAccountId?: UUID | null;
    targetAmountMinor: MinorAmount;
    currencyCode?: CurrencyCode;
    targetDate?: IsoDateString | null;
    monthlyContributionTargetMinor?: MinorAmount | null;
    iconName?: string | null;
    colorToken?: string | null;
    notes?: string | null;
  }): Promise<SavingsGoal>;
  updateGoal(
    id: UUID,
    patch: Partial<
      Pick<
        SavingsGoal,
        | 'name'
        | 'linkedAccountId'
        | 'targetAmountMinor'
        | 'targetDate'
        | 'monthlyContributionTargetMinor'
        | 'status'
        | 'iconName'
        | 'colorToken'
        | 'notes'
      >
    >,
  ): Promise<SavingsGoal>;
  recordContribution(input: {
    savingsGoalId: UUID;
    contributionType: 'deposit' | 'withdrawal';
    amountMinor: MinorAmount;
    contributionDate: IsoDateString;
    sourceAccountId?: UUID | null;
    destinationAccountId?: UUID | null;
    transferFundsBetweenAccounts?: boolean;
    notes?: string | null;
  }): Promise<{ goal: SavingsGoal; contribution: SavingsContribution }>;
  listContributions(goalId: UUID): Promise<SavingsContribution[]>;
  softDeleteGoal(id: UUID): Promise<void>;
  estimateGoalCompletion(goal: SavingsGoal, referenceDate?: IsoDateString): GoalCompletionEstimate;
}

export interface Loan extends SyncMetadata {
  id: UUID;
  direction: LoanDirection;
  counterpartyName: string;
  title: string;
  linkedAccountId: UUID | null;
  principalMinor: MinorAmount;
  outstandingPrincipalMinor: MinorAmount;
  interestRateBps: Bps;
  currencyCode: CurrencyCode;
  startDate: IsoDateString;
  endDate: IsoDateString | null;
  repaymentFrequency: 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom' | 'lump_sum';
  totalInstallments: number | null;
  status: LoanStatus;
  reminderEnabled: boolean;
  notes: string | null;
}

export interface LoanInstallment extends SyncMetadata {
  id: UUID;
  loanId: UUID;
  installmentNumber: number;
  dueDate: IsoDateString;
  scheduledPrincipalMinor: MinorAmount;
  scheduledInterestMinor: MinorAmount;
  scheduledTotalMinor: MinorAmount;
  paidAmountMinor: MinorAmount;
  status: LoanInstallmentStatus;
  linkedTransactionId: UUID | null;
  paidAt: IsoDateTimeString | null;
  notificationId: string | null;
  notes: string | null;
}

export type LoanScheduleMethod = 'zero_interest' | 'flat_interest' | 'amortized_emi';

export interface DebtPositionSummary {
  currencyCode: CurrencyCode;
  totalBorrowedPrincipalMinor: MinorAmount;
  totalBorrowedOutstandingMinor: MinorAmount;
  totalLentPrincipalMinor: MinorAmount;
  totalLentOutstandingMinor: MinorAmount;
  netDebtPositionMinor: MinorAmount;
  activeBorrowedCount: number;
  activeLentCount: number;
  nextInstallmentDue: {
    loanId: UUID;
    loanTitle: string;
    direction: LoanDirection;
    installmentId: UUID;
    installmentNumber: number;
    dueDate: IsoDateString;
    remainingScheduledMinor: MinorAmount;
  } | null;
}

export interface ILoanRepository {
  listLoans(options?: { direction?: LoanDirection; status?: LoanStatus }): Promise<Loan[]>;
  getLoanById(id: UUID): Promise<Loan | null>;
  createLoanWithSchedule(input: {
    loan: {
      direction: LoanDirection;
      counterpartyName: string;
      title: string;
      linkedAccountId?: UUID | null;
      principalMinor: MinorAmount;
      interestRateBps?: Bps;
      currencyCode?: CurrencyCode;
      startDate: IsoDateString;
      endDate?: IsoDateString | null;
      repaymentFrequency: Loan['repaymentFrequency'];
      reminderEnabled?: boolean;
      notes?: string | null;
      recordDisbursementTransaction?: boolean;
      disbursementCategoryId?: UUID | null;
    };
    installments: Array<{
      installmentNumber: number;
      dueDate: IsoDateString;
      scheduledPrincipalMinor: MinorAmount;
      scheduledInterestMinor: MinorAmount;
      scheduledTotalMinor: MinorAmount;
    }>;
  }): Promise<{ loan: Loan; installments: LoanInstallment[]; disbursementTransaction?: Transaction }>;
  createLoan(input: {
    direction: LoanDirection;
    counterpartyName: string;
    title: string;
    linkedAccountId?: UUID | null;
    principalMinor: MinorAmount;
    interestRateBps?: Bps;
    currencyCode?: CurrencyCode;
    startDate: IsoDateString;
    firstDueDate?: IsoDateString;
    repaymentFrequency: Loan['repaymentFrequency'];
    totalInstallments?: number;
    scheduleMethod?: LoanScheduleMethod;
    reminderEnabled?: boolean;
    notes?: string | null;
    recordDisbursementTransaction?: boolean;
    disbursementCategoryId?: UUID | null;
  }): Promise<{ loan: Loan; installments: LoanInstallment[]; disbursementTransaction?: Transaction }>;
  updateLoan(
    id: UUID,
    patch: Partial<
      Pick<Loan, 'title' | 'counterpartyName' | 'linkedAccountId' | 'status' | 'reminderEnabled' | 'notes'>
    >,
  ): Promise<Loan>;
  settleLoanEarly(id: UUID): Promise<Loan | null>;
  recordInstallmentPayment(input: {
    installmentId: UUID;
    accountId: UUID;
    categoryId?: UUID;
    amountMinor: MinorAmount;
    principalPortionMinor?: MinorAmount;
    paymentDate: IsoDateString;
    notes?: string | null;
  }): Promise<{ loan: Loan; installment: LoanInstallment; transaction: Transaction }>;
  listInstallments(loanId: UUID): Promise<LoanInstallment[]>;
  refreshOverdueStatuses(todayLocalDate: IsoDateString): Promise<number>;
  softDeleteLoan(id: UUID): Promise<void>;
  getDebtPositionSummary(currencyCode: CurrencyCode): Promise<DebtPositionSummary>;
}

export interface AppSettings extends SyncMetadata {
  id: UUID;
  primaryCurrency: CurrencyCode;
  themePreference: ThemePreference;
  monthStartDay: number;
  notificationsEnabled: boolean;
  defaultReminderHour: number;
  defaultReminderMinute: number;
  biometricLockEnabled: boolean;
  aiInsightsOptIn: boolean;
}

export interface ISettingsRepository {
  getSettings(): Promise<AppSettings>;
  updateSettings(
    patch: Partial<
      Pick<
        AppSettings,
        | 'primaryCurrency'
        | 'themePreference'
        | 'monthStartDay'
        | 'notificationsEnabled'
        | 'defaultReminderHour'
        | 'defaultReminderMinute'
        | 'biometricLockEnabled'
        | 'aiInsightsOptIn'
      >
    >,
  ): Promise<AppSettings>;
}