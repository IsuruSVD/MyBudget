import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  CashflowChartCard,
  ForecastAssumptionsSheet,
  MarkPaidSheet,
  MonthJumpSheet,
  PrimaryButton,
  SavingsOverviewCard,
  SecondaryButton,
  SkipConfirmationSheet,
  SnoozeSheet,
  getConfidenceBadgeStyle,
  getOccurrenceBadgeStyle,
  resolveCategoryIconName,
} from '@/components';
import { transactionRepository, type UpcomingRecurringItem } from '@/db';
import type { ChartSeriesDatum } from '@/services/charts';
import { useAppStore } from '@/store';
import { getCategoryDisplayColor, getSelectedChipTextColor, useTheme } from '@/theme';
import type { MonthlyPeriodBucket, PeriodTotalsSummary, Transaction } from '@/types';
import {
  addDaysToIsoDate,
  addMinor,
  formatDisplayDate,
  formatMinorAmount,
  formatMonthLabel,
  getMonthDateRange,
  todayIsoDate,
} from '@/utils';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export default function DashboardScreen() {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const router = useRouter();
  const { width } = useWindowDimensions();

  const accounts = useAppStore((s) => s.accounts);
  const categories = useAppStore((s) => s.categories);
  const balanceTotals = useAppStore((s) => s.balanceTotals);
  const recentTransactions = useAppStore((s) => s.recentTransactions);
  const upcomingOccurrences = useAppStore((s) => s.upcomingOccurrences);
  const savingsGoals = useAppStore((s) => s.savingsGoals);
  const dashboardForecastCard = useAppStore((s) => s.dashboardForecastCard);
  const dashboardForecastResult = useAppStore((s) => s.dashboardForecastResult);
  const markOccurrencePaid = useAppStore((s) => s.markOccurrencePaid);
  const skipOccurrence = useAppStore((s) => s.skipOccurrence);
  const snoozeOccurrence = useAppStore((s) => s.snoozeOccurrence);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const toggleBalancesMasked = useAppStore((s) => s.toggleBalancesMasked);
  const isDbReady = useAppStore((s) => s.isDbReady);
  const dbError = useAppStore((s) => s.dbError);
  const dataError = useAppStore((s) => s.dataError);
  const hydrateAppData = useAppStore((s) => s.hydrateAppData);

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [monthJumpOpen, setMonthJumpOpen] = useState(false);
  const [payingBill, setPayingBill] = useState<UpcomingRecurringItem | null>(null);
  const [snoozingBill, setSnoozingBill] = useState<UpcomingRecurringItem | null>(null);
  const [skippingBill, setSkippingBill] = useState<UpcomingRecurringItem | null>(null);
  const [assumptionsOpen, setAssumptionsOpen] = useState(false);

  const [periodSummary, setPeriodSummary] = useState<PeriodTotalsSummary | null>(null);
  const [cashflowSeries, setCashflowSeries] = useState<ChartSeriesDatum[]>([]);
  const [monthRecentTx, setMonthRecentTx] = useState<Transaction[]>([]);
  const [queryError, setQueryError] = useState<string | null>(null);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.deletedAt === null),
    [accounts],
  );
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const isCurrentCalendarMonth = selectedYear === currentYear && selectedMonth === currentMonth;
  const selectedMonthKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  const horizontalGutter = width >= 391 ? tokens.spacing.xl : tokens.spacing.lg;
  const kpiGap = width < 380 ? 10 : 12;
  const upcomingCardWidth = width >= 412 ? 288 : 268;
  const upcoming14DayItems = useMemo(() => {
    const fourteenDaysAhead = addDaysToIsoDate(todayIsoDate(), 14);
    return upcomingOccurrences.filter(
      (item) => item.occurrence.effectiveDueDate <= fourteenDaysAhead,
    );
  }, [upcomingOccurrences]);

  const pending14DayTotalMinor = useMemo(
    () =>
      upcoming14DayItems
        .filter((item) => item.type === 'expense')
        .reduce((sum, item) => addMinor(sum, item.occurrence.expectedAmountMinor), 0),
    [upcoming14DayItems],
  );

  const loadDashboardMetrics = useCallback(async () => {
    if (!isDbReady) return;
    try {
      setQueryError(null);
      const { fromDate, toDate } = getMonthDateRange(selectedYear, selectedMonth);

      // Build trailing 6-month window ending at (selectedYear, selectedMonth)
      const trailingMonths: Array<{ year: number; month: number; monthKey: string; label: string }> = [];
      for (let offset = 5; offset >= 0; offset -= 1) {
        const d = new Date(selectedYear, selectedMonth - 1 - offset, 1);
        const y = d.getFullYear();
        const m = d.getMonth() + 1;
        trailingMonths.push({
          year: y,
          month: m,
          monthKey: `${y}-${String(m).padStart(2, '0')}`,
          label: SHORT_MONTHS[m - 1] ?? String(m),
        });
      }

      const uniqueYears = Array.from(new Set(trailingMonths.map((item) => item.year)));
      const [totals, monthTx, ...yearlySummaries] = await Promise.all([
        transactionRepository.getPeriodTotals({
          fromDate,
          toDate,
          currencyCode: primaryCurrency,
        }),
        transactionRepository.list({
          currencyCode: primaryCurrency,
          fromDate,
          toDate,
          limit: 5,
        }),
        ...uniqueYears.map((y) =>
          transactionRepository.getMonthlySummary({ year: y, currencyCode: primaryCurrency }),
        ),
      ]);

      const bucketMap = new Map<string, MonthlyPeriodBucket>();
      for (const yearRows of yearlySummaries) {
        for (const bucket of yearRows) {
          bucketMap.set(bucket.month, bucket);
        }
      }

      setPeriodSummary(totals);
      setMonthRecentTx(monthTx);
      setCashflowSeries(
        trailingMonths.map((item, index) => {
          const b = bucketMap.get(item.monthKey);
          return {
            index,
            label: item.label,
            monthKey: item.monthKey,
            incomeMinor: b?.totalIncomeMinor ?? 0,
            expenseMinor: b?.totalExpenseMinor ?? 0,
          };
        }),
      );
    } catch (err) {
      setQueryError(err instanceof Error ? err.message : 'Failed to load financial summary.');
    }
  }, [isDbReady, selectedYear, selectedMonth, primaryCurrency]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadDashboardMetrics();
    });
    return () => {
      active = false;
    };
  }, [loadDashboardMetrics, recentTransactions, accounts]);

  const handleStepMonth = (delta: -1 | 1) => {
    if (delta === 1 && isCurrentCalendarMonth) return;
    const d = new Date(selectedYear, selectedMonth - 1 + delta, 1);
    setSelectedYear(d.getFullYear());
    setSelectedMonth(d.getMonth() + 1);
  };

  const handleRetry = async () => {
    setQueryError(null);
    try {
      await hydrateAppData();
      await loadDashboardMetrics();
    } catch {
      // Error state stays visible cleanly in card.
    }
  };

  const combinedError = dbError ?? dataError ?? queryError;
  const totalMinor = balanceTotals?.totalBalanceMinor ?? 0;
  const availableMinor = balanceTotals?.availableBalanceMinor ?? 0;
  const savingsMinor = balanceTotals?.savingsBalanceMinor ?? 0;
  const monthIncomeMinor = periodSummary?.totalIncomeMinor ?? 0;
  const monthExpenseMinor = periodSummary?.totalExpenseMinor ?? 0;

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.safeArea, { backgroundColor: tokens.colors.bgCanvas }]}
    >
      <View
        style={[
          styles.topBar,
          {
            paddingHorizontal: horizontalGutter,
            borderBottomColor: tokens.colors.borderSubtle,
          },
        ]}
      >
        <Text
          numberOfLines={1}
          style={[tokens.typography.heading2, { color: tokens.colors.textPrimary, flexShrink: 1 }]}
        >
          MyBudget
        </Text>

        <View style={styles.topBarActions}>
          <View
            style={[
              styles.monthPill,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Pressable
              accessibilityLabel="Previous month"
              onPress={() => handleStepMonth(-1)}
              hitSlop={4}
              style={styles.monthStepBtn}
            >
              <Ionicons name="chevron-back" size={18} color={tokens.colors.textPrimary} />
            </Pressable>

            <Pressable
              accessibilityLabel="Choose month"
              onPress={() => setMonthJumpOpen(true)}
              style={styles.monthLabelBtn}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                maxFontSizeMultiplier={1.35}
                style={[
                  tokens.typography.caption,
                  { color: tokens.colors.textPrimary, fontWeight: '600', flexShrink: 1 },
                ]}
              >
                {formatMonthLabel(selectedMonthKey)} ▾
              </Text>
            </Pressable>

            <Pressable
              accessibilityLabel="Next month"
              disabled={isCurrentCalendarMonth}
              onPress={() => handleStepMonth(1)}
              hitSlop={4}
              style={[styles.monthStepBtn, { opacity: isCurrentCalendarMonth ? 0.35 : 1 }]}
            >
              <Ionicons name="chevron-forward" size={18} color={tokens.colors.textPrimary} />
            </Pressable>
          </View>

          <Pressable
            accessibilityLabel="Open settings"
            onPress={() => router.push('/settings')}
            style={styles.settingsBtn}
          >
            <Ionicons name="settings-outline" size={22} color={tokens.colors.textPrimary} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: horizontalGutter,
          paddingTop: tokens.spacing.lg,
          paddingBottom: tokens.spacing.xxxl,
          gap: tokens.spacing.md,
        }}
        showsVerticalScrollIndicator={false}
      >
        {combinedError ? (
          <View
            style={[
              styles.errorCard,
              {
                backgroundColor: tokens.colors.expenseBg,
                borderColor: tokens.colors.expense,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
              },
            ]}
          >
            <View style={styles.errorHeader}>
              <Ionicons name="alert-circle" size={22} color={tokens.colors.expense} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
                  Could not load financial summary
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Your local data is safe. Tap retry to reload.
                </Text>
              </View>
            </View>
            <PrimaryButton label="Retry" onPress={handleRetry} />
          </View>
        ) : null}

        {activeAccounts.length === 0 ? (
          <View
            style={[
              tokens.elevation.md,
              styles.onboardingCard,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.xl,
                padding: tokens.spacing.xxl,
              },
            ]}
          >
            <View
              style={[
                styles.onboardingIcon,
                { backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.full },
              ]}
            >
              <Ionicons
                name="wallet-outline"
                size={28}
                color={tokens.mode === 'dark' ? tokens.colors.textPrimary : tokens.colors.brandPrimary}
              />
            </View>
            <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
              Welcome to MyBudget
            </Text>
            <Text
              style={[
                tokens.typography.body,
                { color: tokens.colors.textSecondary, textAlign: 'center' },
              ]}
            >
              Add your first bank account or cash wallet in {primaryCurrency} to track balances and spending.
            </Text>
            <PrimaryButton
              label="+ Add First Account"
              onPress={() => router.push('/accounts/new')}
              style={{ width: '100%', marginTop: tokens.spacing.xs }}
            />
          </View>
        ) : (
          <>
            <View
              style={[
                tokens.elevation.md,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderRadius: tokens.radius.xl,
                  padding: tokens.spacing.xl,
                  gap: tokens.spacing.sm,
                },
              ]}
            >
              <View style={styles.heroHeaderRow}>
                <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                  TOTAL NET BALANCE
                </Text>
                <Pressable
                  accessibilityLabel={balancesMasked ? 'Show balances' : 'Hide balances'}
                  onPress={toggleBalancesMasked}
                  style={styles.eyeBtn}
                >
                  <Ionicons
                    name={balancesMasked ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={tokens.colors.textSecondary}
                  />
                </Pressable>
              </View>

              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[tokens.typography.displayHero, { color: tokens.colors.textPrimary }]}
              >
                {formatMinorAmount(totalMinor, {
                  currencyCode: primaryCurrency,
                  showDecimals,
                  masked: balancesMasked,
                })}
              </Text>

              <View style={styles.subPillRow}>
                <View
                  style={[
                    styles.subPill,
                    { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.full },
                  ]}
                >
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Available:{' '}
                  </Text>
                  <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                    {formatMinorAmount(availableMinor, {
                      currencyCode: primaryCurrency,
                      showDecimals,
                      masked: balancesMasked,
                    })}
                  </Text>
                </View>

                <View
                  style={[
                    styles.subPill,
                    { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.full },
                  ]}
                >
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Savings:{' '}
                  </Text>
                  <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.brandPrimary }]}>
                    {formatMinorAmount(savingsMinor, {
                      currencyCode: primaryCurrency,
                      showDecimals,
                      masked: balancesMasked,
                    })}
                  </Text>
                </View>
              </View>
            </View>

            <View style={[styles.kpiRow, { gap: kpiGap }]}>
              <View
                style={[
                  styles.kpiCard,
                  tokens.elevation.sm,
                  {
                    backgroundColor: tokens.colors.bgSurface,
                    borderRadius: tokens.radius.lg,
                    padding: tokens.spacing.lg,
                  },
                ]}
              >
                <View style={styles.kpiLabelRow}>
                  <Ionicons name="arrow-up-circle-outline" size={16} color={tokens.colors.income} />
                  <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                    INCOME
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[tokens.typography.monoAmountLg, { color: tokens.colors.income }]}
                >
                  {formatMinorAmount(monthIncomeMinor, {
                    currencyCode: primaryCurrency,
                    showDecimals,
                    masked: balancesMasked,
                  })}
                </Text>
              </View>

              <View
                style={[
                  styles.kpiCard,
                  tokens.elevation.sm,
                  {
                    backgroundColor: tokens.colors.bgSurface,
                    borderRadius: tokens.radius.lg,
                    padding: tokens.spacing.lg,
                  },
                ]}
              >
                <View style={styles.kpiLabelRow}>
                  <Ionicons name="arrow-down-circle-outline" size={16} color={tokens.colors.expense} />
                  <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                    EXPENSES
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[tokens.typography.monoAmountLg, { color: tokens.colors.expense }]}
                >
                  {formatMinorAmount(monthExpenseMinor, {
                    currencyCode: primaryCurrency,
                    showDecimals,
                    masked: balancesMasked,
                  })}
                </Text>
              </View>
            </View>

            <CashflowChartCard
              data={cashflowSeries}
              currencyCode={primaryCurrency}
              masked={balancesMasked}
              hasAnyTransactions={recentTransactions.length > 0}
              onAddTransactionPress={() =>
                router.push({ pathname: '/transaction/new', params: { type: 'expense' } })
              }
            />

            <View
              style={[
                styles.dashedCard,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderColor: tokens.colors.forecast,
                  borderRadius: tokens.radius.lg,
                  padding: tokens.spacing.lg,
                },
              ]}
            >
              {(() => {
                const card = dashboardForecastCard;
                const confidenceBadge = card
                  ? getConfidenceBadgeStyle(card.confidence_level, tokens.colors)
                  : null;
                return (
                  <>
                    <View style={styles.badgeHeaderRow}>
                      <View style={styles.badgeTitleWrap}>
                        <Ionicons name="sparkles-outline" size={18} color={tokens.colors.forecast} />
                        <Text style={[tokens.typography.overline, { color: tokens.colors.forecast }]}>
                          {card
                            ? `NEXT MONTH FORECAST (${formatMonthLabel(card.targetMonth)})`
                            : 'NEXT MONTH FORECAST'}
                        </Text>
                      </View>

                      <View style={styles.forecastPillGroup}>
                        <View
                          style={[
                            styles.pillBadge,
                            {
                              backgroundColor: tokens.colors.forecastBg,
                              borderRadius: tokens.radius.full,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              tokens.typography.caption,
                              { fontSize: 11, color: tokens.colors.forecast, fontWeight: '700' },
                            ]}
                          >
                            Projected
                          </Text>
                        </View>
                        {card && confidenceBadge ? (
                          <View
                            style={[
                              styles.pillBadge,
                              {
                                backgroundColor: confidenceBadge.bg,
                                borderRadius: tokens.radius.full,
                              },
                            ]}
                          >
                            <Text
                              numberOfLines={1}
                              style={[
                                tokens.typography.caption,
                                { fontSize: 11, color: confidenceBadge.color, fontWeight: '700' },
                              ]}
                            >
                              {card.confidence_level}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    {card ? (
                      <>
                        <View style={{ gap: 2 }}>
                          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                            Est. Remaining (Next Month Net)
                          </Text>
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.8}
                            style={[
                              tokens.typography.monoAmountLg,
                              {
                                color:
                                  card.projected_remaining_minor >= 0
                                    ? tokens.colors.income
                                    : tokens.colors.expense,
                              },
                            ]}
                          >
                            {formatMinorAmount(card.projected_remaining_minor, {
                              currencyCode: card.currencyCode,
                              signMode: 'arithmetic',
                              showDecimals,
                              masked: balancesMasked,
                            })}
                          </Text>
                          <Text
                            numberOfLines={2}
                            style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}
                          >
                            Income{' '}
                            {formatMinorAmount(card.projected_income_minor, {
                              currencyCode: card.currencyCode,
                              showDecimals: false,
                              masked: balancesMasked,
                            })}{' '}
                            − Est.{' '}
                            {formatMinorAmount(card.projected_expense_minor, {
                              currencyCode: card.currencyCode,
                              showDecimals: false,
                              masked: balancesMasked,
                            })}{' '}
                            • Ending Bal:{' '}
                            {formatMinorAmount(card.projected_ending_balance_minor, {
                              currencyCode: card.currencyCode,
                              showDecimals: false,
                              masked: balancesMasked,
                            })}
                          </Text>
                        </View>

                        {card.isColdStart ? (
                          <View
                            style={[
                              styles.coldStartBanner,
                              {
                                backgroundColor: tokens.colors.warningBg,
                                borderRadius: tokens.radius.md,
                                padding: tokens.spacing.sm,
                              },
                            ]}
                          >
                            <Ionicons name="information-circle" size={16} color={tokens.colors.warning} />
                            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                              Limited history — projection reflects scheduled recurring items & current balances only.
                            </Text>
                          </View>
                        ) : null}

                        <View style={styles.forecastActionRow}>
                          <Pressable
                            onPress={() => setAssumptionsOpen(true)}
                            hitSlop={4}
                            style={[
                              styles.forecastActionBtn,
                              {
                                backgroundColor: tokens.colors.bgSurfaceMuted,
                                borderRadius: tokens.radius.md,
                              },
                            ]}
                          >
                            <Text
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.8}
                              maxFontSizeMultiplier={1.35}
                              style={[
                                tokens.typography.caption,
                                {
                                  color: tokens.colors.textPrimary,
                                  fontWeight: '600',
                                  flexShrink: 1,
                                  textAlign: 'center',
                                },
                              ]}
                            >
                              View Assumptions
                            </Text>
                          </Pressable>

                          <Pressable
                            onPress={() => router.push('/forecast')}
                            hitSlop={4}
                            style={[
                              styles.forecastActionBtn,
                              {
                                backgroundColor: tokens.colors.forecastBg,
                                borderRadius: tokens.radius.md,
                              },
                            ]}
                          >
                            <Text
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.8}
                              maxFontSizeMultiplier={1.35}
                              style={[
                                tokens.typography.caption,
                                {
                                  color: tokens.colors.forecast,
                                  fontWeight: '700',
                                  flexShrink: 1,
                                  textAlign: 'center',
                                },
                              ]}
                            >
                              Full Forecast →
                            </Text>
                          </Pressable>

                          <Pressable
                            onPress={() => router.push('/simulator')}
                            hitSlop={4}
                            style={[
                              styles.forecastActionBtn,
                              {
                                backgroundColor: tokens.colors.brandPrimarySoft,
                                borderRadius: tokens.radius.md,
                              },
                            ]}
                          >
                            <Text
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.8}
                              maxFontSizeMultiplier={1.35}
                              style={[
                                tokens.typography.caption,
                                {
                                  color: selectedTextColor,
                                  fontWeight: '700',
                                  flexShrink: 1,
                                  textAlign: 'center',
                                },
                              ]}
                            >
                              What-If
                            </Text>
                          </Pressable>
                        </View>
                      </>
                    ) : (
                      <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                        Calculating next month cashflow forecast…
                      </Text>
                    )}
                  </>
                );
              })()}
            </View>

            <View style={{ gap: tokens.spacing.xs }}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                  UPCOMING BILLS ({upcoming14DayItems.length})
                </Text>
                <Pressable
                  onPress={() => router.push('/recurring?tab=upcoming')}
                  hitSlop={8}
                  style={styles.seeAllBtn}
                >
                  <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary, fontWeight: '600' }]}>
                    See All →
                  </Text>
                </Pressable>
              </View>

              {upcoming14DayItems.length === 0 ? (
                <View
                  style={[
                    styles.dashedCard,
                    {
                      backgroundColor: tokens.colors.bgSurface,
                      borderColor: tokens.colors.borderStrong,
                      borderRadius: tokens.radius.lg,
                      padding: tokens.spacing.lg,
                      flexDirection: 'row',
                      alignItems: 'center',
                    },
                  ]}
                >
                  <Ionicons name="calendar-outline" size={20} color={tokens.colors.textMuted} />
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, flex: 1 }]}>
                    No bills due in the next 14 days
                  </Text>
                  <Pressable
                    onPress={() => router.push('/recurring/new')}
                    hitSlop={4}
                    style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
                  >
                    <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary, fontWeight: '700' }]}>
                      + Add Rule
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Pending next 14 days:{' '}
                    {formatMinorAmount(pending14DayTotalMinor, {
                      currencyCode: primaryCurrency,
                      showDecimals,
                      masked: balancesMasked,
                    })}{' '}
                    • Not in spent
                  </Text>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 12, paddingVertical: 2 }}
                  >
                    {upcoming14DayItems.slice(0, 5).map((item) => {
                      const badge = getOccurrenceBadgeStyle(item.occurrence, today, tokens);
                      const isIncome = item.type === 'income';
                      return (
                        <View
                          key={item.occurrence.id}
                          style={[
                            styles.upcomingCard,
                            {
                              width: upcomingCardWidth,
                              backgroundColor: tokens.colors.bgSurface,
                              borderColor: badge.borderColor,
                              borderRadius: tokens.radius.lg,
                            },
                          ]}
                        >
                          <View style={styles.badgeHeaderRow}>
                            <View
                              style={[
                                styles.pillBadge,
                                { backgroundColor: badge.bgColor, borderRadius: tokens.radius.full },
                              ]}
                            >
                              <Text style={[tokens.typography.caption, { fontSize: 11, color: badge.textColor, fontWeight: '700' }]}>
                                {badge.label}
                              </Text>
                            </View>
                            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                              {formatDisplayDate(item.occurrence.effectiveDueDate)}
                            </Text>
                          </View>

                          <View style={{ gap: 2 }}>
                            <Text
                              numberOfLines={1}
                              style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}
                            >
                              {item.ruleTitle}
                            </Text>
                            <Text
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.8}
                              style={[
                                tokens.typography.monoAmountMd,
                                { color: isIncome ? tokens.colors.income : tokens.colors.expense },
                              ]}
                            >
                              {formatMinorAmount(
                                isIncome
                                  ? item.occurrence.expectedAmountMinor
                                  : -item.occurrence.expectedAmountMinor,
                                {
                                  currencyCode: item.occurrence.currencyCode,
                                  signMode: 'arithmetic',
                                  showDecimals,
                                  masked: balancesMasked,
                                },
                              )}
                            </Text>
                          </View>

                          <View style={styles.upcomingActionRow}>
                            <Pressable
                              onPress={() => setPayingBill(item)}
                              style={[
                                styles.upcomingBtn,
                                {
                                  flex: 1.2,
                                  backgroundColor: tokens.colors.brandPrimarySoft,
                                  borderRadius: tokens.radius.sm,
                                },
                              ]}
                            >
                              <Text
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                minimumFontScale={0.78}
                                maxFontSizeMultiplier={1.35}
                                style={[
                                  tokens.typography.caption,
                                  {
                                    fontSize: 12,
                                    color: selectedTextColor,
                                    fontWeight: '700',
                                    flexShrink: 1,
                                    textAlign: 'center',
                                  },
                                ]}
                              >
                                {isIncome ? 'Receive' : 'Pay'}
                              </Text>
                            </Pressable>

                            <Pressable
                              onPress={() => setSnoozingBill(item)}
                              style={[
                                styles.upcomingBtn,
                                {
                                  flex: 1,
                                  backgroundColor: tokens.colors.bgSurfaceMuted,
                                  borderRadius: tokens.radius.sm,
                                },
                              ]}
                            >
                              <Text
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                minimumFontScale={0.78}
                                maxFontSizeMultiplier={1.35}
                                style={[
                                  tokens.typography.caption,
                                  {
                                    fontSize: 12,
                                    color: tokens.colors.textSecondary,
                                    fontWeight: '600',
                                    flexShrink: 1,
                                    textAlign: 'center',
                                  },
                                ]}
                              >
                                Snooze
                              </Text>
                            </Pressable>

                            <Pressable
                              onPress={() => setSkippingBill(item)}
                              style={[
                                styles.upcomingBtn,
                                {
                                  flex: 0.9,
                                  backgroundColor: tokens.colors.bgSurfaceMuted,
                                  borderRadius: tokens.radius.sm,
                                },
                              ]}
                            >
                              <Text
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                minimumFontScale={0.78}
                                maxFontSizeMultiplier={1.35}
                                style={[
                                  tokens.typography.caption,
                                  {
                                    fontSize: 12,
                                    color: tokens.colors.textSecondary,
                                    fontWeight: '600',
                                    flexShrink: 1,
                                    textAlign: 'center',
                                  },
                                ]}
                              >
                                Skip
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}
                  </ScrollView>
                </>
              )}
            </View>

            <SavingsOverviewCard
              goals={savingsGoals}
              primaryCurrency={primaryCurrency}
              showDecimals={showDecimals}
              masked={balancesMasked}
              onManagePress={() => router.push('/goals')}
            />

            <View style={{ gap: tokens.spacing.sm }}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                  RECENT TRANSACTIONS ({formatMonthLabel(selectedMonthKey)})
                </Text>
                <Pressable
                  onPress={() => router.push('/(tabs)/transactions')}
                  hitSlop={8}
                  style={styles.seeAllBtn}
                >
                  <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary, fontWeight: '600' }]}>
                    View All →
                  </Text>
                </Pressable>
              </View>

              {monthRecentTx.length === 0 ? (
                <View
                  style={[
                    tokens.elevation.sm,
                    {
                      backgroundColor: tokens.colors.bgSurface,
                      borderRadius: tokens.radius.lg,
                      padding: tokens.spacing.lg,
                      gap: tokens.spacing.sm,
                    },
                  ]}
                >
                  <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                    No transactions in {formatMonthLabel(selectedMonthKey)}
                  </Text>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Record an income or expense to keep your balances and cashflow up to date.
                  </Text>
                  <View style={styles.emptyActionRow}>
                    <SecondaryButton
                      label="+ Record Income"
                      onPress={() =>
                        router.push({ pathname: '/transaction/new', params: { type: 'income' } })
                      }
                      style={{ flex: 1 }}
                    />
                    <PrimaryButton
                      label="+ Add Expense"
                      onPress={() =>
                        router.push({ pathname: '/transaction/new', params: { type: 'expense' } })
                      }
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              ) : (
                <View
                  style={[
                    tokens.elevation.sm,
                    {
                      backgroundColor: tokens.colors.bgSurface,
                      borderRadius: tokens.radius.lg,
                      overflow: 'hidden',
                    },
                  ]}
                >
                  {monthRecentTx.map((tx, idx) => {
                    const isTransfer = tx.type === 'internal_transfer';
                    const isIncome = tx.type === 'income';
                    const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : null;
                    const acc = accountMap.get(tx.accountId);

                    const iconBg = isTransfer
                      ? tokens.colors.transferBg
                      : `${cat?.colorToken ?? '#64748B'}24`;
                    const iconColor = isTransfer
                      ? tokens.colors.transfer
                      : getCategoryDisplayColor(cat?.colorToken ?? '#64748B', tokens.mode);
                    const amountColor = isTransfer
                      ? tokens.colors.transfer
                      : isIncome
                        ? tokens.colors.income
                        : tokens.colors.expense;

                    const formattedAmt = isTransfer
                      ? formatMinorAmount(tx.amountMinor, {
                          currencyCode: tx.currencyCode,
                          signMode: 'transfer',
                          showDecimals,
                          masked: balancesMasked,
                        })
                      : formatMinorAmount(isIncome ? tx.amountMinor : -tx.amountMinor, {
                          currencyCode: tx.currencyCode,
                          signMode: 'arithmetic',
                          showDecimals,
                          masked: balancesMasked,
                        });

                    return (
                      <Pressable
                        key={tx.id}
                        onPress={() =>
                          router.push({ pathname: '/transaction/[id]', params: { id: tx.id } })
                        }
                        style={({ pressed }) => [
                          styles.txRow,
                          {
                            backgroundColor: pressed
                              ? tokens.colors.bgSurfaceMuted
                              : tokens.colors.bgSurface,
                            borderBottomWidth: idx < monthRecentTx.length - 1 ? 1 : 0,
                            borderBottomColor: tokens.colors.borderSubtle,
                            paddingHorizontal: tokens.spacing.lg,
                          },
                        ]}
                      >
                        <View style={[styles.txIconCircle, { backgroundColor: iconBg }]}>
                          <Ionicons
                            name={
                              isTransfer
                                ? 'swap-horizontal-outline'
                                : resolveCategoryIconName(cat?.iconName)
                            }
                            size={20}
                            color={iconColor}
                          />
                        </View>
                        <View style={{ flex: 1, flexShrink: 1 }}>
                          <Text
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}
                          >
                            {tx.title}
                          </Text>
                          <Text
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}
                          >
                            {isTransfer
                              ? `Transfer • Excluded • ${acc?.name ?? 'Account'}`
                              : `${cat?.name ?? 'Uncategorized'} • ${acc?.name ?? 'Account'}`}{' '}
                            • {formatDisplayDate(tx.transactionDate)}
                          </Text>
                        </View>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                          style={[tokens.typography.monoAmountMd, { color: amountColor, maxWidth: 145 }]}
                        >
                          {formattedAmt}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>

      <MonthJumpSheet
        visible={monthJumpOpen}
        year={selectedYear}
        month={selectedMonth}
        onSelectMonth={(y, m) => {
          setSelectedYear(y);
          setSelectedMonth(m);
        }}
        onClose={() => setMonthJumpOpen(false)}
      />

      <MarkPaidSheet
        visible={payingBill !== null}
        item={payingBill}
        accounts={accounts}
        onConfirm={markOccurrencePaid}
        onClose={() => setPayingBill(null)}
      />

      <SnoozeSheet
        visible={snoozingBill !== null}
        item={snoozingBill}
        onConfirm={snoozeOccurrence}
        onClose={() => setSnoozingBill(null)}
      />

      <SkipConfirmationSheet
        visible={skippingBill !== null}
        item={skippingBill}
        onConfirm={(occId) => skipOccurrence(occId)}
        onClose={() => setSkippingBill(null)}
      />

      <ForecastAssumptionsSheet
        visible={assumptionsOpen}
        forecast={dashboardForecastResult}
        masked={balancesMasked}
        onOpenSimulator={() => router.push('/simulator')}
        onClose={() => setAssumptionsOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  topBar: {
    minHeight: 56,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    gap: 8,
  },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  monthPill: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  monthStepBtn: {
    width: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabelBtn: {
    minHeight: 44,
    paddingHorizontal: 6,
    justifyContent: 'center',
  },
  settingsBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorCard: { borderWidth: 1, gap: 12 },
  errorHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  onboardingCard: { alignItems: 'center', gap: 10 },
  onboardingIcon: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  heroHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
  subPillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  subPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  kpiRow: { flexDirection: 'row' },
  kpiCard: { flex: 1, gap: 6 },
  kpiLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dashedCard: { borderWidth: 1.5, borderStyle: 'dashed', gap: 10 },
  forecastPillGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  coldStartBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  forecastActionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  forecastActionBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  badgeTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  pillBadge: { paddingHorizontal: 10, paddingVertical: 4 },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  seeAllBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  emptyActionRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  txRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  txIconCircle: { width: 40, height: 40, borderRadius: 9999, alignItems: 'center', justifyContent: 'center' },
  upcomingCard: { borderWidth: 1.5, borderStyle: 'dashed', padding: 14, gap: 10 },
  upcomingActionRow: { flexDirection: 'row', gap: 6 },
  upcomingBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
});