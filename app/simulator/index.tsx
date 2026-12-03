import React, { useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DashPathEffect, matchFont } from '@shopify/react-native-skia';
import { runOnJS, useAnimatedReaction } from 'react-native-reanimated';
import {
  AddAdjustmentSheet,
  PrimaryButton,
  ScreenShell,
} from '@/components';
import {
  runFutureSimulation,
  type ForecastHorizonMonths,
  type ScenarioAdjustment,
} from '@/services';
import { CartesianChart, Line, useChartPressState } from '@/services/charts';
import { useAppStore } from '@/store';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { SavingsCommitmentDTO } from '@/types';
import { formatMinorAmount, formatMonthLabel } from '@/utils';

const HORIZONS: ReadonlyArray<ForecastHorizonMonths> = [1, 3, 6, 12];

export default function FutureSimulatorScreen() {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const forecastHorizon = useAppStore((s) => s.forecastHorizon);
  const activeForecast = useAppStore((s) => s.activeForecast);
  const isForecastLoading = useAppStore((s) => s.isForecastLoading);
  const refreshForecasts = useAppStore((s) => s.refreshForecasts);
  const categories = useAppStore((s) => s.categories);
  const savingsGoals = useAppStore((s) => s.savingsGoals);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const isDbReady = useAppStore((s) => s.isDbReady);

  const [adjustments, setAdjustments] = useState<ScenarioAdjustment[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingAdjustment, setEditingAdjustment] = useState<ScenarioAdjustment | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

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

  useEffect(() => {
    if (!isDbReady) return;
    void refreshForecasts({ horizonMonths: forecastHorizon }).catch(() => {});
  }, [isDbReady, forecastHorizon, refreshForecasts]);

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

  const { state: pressState } = useChartPressState({
    x: 0,
    y: { baselineEndingBalanceMinor: 0, simulatedEndingBalanceMinor: 0 },
  });

  useAnimatedReaction(
    () => (pressState.isActive.value ? pressState.matchedIndex.value : -1),
    (nextIdx, prevIdx) => {
      if (nextIdx !== prevIdx && nextIdx >= 0) {
        runOnJS(setSelectedIdx)(nextIdx);
      }
    },
    [pressState],
  );

  const savingsCommitments = useMemo<SavingsCommitmentDTO[]>(
    () =>
      savingsGoals
        .filter(
          (g) => g.deletedAt === null && g.status === 'active' && g.currencyCode === primaryCurrency,
        )
        .map((g) => ({
          goalId: g.id,
          name: g.name,
          targetAmountMinor: g.targetAmountMinor,
          currentSavedMinor: g.currentSavedMinor,
          remainingToGoalMinor: Math.max(0, g.targetAmountMinor - g.currentSavedMinor),
          monthlyContributionTargetMinor: g.monthlyContributionTargetMinor,
          targetDate: g.targetDate,
          currencyCode: g.currencyCode,
        })),
    [savingsGoals, primaryCurrency],
  );

  const simulationResult = useMemo(() => {
    if (!activeForecast) return null;
    return runFutureSimulation({
      baselineForecast: activeForecast,
      savingsGoals: savingsCommitments,
      adjustments,
    });
  }, [activeForecast, savingsCommitments, adjustments]);

  const chartData = useMemo(() => {
    if (!simulationResult || !activeForecast) return [];
    const baseEst = activeForecast.currentMonthRemainder.estimatedEndOfBaseMonthBalanceMinor;
    const baseRow = {
      index: 0,
      label: formatMonthLabel(activeForecast.baseMonth).slice(0, 3),
      month: activeForecast.baseMonth,
      baselineEndingBalanceMinor: baseEst,
      simulatedEndingBalanceMinor: baseEst,
      balanceDeltaMinor: 0,
    };
    const rows = simulationResult.monthlyComparisons.map((m, idx) => ({
      index: idx + 1,
      label: formatMonthLabel(m.month).slice(0, 3),
      month: m.month,
      baselineEndingBalanceMinor: m.baselineEndingBalanceMinor,
      simulatedEndingBalanceMinor: m.simulatedEndingBalanceMinor,
      balanceDeltaMinor: m.balanceDeltaMinor,
    }));
    return [baseRow, ...rows];
  }, [simulationResult, activeForecast]);

  const domainY = useMemo<[number, number]>(() => {
    const first = chartData[0];
    if (!first) return [0, 100_000];
    let minVal = Math.min(first.baselineEndingBalanceMinor, first.simulatedEndingBalanceMinor);
    let maxVal = Math.max(first.baselineEndingBalanceMinor, first.simulatedEndingBalanceMinor);
    for (const row of chartData) {
      minVal = Math.min(minVal, row.baselineEndingBalanceMinor, row.simulatedEndingBalanceMinor);
      maxVal = Math.max(maxVal, row.baselineEndingBalanceMinor, row.simulatedEndingBalanceMinor);
    }
    if (minVal === maxVal) {
      return [minVal - 10_000, maxVal + 10_000];
    }
    const pad = Math.max(1000, Math.ceil((maxVal - minVal) * 0.15));
    return [minVal - pad, maxVal + pad];
  }, [chartData]);

  const activeDatum =
    selectedIdx !== null && selectedIdx >= 0 && selectedIdx < chartData.length
      ? chartData[selectedIdx] ?? null
      : null;

  const handleSaveAdjustment = (next: ScenarioAdjustment) => {
    setAdjustments((prev) => {
      const idx = prev.findIndex((item) => item.id === next.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = next;
        return copy;
      }
      return [...prev, next];
    });
  };

  const applyStarterPreset = (preset: 'salary20' | 'cutVar20' | 'bigPurchase') => {
    if (preset === 'salary20') {
      setAdjustments([
        {
          id: 'preset-salary-20',
          kind: 'salary_change',
          label: '+20% Recurring Income',
          mode: 'percent_bps',
          target: 'recurring_income',
          deltaBps: 2000,
          startMonthIndex: 0,
        },
      ]);
    } else if (preset === 'cutVar20') {
      setAdjustments([
        {
          id: 'preset-cut-20',
          kind: 'expense_delta',
          label: 'Cut Variable Expenses 20%',
          mode: 'percent_bps',
          categoryId: null,
          deltaBps: -2000,
          startMonthIndex: 0,
        },
      ]);
    } else {
      setAdjustments([
        {
          id: 'preset-purchase',
          kind: 'large_planned_purchase',
          label: 'Major Purchase (LKR 150,000)',
          amountMinor: 15_000_000,
          targetMonthIndex: 0,
          fundingSource: 'available_cash',
          categoryId: null,
        },
      ]);
    }
  };

  const handleHorizonChange = (h: ForecastHorizonMonths) => {
    setSelectedIdx(null);
    void refreshForecasts({ horizonMonths: h }).catch(() => {});
  };

  const isNegativeRisk = (simulationResult?.lowestSimulatedBalanceMinor ?? 0) < 0;

  return (
    <ScreenShell
      title="Future Simulator"
      subtitle="Test what-if changes safely in memory"
    >
      {/* Persistent Simulation Banner */}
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
        <Ionicons name="shield-checkmark" size={18} color={tokens.colors.info} />
        <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
          Simulation only — does not alter your accounts, budgets, or transactions.
        </Text>
      </View>

      {/* Horizon & Reset Bar */}
      <View style={styles.horizonResetRow}>
        <View
          style={[
            styles.horizonGroup,
            {
              backgroundColor: tokens.colors.bgSurfaceMuted,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
            },
          ]}
        >
          {HORIZONS.map((h) => {
            const active = forecastHorizon === h;
            return (
              <Pressable
                key={h}
                onPress={() => handleHorizonChange(h)}
                hitSlop={4}
                style={[
                  styles.horizonPill,
                  active ? tokens.elevation.sm : undefined,
                  {
                    backgroundColor: active ? tokens.colors.bgSurface : 'transparent',
                    borderRadius: tokens.radius.sm,
                  },
                ]}
              >
                <Text
                  style={[
                    tokens.typography.caption,
                    {
                      color: active ? tokens.colors.brandPrimary : tokens.colors.textSecondary,
                      fontWeight: '700',
                    },
                  ]}
                >
                  {h}M
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          disabled={adjustments.length === 0}
          onPress={() => setAdjustments([])}
          hitSlop={4}
          style={[
            styles.resetBtn,
            {
              backgroundColor: tokens.colors.bgSurfaceMuted,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
              opacity: adjustments.length === 0 ? 0.45 : 1,
            },
          ]}
        >
          <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '600' }]}>
            Reset Scenario
          </Text>
        </Pressable>
      </View>

      {adjustments.length === 0 ? (
        <View style={styles.presetRow}>
          {[
            { key: 'salary20', label: '+20% Salary' },
            { key: 'cutVar20', label: 'Cut Variable 20%' },
            { key: 'bigPurchase', label: 'New Purchase' },
          ].map((preset) => (
            <Pressable
              key={preset.key}
              onPress={() =>
                applyStarterPreset(preset.key as 'salary20' | 'cutVar20' | 'bigPurchase')
              }
              hitSlop={4}
              style={[
                styles.presetChip,
                {
                  backgroundColor: tokens.colors.brandPrimarySoft,
                  borderRadius: tokens.radius.full,
                },
              ]}
            >
              <Text style={[tokens.typography.caption, { color: selectedTextColor, fontWeight: '700' }]}>
                {preset.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {!simulationResult || !activeForecast ? (
        <View
          style={[
            tokens.elevation.sm,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.xl,
              alignItems: 'center',
              gap: tokens.spacing.sm,
            },
          ]}
        >
          <Ionicons name="analytics-outline" size={28} color={tokens.colors.brandPrimary} />
          <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
            {isForecastLoading ? 'Preparing baseline forecast…' : 'Loading simulator…'}
          </Text>
        </View>
      ) : (
        <>
          {/* Risk Flag Banners */}
          {simulationResult.riskFlags.map((flag, idx) => {
            const isCritical = flag.severity === 'critical';
            const bg = isCritical ? tokens.colors.expenseBg : tokens.colors.warningBg;
            const border = isCritical ? tokens.colors.expense : tokens.colors.warning;
            return (
              <View
                key={`${flag.code}-${idx}`}
                style={[
                  styles.riskBanner,
                  {
                    backgroundColor: bg,
                    borderColor: border,
                    borderWidth: isCritical ? 2 : 1,
                    borderRadius: tokens.radius.md,
                    padding: tokens.spacing.md,
                  },
                ]}
              >
                <Ionicons
                  name={isCritical ? 'alert-circle' : 'warning'}
                  size={20}
                  color={border}
                  style={{ marginTop: 1 }}
                />
                <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                  {flag.code === 'NEGATIVE_BALANCE_RISK'
                    ? `Negative Balance Risk: Projected balance drops to ${formatMinorAmount(
                        simulationResult.lowestSimulatedBalanceMinor,
                        {
                          currencyCode: simulationResult.currencyCode,
                          signMode: 'arithmetic',
                          masked: balancesMasked,
                        },
                      )} in ${formatMonthLabel(simulationResult.lowestSimulatedBalanceMonth)}.`
                    : flag.message}
                </Text>
              </View>
            );
          })}

          {/* Baseline vs Simulated Comparison Card */}
          <View
            style={[
              tokens.elevation.sm,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
                gap: tokens.spacing.md,
              },
            ]}
          >
            <View style={styles.cardHeader}>
              <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
                Baseline vs Simulated
              </Text>
              <View style={styles.legendRow}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDash, { borderColor: tokens.colors.textMuted }]} />
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Baseline
                  </Text>
                </View>
                <View style={styles.legendItem}>
                  <View
                    style={[
                      styles.legendSolid,
                      {
                        backgroundColor: isNegativeRisk
                          ? tokens.colors.expense
                          : tokens.colors.brandPrimary,
                      },
                    ]}
                  />
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Simulated
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.deltaStrip}>
              <View
                style={[
                  styles.deltaTile,
                  { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md },
                ]}
              >
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Simulated Ending
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[
                    tokens.typography.monoAmountMd,
                    { color: isNegativeRisk ? tokens.colors.expense : tokens.colors.textPrimary },
                  ]}
                >
                  {formatMinorAmount(simulationResult.simulatedEndingBalanceMinor, {
                    currencyCode: simulationResult.currencyCode,
                    showDecimals,
                    masked: balancesMasked,
                  })}
                </Text>
              </View>

              <View
                style={[
                  styles.deltaTile,
                  {
                    backgroundColor:
                      simulationResult.endingBalanceDeltaMinor >= 0
                        ? tokens.colors.incomeBg
                        : tokens.colors.expenseBg,
                    borderRadius: tokens.radius.md,
                  },
                ]}
              >
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  vs. Baseline
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[
                    tokens.typography.monoAmountMd,
                    {
                      color:
                        simulationResult.endingBalanceDeltaMinor >= 0
                          ? tokens.colors.income
                          : tokens.colors.expense,
                    },
                  ]}
                >
                  {formatMinorAmount(simulationResult.endingBalanceDeltaMinor, {
                    currencyCode: simulationResult.currencyCode,
                    signMode: 'arithmetic',
                    showDecimals,
                    masked: balancesMasked,
                  })}
                </Text>
              </View>

              <View
                style={[
                  styles.deltaTile,
                  { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md },
                ]}
              >
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Savings Delta
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[tokens.typography.monoAmountMd, { color: tokens.colors.brandPrimary }]}
                >
                  {formatMinorAmount(simulationResult.totalSavingsDeltaMinor, {
                    currencyCode: simulationResult.currencyCode,
                    signMode: 'arithmetic',
                    showDecimals,
                    masked: balancesMasked,
                  })}
                </Text>
              </View>
            </View>

            {activeDatum ? (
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
                    {formatMonthLabel(activeDatum.month)}
                  </Text>
                  <Pressable onPress={() => setSelectedIdx(null)} hitSlop={8}>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
                      Dismiss
                    </Text>
                  </Pressable>
                </View>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Baseline:{' '}
                  {formatMinorAmount(activeDatum.baselineEndingBalanceMinor, {
                    currencyCode: simulationResult.currencyCode,
                    showDecimals: false,
                    masked: balancesMasked,
                  })}{' '}
                  • Simulated:{' '}
                  {formatMinorAmount(activeDatum.simulatedEndingBalanceMinor, {
                    currencyCode: simulationResult.currencyCode,
                    showDecimals: false,
                    masked: balancesMasked,
                  })}{' '}
                  (
                  {formatMinorAmount(activeDatum.balanceDeltaMinor, {
                    currencyCode: simulationResult.currencyCode,
                    signMode: 'arithmetic',
                    showDecimals: false,
                    masked: balancesMasked,
                  })}
                  )
                </Text>
              </View>
            ) : null}

            {chartData.length >= 2 ? (
              <View style={{ height: 200, width: '100%' }}>
                <CartesianChart
                  data={chartData}
                  xKey="index"
                  yKeys={['baselineEndingBalanceMinor', 'simulatedEndingBalanceMinor']}
                  domain={{ y: domainY }}
                  domainPadding={{ left: 16, right: 16, top: 14, bottom: 10 }}
                  chartPressState={pressState}
                  xAxis={{
                    font: axisFont,
                    lineColor: 'transparent',
                    lineWidth: 0,
                    labelColor: tokens.colors.textMuted,
                    tickCount: Math.min(6, chartData.length),
                    formatXLabel: (val) => {
                      const row = chartData[Math.round(Number(val))];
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
                              currencyCode: simulationResult.currencyCode,
                              compact: true,
                              labelStyle: 'none',
                            }),
                    },
                  ]}
                >
                  {({ points }) => (
                    <>
                      <Line
                        points={points.baselineEndingBalanceMinor}
                        color={tokens.colors.textMuted}
                        strokeWidth={1.75}
                        animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                      >
                        <DashPathEffect intervals={[5, 4]} />
                      </Line>
                      <Line
                        points={points.simulatedEndingBalanceMinor}
                        color={isNegativeRisk ? tokens.colors.expense : tokens.colors.brandPrimary}
                        strokeWidth={2.5}
                        animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                      />
                    </>
                  )}
                </CartesianChart>
              </View>
            ) : null}
          </View>

          {/* Goal ETA Impact Cards */}
          {simulationResult.goalImpacts.length > 0 ? (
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
              <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                SAVINGS GOAL ETA IMPACTS
              </Text>
              {simulationResult.goalImpacts.map((impact) => {
                const baseText =
                  impact.baselineEstimatedMonthsToGoal !== null
                    ? `${impact.baselineEstimatedMonthsToGoal} mos`
                    : 'No rate';
                const simText =
                  impact.simulatedEstimatedMonthsToGoal !== null
                    ? `${impact.simulatedEstimatedMonthsToGoal} mos`
                    : 'No rate';
                const delta = impact.deltaMonths;
                const badgeBg =
                  delta !== null && delta < 0
                    ? tokens.colors.incomeBg
                    : delta !== null && delta > 0
                      ? tokens.colors.expenseBg
                      : tokens.colors.bgSurfaceMuted;
                const badgeColor =
                  delta !== null && delta < 0
                    ? tokens.colors.income
                    : delta !== null && delta > 0
                      ? tokens.colors.expense
                      : tokens.colors.textSecondary;
                const deltaLabel =
                  delta === null || delta === 0
                    ? 'Unchanged'
                    : delta < 0
                      ? `${Math.abs(delta)} mos faster`
                      : `${delta} mos delayed`;

                return (
                  <View
                    key={impact.goalId}
                    style={[
                      styles.goalImpactRow,
                      {
                        backgroundColor: tokens.colors.bgSurfaceMuted,
                        borderRadius: tokens.radius.md,
                        padding: tokens.spacing.md,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                        {impact.goalName}
                      </Text>
                      <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                        {baseText} → {simText}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.etaDeltaPill,
                        { backgroundColor: badgeBg, borderRadius: tokens.radius.full },
                      ]}
                    >
                      <Text style={[tokens.typography.caption, { color: badgeColor, fontWeight: '700' }]}>
                        {deltaLabel}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          {/* Active Adjustments List */}
          <View style={{ gap: tokens.spacing.sm }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              ACTIVE WHAT-IF SCENARIOS ({adjustments.length})
            </Text>

            {adjustments.length === 0 ? (
              <View
                style={[
                  tokens.elevation.sm,
                  {
                    backgroundColor: tokens.colors.bgSurface,
                    borderRadius: tokens.radius.lg,
                    padding: tokens.spacing.lg,
                    gap: 4,
                  },
                ]}
              >
                <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  No adjustments added yet
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Tap a quick preset above or add a custom salary, expense, loan, or purchase change.
                </Text>
              </View>
            ) : (
              adjustments.map((adj) => (
                <View
                  key={adj.id}
                  style={[
                    tokens.elevation.sm,
                    styles.adjCard,
                    {
                      backgroundColor: tokens.colors.bgSurface,
                      borderRadius: tokens.radius.lg,
                      padding: tokens.spacing.md,
                    },
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                      {adj.label}
                    </Text>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                      Type: {adj.kind.replace(/_/g, ' ')}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityLabel={`Edit ${adj.label}`}
                    onPress={() => {
                      setEditingAdjustment(adj);
                      setSheetOpen(true);
                    }}
                    hitSlop={4}
                    style={[
                      styles.iconActionBtn,
                      { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md },
                    ]}
                  >
                    <Ionicons name="pencil-outline" size={18} color={tokens.colors.textPrimary} />
                  </Pressable>
                  <Pressable
                    accessibilityLabel={`Remove ${adj.label}`}
                    onPress={() =>
                      setAdjustments((prev) => prev.filter((item) => item.id !== adj.id))
                    }
                    hitSlop={4}
                    style={[
                      styles.iconActionBtn,
                      { backgroundColor: tokens.colors.expenseBg, borderRadius: tokens.radius.md },
                    ]}
                  >
                    <Ionicons name="trash-outline" size={18} color={tokens.colors.expense} />
                  </Pressable>
                </View>
              ))
            )}
          </View>

          <PrimaryButton
            label="+ Add What-If Scenario"
            onPress={() => {
              setEditingAdjustment(null);
              setSheetOpen(true);
            }}
            style={{ width: '100%' }}
          />
        </>
      )}

      {activeForecast ? (
        <AddAdjustmentSheet
          visible={sheetOpen}
          currencyCode={activeForecast.currencyCode}
          horizonMonths={forecastHorizon}
          baseMonth={activeForecast.baseMonth}
          categories={categories}
          savingsGoals={savingsGoals}
          editingAdjustment={editingAdjustment}
          onSave={handleSaveAdjustment}
          onClose={() => {
            setSheetOpen(false);
            setEditingAdjustment(null);
          }}
        />
      ) : null}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  horizonResetRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  horizonGroup: {
    flex: 1,
    minHeight: 52,
    flexDirection: 'row',
    padding: 3,
    borderWidth: 1,
    gap: 2,
  },
  horizonPill: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  resetBtn: { minHeight: 48, paddingHorizontal: 14, borderWidth: 1, justifyContent: 'center' },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetChip: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center' },
  riskBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  legendRow: { flexDirection: 'row', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDash: { width: 14, borderTopWidth: 2, borderStyle: 'dashed' },
  legendSolid: { width: 14, height: 3, borderRadius: 2 },
  deltaStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  deltaTile: { flex: 1, minWidth: 96, padding: 10, gap: 2 },
  tooltipCard: { borderWidth: 1, gap: 4 },
  tooltipHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  goalImpactRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  etaDeltaPill: { paddingHorizontal: 10, paddingVertical: 4 },
  adjCard: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconActionBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
