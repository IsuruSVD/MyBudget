import { create } from 'zustand';
import {
  accountRepository,
  analyticsRepository,
  budgetRepository,
  categoryRepository,
  forecastSnapshotRepository,
  loanRepository,
  recurringRepository,
  savingsGoalRepository,
  settingsRepository,
  transactionRepository,
  type BudgetUtilizationSummary,
  type UpcomingRecurringItem,
} from '@/db';
import {
  cancelLoanNotificationsAsync,
  cancelOccurrenceNotificationAsync,
  scheduleLoanInstallmentRemindersAsync,
  scheduleRecurringOccurrenceNotificationAsync,
  type NotificationPermissionState,
} from '@/services/notifications';
import {
  createForecastService,
  type DashboardForecastCardDTO,
  type ForecastHorizonMonths,
  type ForecastResult,
} from '@/services';
import type {
  Account,
  AccountBalanceTotals,
  AccountType,
  AppSettings,
  BudgetWithUtilization,
  Category,
  CategoryKind,
  CurrencyCode,
  DebtPositionSummary,
  IsoDateString,
  Loan,
  LoanInstallment,
  Micros,
  MinorAmount,
  MonthKey,
  RecurringOccurrence,
  RecurringRule,
  SavingsContribution,
  SavingsGoal,
  ThemePreference,
  Transaction,
  UUID,
} from '@/types';
import { addDaysToIsoDate, currentMonthKey, todayIsoDate } from '@/utils';

export interface AppRuntimeState {
  settings: AppSettings | null;
  themePreference: ThemePreference;
  primaryCurrency: CurrencyCode;
  showDecimals: boolean;
  balancesMasked: boolean;

  isDbReady: boolean;
  dbError: string | null;
  appliedMigrationVersion: number;
  notificationPermission: NotificationPermissionState;

  isHydrating: boolean;
  dataError: string | null;
  accounts: Account[];
  balanceTotals: AccountBalanceTotals | null;
  categories: Category[];
  recentTransactions: Transaction[];

  budgetMonth: MonthKey;
  budgets: BudgetWithUtilization[];
  budgetSummary: BudgetUtilizationSummary | null;

  recurringRules: RecurringRule[];
  upcomingOccurrences: UpcomingRecurringItem[];

  savingsGoals: SavingsGoal[];

  loans: Loan[];
  debtSummary: DebtPositionSummary | null;

  forecastHorizon: ForecastHorizonMonths;
  dashboardForecastCard: DashboardForecastCardDTO | null;
  dashboardForecastResult: ForecastResult | null;
  activeForecast: ForecastResult | null;
  isForecastLoading: boolean;

  setThemePreference: (preference: ThemePreference) => void;
  setPrimaryCurrency: (currency: CurrencyCode) => void;
  setShowDecimals: (show: boolean) => void;
  toggleBalancesMasked: () => void;
  setDbStatus: (status: {
    isDbReady: boolean;
    appliedMigrationVersion: number;
    dbError?: string | null;
  }) => void;
  setNotificationPermission: (permission: NotificationPermissionState) => void;
  setBudgetMonth: (month: MonthKey) => void;

  hydrateAppData: () => Promise<void>;
  updateAppSettings: (
    patch: Parameters<typeof settingsRepository.updateSettings>[0],
  ) => Promise<AppSettings>;

  refreshAccounts: () => Promise<Account[]>;
  createAccount: (input: {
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
  }) => Promise<Account>;
  updateAccount: (
    id: UUID,
    patch: Parameters<typeof accountRepository.update>[1],
  ) => Promise<Account>;
  archiveAccount: (id: UUID, isArchived: boolean) => Promise<Account>;
  deleteAccount: (id: UUID) => Promise<void>;

  refreshCategories: () => Promise<Category[]>;
  createCategory: (input: {
    name: string;
    kind: CategoryKind;
    parentCategoryId?: UUID | null;
    iconName: string;
    colorToken: string;
    sortOrder?: number;
  }) => Promise<Category>;
  updateCategory: (
    id: UUID,
    patch: Parameters<typeof categoryRepository.update>[1],
  ) => Promise<Category>;
  archiveCategory: (id: UUID, isArchived: boolean) => Promise<Category>;
  deleteCategory: (id: UUID) => Promise<void>;

  refreshRecentTransactions: () => Promise<Transaction[]>;
  createIncomeOrExpense: (input: {
    type: 'income' | 'expense';
    accountId: UUID;
    categoryId: UUID;
    amountMinor: MinorAmount;
    transactionDate: IsoDateString;
    title: string;
    notes?: string | null;
    sourceName?: string | null;
    receiptUri?: string | null;
    receiptMimeType?: string | null;
  }) => Promise<Transaction>;
  updateIncomeOrExpense: (
    id: UUID,
    patch: Parameters<typeof transactionRepository.updateIncomeOrExpense>[1],
  ) => Promise<Transaction>;
  createInternalTransfer: (input: {
    fromAccountId: UUID;
    toAccountId: UUID;
    amountMinor: MinorAmount;
    destinationAmountMinor?: MinorAmount;
    fxRateMicros?: Micros;
    transactionDate: IsoDateString;
    title?: string;
    notes?: string | null;
  }) => Promise<{
    transferGroupId: UUID;
    debitLeg: Transaction;
    creditLeg: Transaction;
  }>;
  deleteTransaction: (id: UUID) => Promise<void>;

  refreshBudgets: (monthKey?: MonthKey) => Promise<BudgetUtilizationSummary>;
  upsertBudget: (input: Parameters<typeof budgetRepository.upsertMonthlyBudget>[0]) => Promise<BudgetWithUtilization>;
  deleteBudget: (id: UUID) => Promise<void>;

  refreshRecurring: () => Promise<{
    rules: RecurringRule[];
    upcoming: UpcomingRecurringItem[];
  }>;
  runStartupRecurringSweep: () => Promise<void>;
  syncRecurringNotifications: (options?: { forceResync?: boolean }) => Promise<void>;
  createRecurringRule: (
    input: Parameters<typeof recurringRepository.createRule>[0],
  ) => Promise<RecurringRule>;
  updateRecurringRule: (
    id: UUID,
    patch: Parameters<typeof recurringRepository.updateRule>[1],
  ) => Promise<RecurringRule>;
  toggleRecurringRuleActive: (id: UUID, isActive: boolean) => Promise<RecurringRule>;
  deleteRecurringRule: (id: UUID) => Promise<void>;
  markOccurrencePaid: (input: {
    occurrenceId: UUID;
    paidAmountMinor?: MinorAmount;
    paidDate?: IsoDateString;
    accountId?: UUID;
    notes?: string | null;
  }) => Promise<{ occurrence: RecurringOccurrence; transaction: Transaction }>;
  skipOccurrence: (occurrenceId: UUID, notes?: string | null) => Promise<RecurringOccurrence>;
  snoozeOccurrence: (occurrenceId: UUID, snoozeUntilDate: IsoDateString) => Promise<RecurringOccurrence>;

  refreshSavingsGoals: () => Promise<SavingsGoal[]>;
  createGoal: (input: Parameters<typeof savingsGoalRepository.createGoal>[0]) => Promise<SavingsGoal>;
  updateGoal: (
    id: UUID,
    patch: Parameters<typeof savingsGoalRepository.updateGoal>[1],
  ) => Promise<SavingsGoal>;
  recordGoalContribution: (
    input: Parameters<typeof savingsGoalRepository.recordContribution>[0],
  ) => Promise<{ goal: SavingsGoal; contribution: SavingsContribution }>;
  softDeleteGoal: (id: UUID) => Promise<void>;

  refreshForecasts: (options?: {
    horizonMonths?: ForecastHorizonMonths;
    forceRefresh?: boolean;
  }) => Promise<{
    card: DashboardForecastCardDTO;
    dashboardForecast: ForecastResult;
    forecast: ForecastResult;
  }>;
  invalidateForecasts: () => Promise<void>;

  refreshLoans: () => Promise<{ loans: Loan[]; debtSummary: DebtPositionSummary }>;
  refreshOverdueStatuses: () => Promise<number>;
  createLoan: (
    input: Parameters<typeof loanRepository.createLoan>[0],
  ) => Promise<{ loan: Loan; installments: LoanInstallment[]; disbursementTransaction?: Transaction }>;
  updateLoan: (
    id: UUID,
    patch: Parameters<typeof loanRepository.updateLoan>[1],
  ) => Promise<Loan>;
  settleLoanEarly: (id: UUID) => Promise<Loan | null>;
  recordInstallmentPayment: (
    input: Parameters<typeof loanRepository.recordInstallmentPayment>[0],
  ) => Promise<{ loan: Loan; installment: LoanInstallment; transaction: Transaction }>;
  softDeleteLoan: (id: UUID) => Promise<void>;
  syncLoanNotifications: (loanId?: UUID) => Promise<void>;
}

const forecastService = createForecastService({
  analyticsRepo: analyticsRepository,
  snapshotRepo: forecastSnapshotRepository,
});

let latestForecastRequestId = 0;

export const useAppStore = create<AppRuntimeState>((set, get) => ({
  settings: null,
  themePreference: 'system',
  primaryCurrency: 'LKR',
  showDecimals: true,
  balancesMasked: false,

  isDbReady: false,
  dbError: null,
  appliedMigrationVersion: 0,
  notificationPermission: 'undetermined',

  isHydrating: false,
  dataError: null,
  accounts: [],
  balanceTotals: null,
  categories: [],
  recentTransactions: [],

  budgetMonth: currentMonthKey(),
  budgets: [],
  budgetSummary: null,

  recurringRules: [],
  upcomingOccurrences: [],

  savingsGoals: [],

  loans: [],
  debtSummary: null,

  forecastHorizon: 1,
  dashboardForecastCard: null,
  dashboardForecastResult: null,
  activeForecast: null,
  isForecastLoading: false,

  setThemePreference: (themePreference) => set({ themePreference }),
  setPrimaryCurrency: (primaryCurrency) => set({ primaryCurrency }),
  setShowDecimals: (showDecimals) => set({ showDecimals }),
  toggleBalancesMasked: () => {
    set((state) => ({ balancesMasked: !state.balancesMasked }));
    if (get().isDbReady) {
      void get().syncRecurringNotifications({ forceResync: true }).catch(() => {});
      void get().syncLoanNotifications().catch(() => {});
    }
  },
  setDbStatus: ({ isDbReady, appliedMigrationVersion, dbError = null }) =>
    set({ isDbReady, appliedMigrationVersion, dbError }),
  setNotificationPermission: (notificationPermission) => set({ notificationPermission }),
  setBudgetMonth: (budgetMonth) => set({ budgetMonth }),

  hydrateAppData: async () => {
    set({ isHydrating: true, dataError: null });
    try {
      const settings = await settingsRepository.getSettings();
      const month = get().budgetMonth;
      const today = todayIsoDate();
      const fromDate = addDaysToIsoDate(today, -365);
      const toDate = addDaysToIsoDate(today, 45);

      await loanRepository.refreshOverdueStatuses(today).catch(() => 0);

      const [
        accounts,
        balanceTotals,
        categories,
        recentTransactions,
        budgetSummary,
        recurringRules,
        upcomingOccurrences,
        savingsGoals,
        loans,
        debtSummary,
      ] = await Promise.all([
        accountRepository.list({ includeArchived: true }),
        accountRepository.getBalanceTotals(settings.primaryCurrency),
        categoryRepository.list({ includeArchived: true }),
        transactionRepository.list({ limit: 50 }),
        budgetRepository.getBudgetUtilizationSummary(month, settings.primaryCurrency),
        recurringRepository.listRules(),
        recurringRepository.getUpcomingCalendar({ fromDate, toDate }),
        savingsGoalRepository.listGoals(),
        loanRepository.listLoans(),
        loanRepository.getDebtPositionSummary(settings.primaryCurrency),
      ]);

      const budgets = [
        ...(budgetSummary.overallBudget ? [budgetSummary.overallBudget] : []),
        ...budgetSummary.categoryBudgets,
      ];

      set({
        settings,
        themePreference: settings.themePreference,
        primaryCurrency: settings.primaryCurrency,
        accounts,
        balanceTotals,
        categories,
        recentTransactions,
        budgets,
        budgetSummary,
        recurringRules,
        upcomingOccurrences,
        savingsGoals,
        loans,
        debtSummary,
        isHydrating: false,
        dataError: null,
      });
      await Promise.all([
        get().refreshForecasts({ forceRefresh: false }).catch(() => {}),
        get().syncLoanNotifications().catch(() => {}),
      ]);
    } catch (err) {
      set({
        isHydrating: false,
        dataError: err instanceof Error ? err.message : 'Failed to load financial data.',
      });
      throw err;
    }
  },

  updateAppSettings: async (patch) => {
    const updated = await settingsRepository.updateSettings(patch);
    const balanceTotals = await accountRepository.getBalanceTotals(updated.primaryCurrency);
    set({
      settings: updated,
      themePreference: updated.themePreference,
      primaryCurrency: updated.primaryCurrency,
      balanceTotals,
    });
    if (patch.primaryCurrency !== undefined) {
      await Promise.all([
        get().refreshAccounts(),
        get().refreshBudgets(),
        get().refreshLoans(),
      ]);
      await get().invalidateForecasts();
    }
    if (
      patch.notificationsEnabled !== undefined ||
      patch.defaultReminderHour !== undefined ||
      patch.defaultReminderMinute !== undefined
    ) {
      await Promise.all([
        get().syncRecurringNotifications({ forceResync: true }),
        get().syncLoanNotifications(),
      ]);
    }
    return updated;
  },

  refreshAccounts: async () => {
    const currency = get().primaryCurrency;
    const [accounts, balanceTotals] = await Promise.all([
      accountRepository.list({ includeArchived: true }),
      accountRepository.getBalanceTotals(currency),
    ]);
    set({ accounts, balanceTotals });
    return accounts;
  },

  createAccount: async (input) => {
    const created = await accountRepository.create({
      ...input,
      currencyCode: input.currencyCode ?? get().primaryCurrency,
    });
    await get().refreshAccounts();
    void get().invalidateForecasts();
    return created;
  },

  updateAccount: async (id, patch) => {
    const updated = await accountRepository.update(id, patch);
    await get().refreshAccounts();
    void get().invalidateForecasts();
    return updated;
  },

  archiveAccount: async (id, isArchived) => {
    const updated = await accountRepository.update(id, { isArchived });
    await get().refreshAccounts();
    void get().invalidateForecasts();
    return updated;
  },

  deleteAccount: async (id) => {
    await accountRepository.softDelete(id);
    await get().refreshAccounts();
    void get().invalidateForecasts();
  },

  refreshCategories: async () => {
    const categories = await categoryRepository.list({ includeArchived: true });
    set({ categories });
    return categories;
  },

  createCategory: async (input) => {
    const created = await categoryRepository.create(input);
    await get().refreshCategories();
    return created;
  },

  updateCategory: async (id, patch) => {
    const updated = await categoryRepository.update(id, patch);
    await get().refreshCategories();
    return updated;
  },

  archiveCategory: async (id, isArchived) => {
    const updated = await categoryRepository.update(id, { isArchived });
    await get().refreshCategories();
    return updated;
  },

  deleteCategory: async (id) => {
    await categoryRepository.softDelete(id);
    await get().refreshCategories();
  },

  refreshRecentTransactions: async () => {
    const recentTransactions = await transactionRepository.list({ limit: 50 });
    set({ recentTransactions });
    return recentTransactions;
  },

  createIncomeOrExpense: async (input) => {
    const created = await transactionRepository.createIncomeOrExpense(input);
    await Promise.all([
      get().refreshAccounts(),
      get().refreshRecentTransactions(),
      get().refreshBudgets(),
    ]);
    void get().invalidateForecasts();
    return created;
  },

  updateIncomeOrExpense: async (id, patch) => {
    const updated = await transactionRepository.updateIncomeOrExpense(id, patch);
    await Promise.all([
      get().refreshAccounts(),
      get().refreshRecentTransactions(),
      get().refreshBudgets(),
    ]);
    void get().invalidateForecasts();
    return updated;
  },

  createInternalTransfer: async (input) => {
    const result = await transactionRepository.createInternalTransfer(input);
    await Promise.all([get().refreshAccounts(), get().refreshRecentTransactions()]);
    void get().invalidateForecasts();
    return result;
  },

  deleteTransaction: async (id) => {
    await transactionRepository.softDelete(id);
    await Promise.all([
      get().refreshAccounts(),
      get().refreshRecentTransactions(),
      get().refreshBudgets(),
    ]);
    void get().invalidateForecasts();
  },

  refreshBudgets: async (monthKey) => {
    const targetMonth = monthKey ?? get().budgetMonth;
    const currency = get().primaryCurrency;
    const summary = await budgetRepository.getBudgetUtilizationSummary(targetMonth, currency);
    const budgets = [
      ...(summary.overallBudget ? [summary.overallBudget] : []),
      ...summary.categoryBudgets,
    ];
    set({ budgetMonth: targetMonth, budgetSummary: summary, budgets });
    return summary;
  },

  upsertBudget: async (input) => {
    const saved = await budgetRepository.upsertMonthlyBudget(input);
    await get().refreshBudgets(input.budgetMonth);
    void get().invalidateForecasts();
    return saved;
  },

  deleteBudget: async (id) => {
    await budgetRepository.softDelete(id);
    await get().refreshBudgets();
    void get().invalidateForecasts();
  },

  refreshRecurring: async () => {
    const today = todayIsoDate();
    const fromDate = addDaysToIsoDate(today, -365);
    const toDate = addDaysToIsoDate(today, 45);
    const [rules, upcoming] = await Promise.all([
      recurringRepository.listRules(),
      recurringRepository.getUpcomingCalendar({ fromDate, toDate }),
    ]);
    set({ recurringRules: rules, upcomingOccurrences: upcoming });
    return { rules, upcoming };
  },

  syncRecurringNotifications: async (options) => {
    const forceResync = options?.forceResync ?? false;
    const { settings, balancesMasked, recurringRules, upcomingOccurrences, accounts } = get();
    const notificationsEnabled = settings?.notificationsEnabled ?? true;
    const ruleMap = new Map(recurringRules.map((r) => [r.id, r]));
    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    let didMutateIds = false;

    for (const item of upcomingOccurrences.slice(0, 20)) {
      const rule = ruleMap.get(item.occurrence.recurringRuleId);
      if (!rule) continue;

      if (!notificationsEnabled || !rule.isActive || !rule.reminderEnabled) {
        if (item.occurrence.notificationId) {
          await cancelOccurrenceNotificationAsync(item.occurrence.notificationId);
          await recurringRepository.setOccurrenceNotificationId(item.occurrence.id, null);
          didMutateIds = true;
        }
        continue;
      }

      if (forceResync && item.occurrence.notificationId) {
        await cancelOccurrenceNotificationAsync(item.occurrence.notificationId);
        await recurringRepository.setOccurrenceNotificationId(item.occurrence.id, null);
        didMutateIds = true;
      }

      if (forceResync || !item.occurrence.notificationId) {
        const accountName = accountMap.get(rule.accountId)?.name ?? 'Account';
        const scheduledId = await scheduleRecurringOccurrenceNotificationAsync({
          rule,
          occurrence: item.occurrence,
          accountName,
          privacyMaskEnabled: balancesMasked,
          notificationsEnabled,
        });
        if (scheduledId) {
          await recurringRepository.setOccurrenceNotificationId(item.occurrence.id, scheduledId);
          didMutateIds = true;
        }
      }
    }

    if (didMutateIds) {
      await get().refreshRecurring();
    }
  },

  runStartupRecurringSweep: async () => {
    const today = todayIsoDate();
    const horizon = addDaysToIsoDate(today, 60);
    await recurringRepository.ensureOccurrencesUpTo(horizon);
    const sweepResult = await recurringRepository.processAutoRecordSweep(today);
    await Promise.all([
      get().refreshAccounts(),
      get().refreshRecentTransactions(),
      get().refreshBudgets(),
      get().refreshRecurring(),
    ]);
    for (const occ of sweepResult.postedOccurrences) {
      await cancelOccurrenceNotificationAsync(occ.notificationId);
    }
    await get().syncRecurringNotifications();
    void get().invalidateForecasts();
  },

  createRecurringRule: async (input) => {
    const created = await recurringRepository.createRule(input);
    await get().runStartupRecurringSweep();
    return created;
  },

  updateRecurringRule: async (id, patch) => {
    const existingUpcoming = get().upcomingOccurrences.filter(
      (item) => item.occurrence.recurringRuleId === id,
    );
    for (const item of existingUpcoming) {
      if (item.occurrence.notificationId) {
        await cancelOccurrenceNotificationAsync(item.occurrence.notificationId);
        await recurringRepository.setOccurrenceNotificationId(item.occurrence.id, null);
      }
    }
    const updated = await recurringRepository.updateRule(id, patch);
    await get().runStartupRecurringSweep();
    return updated;
  },

  toggleRecurringRuleActive: async (id, isActive) => {
    if (!isActive) {
      const existingUpcoming = get().upcomingOccurrences.filter(
        (item) => item.occurrence.recurringRuleId === id,
      );
      for (const item of existingUpcoming) {
        if (item.occurrence.notificationId) {
          await cancelOccurrenceNotificationAsync(item.occurrence.notificationId);
          await recurringRepository.setOccurrenceNotificationId(item.occurrence.id, null);
        }
      }
    }
    const updated = await recurringRepository.toggleRuleActive(id, isActive);
    await get().runStartupRecurringSweep();
    return updated;
  },

  deleteRecurringRule: async (id) => {
    const existingUpcoming = get().upcomingOccurrences.filter(
      (item) => item.occurrence.recurringRuleId === id,
    );
    for (const item of existingUpcoming) {
      if (item.occurrence.notificationId) {
        await cancelOccurrenceNotificationAsync(item.occurrence.notificationId);
      }
    }
    await recurringRepository.softDeleteRule(id);
    await get().refreshRecurring();
    void get().invalidateForecasts();
  },

  markOccurrencePaid: async (input) => {
    const target = get().upcomingOccurrences.find((i) => i.occurrence.id === input.occurrenceId);
    if (target?.occurrence.notificationId) {
      await cancelOccurrenceNotificationAsync(target.occurrence.notificationId);
    }
    const result = await recurringRepository.markOccurrencePaid(input);
    await recurringRepository.ensureOccurrencesUpTo(addDaysToIsoDate(todayIsoDate(), 60));
    await Promise.all([
      get().refreshAccounts(),
      get().refreshRecentTransactions(),
      get().refreshBudgets(),
      get().refreshRecurring(),
    ]);
    await get().syncRecurringNotifications();
    void get().invalidateForecasts();
    return result;
  },

  skipOccurrence: async (occurrenceId, notes) => {
    const target = get().upcomingOccurrences.find((i) => i.occurrence.id === occurrenceId);
    if (target?.occurrence.notificationId) {
      await cancelOccurrenceNotificationAsync(target.occurrence.notificationId);
    }
    const updated = await recurringRepository.skipOccurrence(occurrenceId, notes);
    await recurringRepository.ensureOccurrencesUpTo(addDaysToIsoDate(todayIsoDate(), 60));
    await get().refreshRecurring();
    await get().syncRecurringNotifications();
    void get().invalidateForecasts();
    return updated;
  },

  snoozeOccurrence: async (occurrenceId, snoozeUntilDate) => {
    const target = get().upcomingOccurrences.find((i) => i.occurrence.id === occurrenceId);
    if (target?.occurrence.notificationId) {
      await cancelOccurrenceNotificationAsync(target.occurrence.notificationId);
      await recurringRepository.setOccurrenceNotificationId(occurrenceId, null);
    }
    const updated = await recurringRepository.snoozeOccurrence(occurrenceId, snoozeUntilDate);
    await get().refreshRecurring();
    await get().syncRecurringNotifications();
    void get().invalidateForecasts();
    return updated;
  },

  refreshSavingsGoals: async () => {
    const savingsGoals = await savingsGoalRepository.listGoals();
    set({ savingsGoals });
    return savingsGoals;
  },

  createGoal: async (input) => {
    const created = await savingsGoalRepository.createGoal({
      ...input,
      currencyCode: input.currencyCode ?? get().primaryCurrency,
    });
    await get().refreshSavingsGoals();
    void get().invalidateForecasts();
    return created;
  },

  updateGoal: async (id, patch) => {
    const updated = await savingsGoalRepository.updateGoal(id, patch);
    await get().refreshSavingsGoals();
    void get().invalidateForecasts();
    return updated;
  },

  recordGoalContribution: async (input) => {
    const result = await savingsGoalRepository.recordContribution(input);
    if (input.transferFundsBetweenAccounts) {
      await Promise.all([
        get().refreshSavingsGoals(),
        get().refreshAccounts(),
        get().refreshRecentTransactions(),
      ]);
    } else {
      await get().refreshSavingsGoals();
    }
    void get().invalidateForecasts();
    return result;
  },

  softDeleteGoal: async (id) => {
    await savingsGoalRepository.softDeleteGoal(id);
    await get().refreshSavingsGoals();
    void get().invalidateForecasts();
  },

  refreshForecasts: async (options) => {
    const requestId = ++latestForecastRequestId;
    const horizon = options?.horizonMonths ?? get().forecastHorizon;
    const forceRefresh = options?.forceRefresh ?? false;
    const currencyCode = get().primaryCurrency;
    set({ isForecastLoading: true, forecastHorizon: horizon });
    try {
      const dashboard = await forecastService.getDashboardForecastCard({
        currencyCode,
        forceRefresh,
      });
      const horizonResponse =
        horizon === 1
          ? { forecast: dashboard.forecast }
          : await forecastService.getOrGenerateForecast({
              currencyCode,
              horizonMonths: horizon,
              forceRefresh,
            });
      if (requestId === latestForecastRequestId && get().forecastHorizon === horizon) {
        set({
          dashboardForecastCard: dashboard.card,
          dashboardForecastResult: dashboard.forecast,
          activeForecast: horizonResponse.forecast,
          isForecastLoading: false,
        });
      }
      return {
        card: dashboard.card,
        dashboardForecast: dashboard.forecast,
        forecast: horizonResponse.forecast,
      };
    } catch (err) {
      if (requestId === latestForecastRequestId) {
        set({ isForecastLoading: false });
      }
      throw err;
    }
  },

  invalidateForecasts: async () => {
    try {
      await forecastSnapshotRepository.invalidateStaleSnapshots();
      if (get().isDbReady) {
        await get().refreshForecasts({ forceRefresh: true });
      }
    } catch {
      // Forecast invalidation errors must not interrupt transaction/goal mutations.
    }
  },

  refreshLoans: async () => {
    const currency = get().primaryCurrency;
    const [loans, debtSummary] = await Promise.all([
      loanRepository.listLoans(),
      loanRepository.getDebtPositionSummary(currency),
    ]);
    set({ loans, debtSummary });
    return { loans, debtSummary };
  },

  refreshOverdueStatuses: async () => {
    const count = await loanRepository.refreshOverdueStatuses(todayIsoDate());
    await get().refreshLoans();
    return count;
  },

  createLoan: async (input) => {
    const created = await loanRepository.createLoan({
      ...input,
      currencyCode: input.currencyCode ?? get().primaryCurrency,
    });
    if (input.recordDisbursementTransaction) {
      await Promise.all([
        get().refreshLoans(),
        get().refreshAccounts(),
        get().refreshRecentTransactions(),
      ]);
    } else {
      await get().refreshLoans();
    }
    void get().syncLoanNotifications(created.loan.id);
    void get().invalidateForecasts();
    return created;
  },

  updateLoan: async (id, patch) => {
    const updated = await loanRepository.updateLoan(id, patch);
    await get().refreshLoans();
    void get().syncLoanNotifications(updated.id);
    void get().invalidateForecasts();
    return updated;
  },

  settleLoanEarly: async (id) => {
    const settled = await loanRepository.settleLoanEarly(id);
    await get().refreshLoans();
    void get().syncLoanNotifications(id);
    void get().invalidateForecasts();
    return settled;
  },

  recordInstallmentPayment: async (input) => {
    const result = await loanRepository.recordInstallmentPayment(input);
    await Promise.all([
      get().refreshLoans(),
      get().refreshAccounts(),
      get().refreshRecentTransactions(),
      get().refreshBudgets(),
    ]);
    void get().syncLoanNotifications(result.loan.id);
    void get().invalidateForecasts();
    return result;
  },

  softDeleteLoan: async (id) => {
    await cancelLoanNotificationsAsync(id);
    await loanRepository.softDeleteLoan(id);
    await get().refreshLoans();
    void get().invalidateForecasts();
  },

  syncLoanNotifications: async (loanId) => {
    const { loans, settings, balancesMasked } = get();
    const notificationsEnabled = settings?.notificationsEnabled ?? true;
    const reminderHour = settings?.defaultReminderHour ?? 9;
    const reminderMinute = settings?.defaultReminderMinute ?? 0;

    const targetLoans = loanId ? loans.filter((l) => l.id === loanId) : loans;
    for (const loan of targetLoans) {
      if (!notificationsEnabled || !loan.reminderEnabled || loan.status !== 'active') {
        await cancelLoanNotificationsAsync(loan.id);
        continue;
      }
      const installments = await loanRepository.listInstallments(loan.id);
      await scheduleLoanInstallmentRemindersAsync({
        loan,
        installments,
        privacyMaskEnabled: balancesMasked,
        notificationsEnabled,
        reminderHour,
        reminderMinute,
      });
    }
  },
}));