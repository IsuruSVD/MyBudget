import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { DashPathEffect, matchFont } from '@shopify/react-native-skia';
import { runOnJS, useAnimatedReaction } from 'react-native-reanimated';
import {
  AccountPickerSheet,
  MonthJumpSheet,
  PrimaryButton,
  ScreenShell,
  SecondaryButton,
  resolveCategoryIconName,
} from '@/components';
import { analyticsRepository } from '@/db';
import { Area, BarGroup, CartesianChart, Line, useChartPressState } from '@/services/charts';
import { useAppStore } from '@/store';
import { getCategoryDisplayColor, getSelectedChipTextColor, useTheme } from '@/theme';
import type {
  AccountBalanceHistoryPointDTO,
  CashflowReportBucketDTO,
  CategoryBreakdownReportItemDTO,
  CategoryMonthlySpendDTO,
  CurrencyCode,
  MonthlyCashflowBucketDTO,
  ReportGranularity,
  SavingsGrowthPointDTO,
  UUID,
} from '@/types';
import {
  formatMinorAmount,
  formatMonthLabel,
  getMonthDateRange,
  subtractMinor,
} from '@/utils';

const GRANULARITY_TABS: ReadonlyArray<{ key: ReportGranularity; label: string }> = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'yearly', label: 'Yearly' },
];

function computeReportWindow(granularity: ReportGranularity, year: number, month: number) {
  const currentRange = getMonthDateRange(year, month);
  if (granularity === 'daily') {
    return {
      fromDate: currentRange.fromDate,
      toDate: currentRange.toDate,
      fromMonth: currentRange.monthKey,
      toMonth: currentRange.monthKey,
      label: formatMonthLabel(currentRange.monthKey),
      canOpenMonthJump: true,
    };
  }
  if (granularity === 'weekly') {
    const startD = new Date(year, month - 3, 1);
    const startRange = getMonthDateRange(startD.getFullYear(), startD.getMonth() + 1);
    return {
      fromDate: startRange.fromDate,
      toDate: currentRange.toDate,
      fromMonth: startRange.monthKey,
      toMonth: currentRange.monthKey,
      label: `${formatMonthLabel(startRange.monthKey)} – ${formatMonthLabel(currentRange.monthKey)}`,
      canOpenMonthJump: true,
    };
  }
  if (granularity === 'monthly') {
    return {
      fromDate: `${year}-01-01`,
      toDate: `${year}-12-31`,
      fromMonth: `${year}-01`,
      toMonth: `${year}-12`,
      label: `${year}`,
      canOpenMonthJump: true,
    };
  }
  const startYear = year - 4;
  return {
    fromDate: `${startYear}-01-01`,
    toDate: `${year}-12-31`,
    fromMonth: `${startYear}-01`,
    toMonth: `${year}-12`,
    label: `${startYear} – ${year}`,
    canOpenMonthJump: false,
  };
}

function shortBucketLabel(bucket: CashflowReportBucketDTO, granularity: ReportGranularity): string {
  if (granularity === 'daily') return bucket.periodKey.slice(8, 10);
  if (granularity === 'weekly') return bucket.fromDate.slice(5, 10);
  if (granularity === 'monthly') return formatMonthLabel(bucket.periodKey).slice(0, 3);
  return bucket.periodKey;
}

export default function ReportsAnalyticsScreen() {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const router = useRouter();
  const { width } = useWindowDimensions();

  const accounts = useAppStore((s) => s.accounts);
  const loans = useAppStore((s) => s.loans);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const isDbReady = useAppStore((s) => s.isDbReady);
  const recentTransactions = useAppStore((s) => s.recentTransactions);
  const savingsGoals = useAppStore((s) => s.savingsGoals);

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const [granularity, setGranularity] = useState<ReportGranularity>('monthly');
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [monthJumpOpen, setMonthJumpOpen] = useState(false);

  const [categoryViewMode, setCategoryViewMode] = useState<'chart' | 'list'>('chart');
  const [selectedAccountId, setSelectedAccountId] = useState<UUID | null>(null);
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [selectedCashflowIndex, setSelectedCashflowIndex] = useState<number | null>(null);

  const [cashflowBuckets, setCashflowBuckets] = useState<CashflowReportBucketDTO[]>([]);
  const [monthlyCashflowSeries, setMonthlyCashflowSeries] = useState<MonthlyCashflowBucketDTO[]>([]);
  const [categoryReport, setCategoryReport] = useState<CategoryBreakdownReportItemDTO[]>([]);
  const [categorySpendRows, setCategorySpendRows] = useState<CategoryMonthlySpendDTO[]>([]);
  const [savingsSeries, setSavingsSeries] = useState<SavingsGrowthPointDTO[]>([]);
  const [balanceHistory, setBalanceHistory] = useState<AccountBalanceHistoryPointDTO[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reportWindow = useMemo(
    () => computeReportWindow(granularity, selectedYear, selectedMonth),
    [granularity, selectedYear, selectedMonth],
  );

  const isAtLatestPeriod =
    granularity === 'monthly' || granularity === 'yearly'
      ? selectedYear >= currentYear
      : selectedYear > currentYear ||
        (selectedYear === currentYear && selectedMonth >= currentMonth);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(enabled);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const axisFont = useMemo(() => {
    try {
      return matchFont({
        fontFamily: Platform.select({ ios: 'Helvetica', default: 'sans-serif' }),
        fontSize: 11,
      });
    } catch {
      return null;
    }
  }, []);

  const { state: cashflowPress } = useChartPressState({
    x: 0,
    y: { incomeMinor: 0, expenseMinor: 0 },
  });

  useAnimatedReaction(
    () => (cashflowPress.isActive.value ? cashflowPress.matchedIndex.value : -1),
    (nextIdx, prevIdx) => {
      if (nextIdx !== prevIdx && nextIdx >= 0) {
        runOnJS(setSelectedCashflowIndex)(nextIdx);
      }
    },
    [cashflowPress],
  );

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId],
  );
  const balanceCurrency = selectedAccount?.currencyCode ?? primaryCurrency;

  const otherCurrencyCodes = useMemo(() => {
    const codes = new Set<CurrencyCode>();
    for (const acc of accounts) {
      if (!acc.isArchived && acc.deletedAt === null && acc.currencyCode !== primaryCurrency) {
        codes.add(acc.currencyCode);
      }
    }
    for (const loan of loans) {
      if (loan.deletedAt === null && loan.status === 'active' && loan.currencyCode !== primaryCurrency) {
        codes.add(loan.currencyCode);
      }
    }
    return Array.from(codes);
  }, [accounts, loans, primaryCurrency]);

  const loadReports = useCallback(async () => {
    if (!isDbReady) return;
    try {
      setLoadError(null);
      setSelectedCashflowIndex(null);
      const [cf, cfMonthly, cats, spendHist, sav, balHist] = await Promise.all([
        analyticsRepository.getCashflowReport({
          granularity,
          fromDate: reportWindow.fromDate,
          toDate: reportWindow.toDate,
          currencyCode: primaryCurrency,
        }),
        analyticsRepository.getMonthlyCashflowSeries({
          fromMonth: reportWindow.fromMonth,
          toMonth: reportWindow.toMonth,
          currencyCode: primaryCurrency,
        }),
        analyticsRepository.getCategoryBreakdownReport({
          fromDate: reportWindow.fromDate,
          toDate: reportWindow.toDate,
          currencyCode: primaryCurrency,
          kind: 'expense',
        }),
        analyticsRepository.getCategorySpendHistory({
          fromMonth: reportWindow.fromMonth,
          toMonth: reportWindow.toMonth,
          currencyCode: primaryCurrency,
          kind: 'expense',
        }),
        analyticsRepository.getSavingsGrowthSeries({
          fromMonth: reportWindow.fromMonth,
          toMonth: reportWindow.toMonth,
          currencyCode: primaryCurrency,
        }),
        analyticsRepository.getAccountBalanceHistory({
          fromDate: reportWindow.fromDate,
          toDate: reportWindow.toDate,
          currencyCode: balanceCurrency,
          accountId: selectedAccountId ?? undefined,
        }),
      ]);

      setCashflowBuckets(cf);
      setMonthlyCashflowSeries(cfMonthly);
      setCategoryReport(cats);
      setCategorySpendRows(spendHist);
      setSavingsSeries(sav);
      setBalanceHistory(balHist);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load analytics reports.');
    }
  }, [isDbReady, granularity, reportWindow, primaryCurrency, balanceCurrency, selectedAccountId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadReports();
    });
    return () => {
      active = false;
    };
  }, [loadReports, recentTransactions, savingsGoals, accounts]);

  const handleStepPeriod = (delta: -1 | 1) => {
    if (delta === 1 && isAtLatestPeriod) return;
    if (granularity === 'monthly' || granularity === 'yearly') {
      setSelectedYear((y) => y + delta);
    } else {
      const nextDate = new Date(selectedYear, selectedMonth - 1 + delta, 1);
      setSelectedYear(nextDate.getFullYear());
      setSelectedMonth(nextDate.getMonth() + 1);
    }
  };

  // Summary metrics for Cashflow Card
  const cashflowTotals = useMemo(() => {
    let incBig = 0n;
    let expBig = 0n;
    let trfBig = 0n;
    let txCount = 0;
    for (const b of cashflowBuckets) {
      incBig += BigInt(b.totalIncomeMinor);
      expBig += BigInt(b.totalExpenseMinor);
      trfBig += BigInt(b.internalTransferVolumeMinor);
      txCount += b.transactionCount;
    }
    const totalIncomeMinor = Number(incBig);
    const totalExpenseMinor = Number(expBig);
    const netMinor = subtractMinor(totalIncomeMinor, totalExpenseMinor);
    const transferVolumeMinor = Number(trfBig);
    return { totalIncomeMinor, totalExpenseMinor, netMinor, transferVolumeMinor, txCount };
  }, [cashflowBuckets]);

  const cashflowChartData = useMemo(
    () =>
      cashflowBuckets.map((b, index) => ({
        index,
        label: shortBucketLabel(b, granularity),
        periodKey: b.periodKey,
        incomeMinor: b.totalIncomeMinor,
        expenseMinor: b.totalExpenseMinor,
        internalTransferVolumeMinor: b.internalTransferVolumeMinor,
      })),
    [cashflowBuckets, granularity],
  );

  const maxCashflowMinor = useMemo(() => {
    let maxVal = 0;
    for (const row of cashflowChartData) {
      if (row.incomeMinor > maxVal) maxVal = row.incomeMinor;
      if (row.expenseMinor > maxVal) maxVal = row.expenseMinor;
    }
    return maxVal > 0 ? Math.ceil(maxVal * 1.15) : 100_000;
  }, [cashflowChartData]);

  const activeCashflowDatum =
    selectedCashflowIndex !== null &&
    selectedCashflowIndex >= 0 &&
    selectedCashflowIndex < cashflowChartData.length
      ? cashflowChartData[selectedCashflowIndex] ?? null
      : null;

  // Variable / Recurring / Loan split per category summed across window
  const categorySplitMap = useMemo(() => {
    const map = new Map<
      UUID,
      { variableMinor: number; recurringMinor: number; loanMinor: number }
    >();
    for (const row of categorySpendRows) {
      const prev = map.get(row.categoryId) ?? {
        variableMinor: 0,
        recurringMinor: 0,
        loanMinor: 0,
      };
      map.set(row.categoryId, {
        variableMinor: prev.variableMinor + row.variableAmountMinor,
        recurringMinor: prev.recurringMinor + row.recurringAmountMinor,
        loanMinor: prev.loanMinor + row.loanAmountMinor,
      });
    }
    return map;
  }, [categorySpendRows]);

  // Savings Growth series
  const savingsChartData = useMemo(
    () =>
      savingsSeries.map((pt, index) => ({
        index,
        label: formatMonthLabel(pt.month).slice(0, 3),
        month: pt.month,
        cumulativeSavedMinor: pt.cumulativeSavedMinor,
        netContributionMinor: pt.netContributionMinor,
      })),
    [savingsSeries],
  );

  const savingsDomainY = useMemo<[number, number]>(() => {
    const first = savingsChartData[0];
    if (!first) return [0, 100_000];
    let minVal = first.cumulativeSavedMinor;
    let maxVal = first.cumulativeSavedMinor;
    for (const row of savingsChartData) {
      if (row.cumulativeSavedMinor < minVal) minVal = row.cumulativeSavedMinor;
      if (row.cumulativeSavedMinor > maxVal) maxVal = row.cumulativeSavedMinor;
    }
    if (minVal === maxVal) {
      return [Math.min(0, minVal), maxVal > 0 ? Math.ceil(maxVal * 1.2) : 100_000];
    }
    const pad = Math.max(1000, Math.ceil((maxVal - minVal) * 0.15));
    return [Math.min(0, minVal - pad), maxVal + pad];
  }, [savingsChartData]);

  const savingsPeriodSummary = useMemo(() => {
    let netBig = 0n;
    let totalContribs = 0;
    for (const pt of savingsSeries) {
      netBig += BigInt(pt.netContributionMinor);
      totalContribs += pt.contributionCount;
    }
    const lastPt = savingsSeries[savingsSeries.length - 1];
    const latestCumulativeMinor = lastPt ? lastPt.cumulativeSavedMinor : 0;
    return {
      periodNetMinor: Number(netBig),
      latestCumulativeMinor,
      totalContribs,
    };
  }, [savingsSeries]);

  const loanFlowTotals = useMemo(() => {
    let repaymentsBig = 0n;
    let collectionsBig = 0n;
    for (const m of monthlyCashflowSeries) {
      repaymentsBig += BigInt(m.loanRepaymentExpenseMinor);
      collectionsBig += BigInt(m.loanReceiptIncomeMinor);
    }
    return {
      repaymentsMinor: Number(repaymentsBig),
      collectionsMinor: Number(collectionsBig),
    };
  }, [monthlyCashflowSeries]);

  const balanceChartData = useMemo(
    () =>
      balanceHistory.map((pt, index) => ({
        index,
        label: pt.date.slice(5, 10),
        date: pt.date,
        balanceMinor: pt.totalBalanceMinor,
      })),
    [balanceHistory],
  );

  const balanceDomainY = useMemo<[number, number]>(() => {
    const first = balanceChartData[0];
    if (!first) return [0, 100_000];
    let minVal = first.balanceMinor;
    let maxVal = first.balanceMinor;
    for (const pt of balanceChartData) {
      if (pt.balanceMinor < minVal) minVal = pt.balanceMinor;
      if (pt.balanceMinor > maxVal) maxVal = pt.balanceMinor;
    }
    if (minVal === maxVal) {
      return [minVal - 10_000, maxVal + 10_000];
    }
    const pad = Math.max(1000, Math.ceil((maxVal - minVal) * 0.15));
    return [minVal - pad, maxVal + pad];
  }, [balanceChartData]);

  const balanceSummary = useMemo(() => {
    const first = balanceChartData[0];
    const last = balanceChartData[balanceChartData.length - 1];
    if (!first || !last) {
      return { startMinor: 0, endMinor: 0, deltaMinor: 0 };
    }
    return {
      startMinor: first.balanceMinor,
      endMinor: last.balanceMinor,
      deltaMinor: subtractMinor(last.balanceMinor, first.balanceMinor),
    };
  }, [balanceChartData]);

  const barWidth = width < 380 ? 8 : 11;

  return (
    <ScreenShell title="Reports & Analytics" subtitle="Historical trends, category split & balances">
      {/* Granularity Segmented Control */}
      <View
        style={[
          styles.segmentedTrack,
          {
            backgroundColor: tokens.colors.bgSurfaceMuted,
            borderColor: tokens.colors.borderSubtle,
            borderRadius: tokens.radius.md,
          },
        ]}
      >
        {GRANULARITY_TABS.map((tab) => {
          const active = granularity === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setGranularity(tab.key)}
              hitSlop={4}
              style={[
                styles.segmentedTab,
                active ? tokens.elevation.sm : undefined,
                {
                  backgroundColor: active ? tokens.colors.bgSurface : 'transparent',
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
                  tokens.typography.buttonLabel,
                  {
                    fontSize: 13,
                    color: active ? tokens.colors.textPrimary : tokens.colors.textSecondary,
                    flexShrink: 1,
                    textAlign: 'center',
                  },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Period Navigator */}
      <View
        style={[
          tokens.elevation.sm,
          styles.periodBar,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
          },
        ]}
      >
        <Pressable
          accessibilityLabel="Previous period"
          onPress={() => handleStepPeriod(-1)}
          hitSlop={4}
          style={styles.periodStepBtn}
        >
          <Ionicons name="chevron-back" size={20} color={tokens.colors.textPrimary} />
        </Pressable>

        <Pressable
          disabled={!reportWindow.canOpenMonthJump}
          onPress={() => {
            if (reportWindow.canOpenMonthJump) setMonthJumpOpen(true);
          }}
          hitSlop={4}
          style={styles.periodLabelBtn}
        >
          <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
            {reportWindow.label}
          </Text>
          {reportWindow.canOpenMonthJump ? (
            <Ionicons name="chevron-down" size={14} color={tokens.colors.textMuted} />
          ) : null}
        </Pressable>

        <Pressable
          accessibilityLabel="Next period"
          disabled={isAtLatestPeriod}
          onPress={() => handleStepPeriod(1)}
          hitSlop={4}
          style={styles.periodStepBtn}
        >
          <Ionicons
            name="chevron-forward"
            size={20}
            color={isAtLatestPeriod ? tokens.colors.borderStrong : tokens.colors.textPrimary}
          />
        </Pressable>
      </View>

      {/* Persistent Transfer & Currency Exclusion Banner */}
      <View
        style={[
          styles.infoBanner,
          {
            backgroundColor: tokens.colors.infoBg,
            borderColor: tokens.colors.info,
            borderRadius: tokens.radius.md,
            padding: tokens.spacing.md,
          },
        ]}
      >
        <Ionicons name="information-circle" size={18} color={tokens.colors.info} />
        <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
          Internal transfers are strictly excluded from Income, Expense, and Category totals.
          {otherCurrencyCodes.length > 0
            ? ` Showing ${primaryCurrency} totals only (${otherCurrencyCodes.join(', ')} accounts kept separate).`
            : ''}
        </Text>
      </View>

      {loadError ? (
        <View
          style={[
            styles.infoBanner,
            {
              backgroundColor: tokens.colors.expenseBg,
              borderColor: tokens.colors.expense,
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.md,
            },
          ]}
        >
          <Ionicons name="alert-circle" size={18} color={tokens.colors.expense} />
          <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
            {loadError}
          </Text>
        </View>
      ) : null}

      {/* Card 1: Income vs Expenses Trend */}
      <View
        style={[
          tokens.elevation.sm,
          styles.card,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.md,
          },
        ]}
      >
        <View style={styles.cardHeaderRow}>
          <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
            Income vs Expenses
          </Text>
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: tokens.colors.income }]} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Income
              </Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: tokens.colors.expense }]} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Expense
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.kpiStrip}>
          <View style={[styles.kpiTile, { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md }]}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Total Income
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[tokens.typography.monoAmountMd, { color: tokens.colors.income }]}
            >
              {formatMinorAmount(cashflowTotals.totalIncomeMinor, {
                currencyCode: primaryCurrency,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>

          <View style={[styles.kpiTile, { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md }]}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Total Expenses
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[tokens.typography.monoAmountMd, { color: tokens.colors.expense }]}
            >
              {formatMinorAmount(cashflowTotals.totalExpenseMinor, {
                currencyCode: primaryCurrency,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>

          <View style={[styles.kpiTile, { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md }]}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Net
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[
                tokens.typography.monoAmountMd,
                {
                  color:
                    cashflowTotals.netMinor >= 0 ? tokens.colors.income : tokens.colors.expense,
                },
              ]}
            >
              {formatMinorAmount(cashflowTotals.netMinor, {
                currencyCode: primaryCurrency,
                signMode: 'arithmetic',
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>
        </View>

        {cashflowChartData.length === 0 || cashflowTotals.txCount === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              No completed activity in this period
            </Text>
            <Text
              style={[
                tokens.typography.caption,
                { color: tokens.colors.textSecondary, textAlign: 'center' },
              ]}
            >
              Internal transfers do not appear here. Switch periods or record a completed transaction.
            </Text>
            <View style={styles.emptyActionRow}>
              <SecondaryButton
                label="Switch Period"
                onPress={() => handleStepPeriod(-1)}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label="+ Add Transaction"
                onPress={() => router.push({ pathname: '/transaction/new', params: { type: 'expense' } })}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        ) : (
          <>
            {activeCashflowDatum ? (
              <View
                style={[
                  styles.tooltipCard,
                  {
                    backgroundColor: tokens.colors.bgSurfaceElevated,
                    borderColor: tokens.colors.borderStrong,
                    borderRadius: tokens.radius.md,
                    padding: tokens.spacing.sm,
                  },
                ]}
              >
                <View style={styles.tooltipHeader}>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '700' }]}>
                    {activeCashflowDatum.periodKey}
                  </Text>
                  <Pressable onPress={() => setSelectedCashflowIndex(null)} hitSlop={8}>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
                      Dismiss
                    </Text>
                  </Pressable>
                </View>
                <View style={styles.tooltipMetrics}>
                  <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.income }]}>
                    +
                    {formatMinorAmount(activeCashflowDatum.incomeMinor, {
                      currencyCode: primaryCurrency,
                      masked: balancesMasked,
                      showDecimals,
                    })}
                  </Text>
                  <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.expense }]}>
                    {formatMinorAmount(-activeCashflowDatum.expenseMinor, {
                      currencyCode: primaryCurrency,
                      signMode: 'arithmetic',
                      masked: balancesMasked,
                      showDecimals,
                    })}
                  </Text>
                </View>
              </View>
            ) : null}

            <View style={{ height: 210, width: '100%' }}>
              <CartesianChart
                data={cashflowChartData}
                xKey="index"
                yKeys={['incomeMinor', 'expenseMinor']}
                domain={{ y: [0, maxCashflowMinor] }}
                domainPadding={{ left: 26, right: 26, top: 14, bottom: 0 }}
                chartPressState={cashflowPress}
                xAxis={{
                  font: axisFont,
                  lineColor: 'transparent',
                  lineWidth: 0,
                  labelColor: tokens.colors.textMuted,
                  tickCount: Math.min(6, Math.max(1, cashflowChartData.length)),
                  formatXLabel: (val) => {
                    const row = cashflowChartData[Math.round(Number(val))];
                    return row ? row.label : '';
                  },
                }}
                yAxis={[
                  {
                    font: axisFont,
                    lineColor: tokens.colors.borderSubtle,
                    lineWidth: 1,
                    linePathEffect: <DashPathEffect intervals={[4, 4]} />,
                    labelColor: tokens.colors.textMuted,
                    tickCount: 4,
                    formatYLabel: (val) =>
                      balancesMasked
                        ? '••••'
                        : formatMinorAmount(Math.round(Number(val)), {
                            currencyCode: primaryCurrency,
                            compact: true,
                            labelStyle: 'none',
                          }),
                  },
                ]}
              >
                {({ points, chartBounds }) => (
                  <BarGroup
                    chartBounds={chartBounds}
                    betweenGroupPadding={0.3}
                    withinGroupPadding={0.18}
                    barWidth={barWidth}
                    roundedCorners={{ topLeft: 6, topRight: 6 }}
                  >
                    <BarGroup.Bar
                      points={points.incomeMinor}
                      color={tokens.colors.income}
                      animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                    />
                    <BarGroup.Bar
                      points={points.expenseMinor}
                      color={tokens.colors.expense}
                      animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                    />
                  </BarGroup>
                )}
              </CartesianChart>
            </View>
          </>
        )}

        <View style={{ gap: 2 }}>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
            Internal Transfers (excluded):{' '}
            {formatMinorAmount(cashflowTotals.transferVolumeMinor, {
              currencyCode: primaryCurrency,
              showDecimals,
              masked: balancesMasked,
            })}
          </Text>
          {loanFlowTotals.repaymentsMinor > 0 || loanFlowTotals.collectionsMinor > 0 ? (
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Loan Repayments:{' '}
              {formatMinorAmount(loanFlowTotals.repaymentsMinor, {
                currencyCode: primaryCurrency,
                showDecimals: false,
                masked: balancesMasked,
              })}{' '}
              • Loan Receipts:{' '}
              {formatMinorAmount(loanFlowTotals.collectionsMinor, {
                currencyCode: primaryCurrency,
                showDecimals: false,
                masked: balancesMasked,
              })}
            </Text>
          ) : null}
        </View>
      </View>

      {/* Card 2: Category-Wise Expense Breakdown */}
      <View
        style={[
          tokens.elevation.sm,
          styles.card,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.md,
          },
        ]}
      >
        <View style={styles.cardHeaderRow}>
          <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary, flex: 1 }]}>
            Category Breakdown
          </Text>
          <View
            style={[
              styles.toggleTrack,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            {(['chart', 'list'] as const).map((m) => {
              const active = categoryViewMode === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => setCategoryViewMode(m)}
                  hitSlop={4}
                  style={[
                    styles.toggleBtn,
                    {
                      backgroundColor: active ? tokens.colors.brandPrimarySoft : 'transparent',
                      borderRadius: tokens.radius.full,
                    },
                  ]}
                >
                  <Text
                    style={[
                      tokens.typography.caption,
                      {
                        color: active ? selectedTextColor : tokens.colors.textSecondary,
                        fontWeight: '600',
                      },
                    ]}
                  >
                    {m === 'chart' ? 'Chart' : 'List'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {categoryReport.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              No category expenses in this period
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, textAlign: 'center' }]}>
              Completed expenses will rank here by category total and spending mix.
            </Text>
          </View>
        ) : categoryViewMode === 'chart' ? (
          <View style={{ gap: tokens.spacing.md }}>
            {categoryReport.map((item) => {
              const pct = Math.min(100, Math.max(0, Math.round(item.shareBps / 100)));
              const fillHex = getCategoryDisplayColor(item.colorToken, tokens.mode);
              return (
                <View key={item.categoryId} style={{ gap: 6 }}>
                  <View style={styles.catBarHeader}>
                    <View style={styles.catLabelWrap}>
                      <View style={[styles.catDotCircle, { backgroundColor: `${item.colorToken}24` }]}>
                        <Ionicons
                          name={resolveCategoryIconName(item.iconName)}
                          size={15}
                          color={fillHex}
                        />
                      </View>
                      <Text
                        numberOfLines={1}
                        style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary, flexShrink: 1 }]}
                      >
                        {item.categoryName}
                      </Text>
                    </View>
                    <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                      {balancesMasked ? '••%' : `${pct}%`} •{' '}
                      {formatMinorAmount(item.totalMinor, {
                        currencyCode: primaryCurrency,
                        showDecimals,
                        masked: balancesMasked,
                      })}
                    </Text>
                  </View>

                  <View style={[styles.catTrack, { backgroundColor: tokens.colors.bgSurfaceMuted }]}>
                    <View
                      style={[
                        styles.catFill,
                        {
                          width: `${Math.max(4, pct)}%`,
                          backgroundColor: fillHex,
                        },
                      ]}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={{ gap: 0 }}>
            {categoryReport.map((item, idx) => {
              const pct = Math.min(100, Math.max(0, Math.round(item.shareBps / 100)));
              const fillHex = getCategoryDisplayColor(item.colorToken, tokens.mode);
              const split = categorySplitMap.get(item.categoryId);
              const varText = formatMinorAmount(split?.variableMinor ?? item.totalMinor, {
                currencyCode: primaryCurrency,
                showDecimals: false,
                masked: balancesMasked,
              });
              const recText = formatMinorAmount(split?.recurringMinor ?? 0, {
                currencyCode: primaryCurrency,
                showDecimals: false,
                masked: balancesMasked,
              });
              const loanMinor = split?.loanMinor ?? 0;

              return (
                <View
                  key={item.categoryId}
                  style={[
                    styles.catListRow,
                    {
                      borderBottomWidth: idx < categoryReport.length - 1 ? 1 : 0,
                      borderBottomColor: tokens.colors.borderSubtle,
                    },
                  ]}
                >
                  <View style={[styles.iconCircle, { backgroundColor: `${item.colorToken}24` }]}>
                    <Ionicons
                      name={resolveCategoryIconName(item.iconName)}
                      size={18}
                      color={fillHex}
                    />
                  </View>

                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.catListTop}>
                      <Text
                        numberOfLines={1}
                        style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary, flex: 1 }]}
                      >
                        {item.categoryName}
                      </Text>
                      <Text style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary }]}>
                        {formatMinorAmount(item.totalMinor, {
                          currencyCode: primaryCurrency,
                          showDecimals,
                          masked: balancesMasked,
                        })}
                      </Text>
                    </View>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                      {balancesMasked ? '••%' : `${pct}%`} • Variable: {varText} • Recurring: {recText}
                      {loanMinor > 0
                        ? ` • Loan: ${formatMinorAmount(loanMinor, {
                            currencyCode: primaryCurrency,
                            showDecimals: false,
                            masked: balancesMasked,
                          })}`
                        : ''}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Card 3: Savings Growth Curve */}
      <View
        style={[
          tokens.elevation.sm,
          styles.card,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.md,
          },
        ]}
      >
        <View style={styles.cardHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
              Savings Growth Curve
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Cumulative Goal Savings ({reportWindow.fromMonth} – {reportWindow.toMonth})
            </Text>
          </View>
          <View
            style={[
              styles.deltaPill,
              {
                backgroundColor:
                  savingsPeriodSummary.periodNetMinor >= 0
                    ? tokens.colors.incomeBg
                    : tokens.colors.warningBg,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text
              style={[
                tokens.typography.monoAmountSm,
                {
                  color:
                    savingsPeriodSummary.periodNetMinor >= 0
                      ? tokens.colors.income
                      : tokens.colors.warning,
                },
              ]}
            >
              {formatMinorAmount(savingsPeriodSummary.periodNetMinor, {
                currencyCode: primaryCurrency,
                signMode: 'arithmetic',
                showDecimals: false,
                masked: balancesMasked,
              })}
            </Text>
          </View>
        </View>

        {savingsChartData.length < 2 && savingsPeriodSummary.totalContribs === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              No savings goal contributions yet
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, textAlign: 'center' }]}>
              Record a deposit toward a savings goal to chart cumulative savings momentum.
            </Text>
          </View>
        ) : savingsChartData.length === 1 && savingsChartData[0] ? (
          <View style={styles.singlePointBox}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Cumulative Saved ({formatMonthLabel(savingsChartData[0].month)})
            </Text>
            <Text style={[tokens.typography.monoAmountLg, { color: tokens.colors.brandPrimary }]}>
              {formatMinorAmount(savingsChartData[0].cumulativeSavedMinor, {
                currencyCode: primaryCurrency,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>
        ) : (
          <View style={{ height: 190, width: '100%' }}>
            <CartesianChart
              data={savingsChartData}
              xKey="index"
              yKeys={['cumulativeSavedMinor']}
              domain={{ y: savingsDomainY }}
              domainPadding={{ left: 16, right: 16, top: 14, bottom: 10 }}
              xAxis={{
                font: axisFont,
                lineColor: 'transparent',
                lineWidth: 0,
                labelColor: tokens.colors.textMuted,
                tickCount: Math.min(6, savingsChartData.length),
                formatXLabel: (val) => {
                  const row = savingsChartData[Math.round(Number(val))];
                  return row ? row.label : '';
                },
              }}
              yAxis={[
                {
                  font: axisFont,
                  lineColor: tokens.colors.borderSubtle,
                  lineWidth: 1,
                  linePathEffect: <DashPathEffect intervals={[4, 4]} />,
                  labelColor: tokens.colors.textMuted,
                  tickCount: 4,
                  formatYLabel: (val) =>
                    balancesMasked
                      ? '••••'
                      : formatMinorAmount(Math.round(Number(val)), {
                          currencyCode: primaryCurrency,
                          compact: true,
                          labelStyle: 'none',
                        }),
                },
              ]}
            >
              {({ points, chartBounds }) => (
                <>
                  <Area
                    points={points.cumulativeSavedMinor}
                    y0={chartBounds.bottom}
                    color={tokens.colors.brandPrimary}
                    opacity={0.22}
                    animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                  />
                  <Line
                    points={points.cumulativeSavedMinor}
                    color={tokens.colors.brandPrimary}
                    strokeWidth={2.5}
                    animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                  />
                </>
              )}
            </CartesianChart>
          </View>
        )}
      </View>

      {/* Card 4: Account Balance History */}
      <View
        style={[
          tokens.elevation.sm,
          styles.card,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.md,
          },
        ]}
      >
        <View style={styles.cardHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
              Account Balance History
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Period End:{' '}
              {formatMinorAmount(balanceSummary.endMinor, {
                currencyCode: balanceCurrency,
                showDecimals,
                masked: balancesMasked,
              })}{' '}
              (
              {formatMinorAmount(balanceSummary.deltaMinor, {
                currencyCode: balanceCurrency,
                signMode: 'arithmetic',
                showDecimals: false,
                masked: balancesMasked,
              })}
              )
            </Text>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
        >
          <Pressable
            onPress={() => setSelectedAccountId(null)}
            hitSlop={4}
            style={[
              styles.accountFilterChip,
              {
                backgroundColor:
                  selectedAccountId === null
                    ? tokens.colors.brandPrimarySoft
                    : tokens.colors.bgSurfaceMuted,
                borderColor:
                  selectedAccountId === null
                    ? tokens.colors.brandPrimary
                    : tokens.colors.borderSubtle,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text
              style={[
                tokens.typography.caption,
                {
                  color: selectedAccountId === null ? selectedTextColor : tokens.colors.textSecondary,
                  fontWeight: '600',
                },
              ]}
            >
              All Accounts
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setAccountPickerOpen(true)}
            hitSlop={4}
            style={[
              styles.accountFilterChip,
              {
                backgroundColor:
                  selectedAccountId !== null
                    ? tokens.colors.brandPrimarySoft
                    : tokens.colors.bgSurfaceMuted,
                borderColor:
                  selectedAccountId !== null
                    ? tokens.colors.brandPrimary
                    : tokens.colors.borderSubtle,
                borderRadius: tokens.radius.full,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              },
            ]}
          >
            <Text
              style={[
                tokens.typography.caption,
                {
                  color: selectedAccountId !== null ? selectedTextColor : tokens.colors.textSecondary,
                  fontWeight: '600',
                },
              ]}
            >
              {selectedAccount ? selectedAccount.name : 'Choose Account'}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={selectedAccountId !== null ? selectedTextColor : tokens.colors.textSecondary}
            />
          </Pressable>
        </ScrollView>

        {balanceChartData.length < 2 ? (
          <View style={styles.emptyBox}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              No account balance snapshots available for this period.
            </Text>
          </View>
        ) : (
          <View style={{ height: 190, width: '100%' }}>
            <CartesianChart
              data={balanceChartData}
              xKey="index"
              yKeys={['balanceMinor']}
              domain={{ y: balanceDomainY }}
              domainPadding={{ left: 16, right: 16, top: 14, bottom: 10 }}
              xAxis={{
                font: axisFont,
                lineColor: 'transparent',
                lineWidth: 0,
                labelColor: tokens.colors.textMuted,
                tickCount: Math.min(5, balanceChartData.length),
                formatXLabel: (val) => {
                  const row = balanceChartData[Math.round(Number(val))];
                  return row ? row.label : '';
                },
              }}
              yAxis={[
                {
                  font: axisFont,
                  lineColor: tokens.colors.borderSubtle,
                  lineWidth: 1,
                  linePathEffect: <DashPathEffect intervals={[4, 4]} />,
                  labelColor: tokens.colors.textMuted,
                  tickCount: 4,
                  formatYLabel: (val) =>
                    balancesMasked
                      ? '••••'
                      : formatMinorAmount(Math.round(Number(val)), {
                          currencyCode: balanceCurrency,
                          compact: true,
                          labelStyle: 'none',
                        }),
                },
              ]}
            >
              {({ points }) => (
                <Line
                  points={points.balanceMinor}
                  color={tokens.colors.info}
                  strokeWidth={2.5}
                  animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                />
              )}
            </CartesianChart>
          </View>
        )}
      </View>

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

      <AccountPickerSheet
        visible={accountPickerOpen}
        title="Filter Balance History by Account"
        accounts={accounts}
        selectedAccountId={selectedAccountId}
        onSelect={(acc) => {
          setSelectedAccountId(acc.id);
          setAccountPickerOpen(false);
        }}
        onClose={() => setAccountPickerOpen(false)}
      />
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  segmentedTrack: { minHeight: 52, flexDirection: 'row', padding: 4, borderWidth: 1, gap: 4 },
  segmentedTab: { flex: 1, minHeight: 44, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  periodBar: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  periodStepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  periodLabelBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  card: {},
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  legendRow: { flexDirection: 'row', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 9999 },
  kpiStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiTile: { flex: 1, minWidth: 96, padding: 10, gap: 2 },
  emptyBox: { alignItems: 'center', gap: 8, paddingVertical: 12 },
  emptyActionRow: { flexDirection: 'row', gap: 10, width: '100%', marginTop: 4 },
  tooltipCard: { borderWidth: 1, gap: 4 },
  tooltipHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tooltipMetrics: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  toggleTrack: { flexDirection: 'row', padding: 3, borderWidth: 1, gap: 2 },
  toggleBtn: { minHeight: 44, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  catBarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  catLabelWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  catDotCircle: { width: 28, height: 28, borderRadius: 9999, alignItems: 'center', justifyContent: 'center' },
  catTrack: { height: 8, borderRadius: 9999, overflow: 'hidden' },
  catFill: { height: 8, borderRadius: 9999 },
  catListRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  iconCircle: { width: 38, height: 38, borderRadius: 9999, alignItems: 'center', justifyContent: 'center' },
  catListTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  deltaPill: { paddingHorizontal: 12, paddingVertical: 6 },
  singlePointBox: { alignItems: 'center', paddingVertical: 14, gap: 4 },
  accountFilterChip: { minHeight: 44, paddingHorizontal: 14, borderWidth: 1, justifyContent: 'center' },
});
