import React, { useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { DashPathEffect, matchFont } from '@shopify/react-native-skia';
import { runOnJS, useAnimatedReaction } from 'react-native-reanimated';
import {
  ForecastAssumptionsSheet,
  PrimaryButton,
  ScreenShell,
  getConfidenceBadgeStyle,
} from '@/components';
import {
  createLocalInsightProvider,
  type FinancialInsightCard,
  type ForecastHorizonMonths,
} from '@/services';
import { Area, CartesianChart, Line, useChartPressState } from '@/services/charts';
import { useAppStore } from '@/store';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import { formatDisplayDate, formatMinorAmount, formatMonthLabel } from '@/utils';

const HORIZONS: ReadonlyArray<ForecastHorizonMonths> = [1, 3, 6, 12];

export default function FinancialForecastScreen() {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const router = useRouter();

  const forecastHorizon = useAppStore((s) => s.forecastHorizon);
  const activeForecast = useAppStore((s) => s.activeForecast);
  const isForecastLoading = useAppStore((s) => s.isForecastLoading);
  const refreshForecasts = useAppStore((s) => s.refreshForecasts);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const isDbReady = useAppStore((s) => s.isDbReady);

  const [categoryKindFilter, setCategoryKindFilter] = useState<'expense' | 'income'>('expense');
  const [assumptionsOpen, setAssumptionsOpen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [selectedPointIdx, setSelectedPointIdx] = useState<number | null>(null);
  const [insights, setInsights] = useState<FinancialInsightCard[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const localInsightProvider = useMemo(() => createLocalInsightProvider(), []);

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
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setLoadError(null);
      refreshForecasts({ horizonMonths: forecastHorizon }).catch((err: unknown) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Could not compute cashflow forecast.');
        }
      });
    });
    return () => {
      active = false;
    };
  }, [isDbReady, forecastHorizon, refreshForecasts]);

  useEffect(() => {
    let active = true;
    if (!activeForecast) {
      void Promise.resolve().then(() => {
        if (active) setInsights([]);
      });
      return () => {
        active = false;
      };
    }
    localInsightProvider
      .generateInsights({ forecast: activeForecast, cloudOptInEnabled: false })
      .then((cards) => {
        if (active) setInsights(cards);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeForecast, localInsightProvider]);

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
    y: { endingBalanceMinor: 0 },
  });

  useAnimatedReaction(
    () => (pressState.isActive.value ? pressState.matchedIndex.value : -1),
    (nextIdx, prevIdx) => {
      if (nextIdx !== prevIdx && nextIdx >= 0) {
        runOnJS(setSelectedPointIdx)(nextIdx);
      }
    },
    [pressState],
  );

  const trajectoryPoints = useMemo(() => {
    if (!activeForecast) return [];
    const baseRow = {
      index: 0,
      label: formatMonthLabel(activeForecast.baseMonth).slice(0, 3),
      month: activeForecast.baseMonth,
      isProjection: false,
      projectedIncomeMinor: 0,
      projectedExpenseMinor: 0,
      projectedNetMinor: activeForecast.currentMonthRemainder.remainderNetMinor,
      endingBalanceMinor: activeForecast.currentMonthRemainder.estimatedEndOfBaseMonthBalanceMinor,
    };
    const futureRows = activeForecast.monthlyForecasts.map((m, i) => ({
      index: i + 1,
      label: formatMonthLabel(m.month).slice(0, 3),
      month: m.month,
      isProjection: true,
      projectedIncomeMinor: m.projectedIncomeMinor,
      projectedExpenseMinor: m.projectedExpenseMinor,
      projectedNetMinor: m.projectedNetMinor,
      endingBalanceMinor: m.endingBalanceMinor,
    }));
    return [baseRow, ...futureRows];
  }, [activeForecast]);

  const domainY = useMemo<[number, number]>(() => {
    const first = trajectoryPoints[0];
    if (!first) return [0, 100_000];
    let minVal = first.endingBalanceMinor;
    let maxVal = first.endingBalanceMinor;
    for (const pt of trajectoryPoints) {
      if (pt.endingBalanceMinor < minVal) minVal = pt.endingBalanceMinor;
      if (pt.endingBalanceMinor > maxVal) maxVal = pt.endingBalanceMinor;
    }
    if (minVal === maxVal) {
      return [minVal - 10_000, maxVal + 10_000];
    }
    const pad = Math.max(1000, Math.ceil((maxVal - minVal) * 0.15));
    return [minVal - pad, maxVal + pad];
  }, [trajectoryPoints]);

  const selectedTrajectoryPoint =
    selectedPointIdx !== null && selectedPointIdx >= 0 && selectedPointIdx < trajectoryPoints.length
      ? trajectoryPoints[selectedPointIdx] ?? null
      : null;

  const filteredCategories = useMemo(() => {
    if (!activeForecast) return [];
    return activeForecast.categoryTotals
      .filter((c) => c.kind === categoryKindFilter && c.projectedTotalMinor > 0)
      .sort((a, b) => b.projectedTotalMinor - a.projectedTotalMinor);
  }, [activeForecast, categoryKindFilter]);

  const handleSelectHorizon = (horizon: ForecastHorizonMonths) => {
    setSelectedPointIdx(null);
    void refreshForecasts({ horizonMonths: horizon }).catch((err: unknown) => {
      setLoadError(err instanceof Error ? err.message : 'Failed to update forecast horizon.');
    });
  };

  const confidenceBadge = activeForecast
    ? getConfidenceBadgeStyle(activeForecast.confidence.label, tokens.colors)
    : null;

  return (
    <ScreenShell
      title="Financial Forecast"
      subtitle="On-device projections with double-counting prevention"
    >
      {/* Horizon Selector */}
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
        {HORIZONS.map((h) => {
          const active = forecastHorizon === h;
          return (
            <Pressable
              key={h}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => handleSelectHorizon(h)}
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
                minimumFontScale={0.8}
                maxFontSizeMultiplier={1.35}
                style={[
                  tokens.typography.buttonLabel,
                  {
                    color: active ? tokens.colors.forecast : tokens.colors.textSecondary,
                    flexShrink: 1,
                    textAlign: 'center',
                  },
                ]}
              >
                {h}M
              </Text>
            </Pressable>
          );
        })}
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

      {!activeForecast ? (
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
          <Ionicons name="sparkles-outline" size={28} color={tokens.colors.forecast} />
          <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
            {isForecastLoading ? 'Generating deterministic forecast…' : 'Preparing forecast…'}
          </Text>
        </View>
      ) : (
        <>
          {/* 2x2 Projected KPI Grid */}
          <View style={styles.kpiGrid}>
            <View
              style={[
                styles.kpiCard,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderColor: tokens.colors.forecast,
                  borderRadius: tokens.radius.lg,
                },
              ]}
            >
              <View style={styles.kpiHeader}>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Projected Income
                </Text>
                <View style={[styles.tinyTag, { backgroundColor: tokens.colors.forecastBg }]}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: tokens.colors.forecast }}>
                    Projected
                  </Text>
                </View>
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[tokens.typography.monoAmountMd, { color: tokens.colors.income }]}
              >
                {formatMinorAmount(activeForecast.projectedIncomeMinor, {
                  currencyCode: activeForecast.currencyCode,
                  showDecimals,
                  masked: balancesMasked,
                })}
              </Text>
            </View>

            <View
              style={[
                styles.kpiCard,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderColor: tokens.colors.forecast,
                  borderRadius: tokens.radius.lg,
                },
              ]}
            >
              <View style={styles.kpiHeader}>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Projected Expenses
                </Text>
                <View style={[styles.tinyTag, { backgroundColor: tokens.colors.forecastBg }]}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: tokens.colors.forecast }}>
                    Projected
                  </Text>
                </View>
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[tokens.typography.monoAmountMd, { color: tokens.colors.expense }]}
              >
                {formatMinorAmount(activeForecast.projectedExpenseMinor, {
                  currencyCode: activeForecast.currencyCode,
                  showDecimals,
                  masked: balancesMasked,
                })}
              </Text>
            </View>

            <View
              style={[
                styles.kpiCard,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderColor: tokens.colors.forecast,
                  borderRadius: tokens.radius.lg,
                },
              ]}
            >
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Projected Net Cashflow
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[
                  tokens.typography.monoAmountMd,
                  {
                    color:
                      activeForecast.projectedNetMinor >= 0
                        ? tokens.colors.income
                        : tokens.colors.expense,
                  },
                ]}
              >
                {formatMinorAmount(activeForecast.projectedNetMinor, {
                  currencyCode: activeForecast.currencyCode,
                  signMode: 'arithmetic',
                  showDecimals,
                  masked: balancesMasked,
                })}
              </Text>
            </View>

            <View
              style={[
                styles.kpiCard,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderColor: tokens.colors.forecast,
                  borderRadius: tokens.radius.lg,
                },
              ]}
            >
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Expected Savings
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[tokens.typography.monoAmountMd, { color: tokens.colors.brandPrimary }]}
              >
                {formatMinorAmount(activeForecast.projectedSavingsMinor, {
                  currencyCode: activeForecast.currencyCode,
                  showDecimals,
                  masked: balancesMasked,
                })}
              </Text>
            </View>
          </View>

          {/* Ending Balance & Confidence Strip */}
          <View
            style={[
              styles.dashedForecastCard,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.forecast,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
                gap: tokens.spacing.sm,
              },
            ]}
          >
            <View style={styles.balanceStripTop}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Projected Ending Balance ({forecastHorizon}M)
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[
                    tokens.typography.monoAmountLg,
                    {
                      color:
                        activeForecast.projectedEndingBalanceMinor >= 0
                          ? tokens.colors.textPrimary
                          : tokens.colors.expense,
                    },
                  ]}
                >
                  {formatMinorAmount(activeForecast.projectedEndingBalanceMinor, {
                    currencyCode: activeForecast.currencyCode,
                    showDecimals,
                    masked: balancesMasked,
                  })}
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  From Starting Total{' '}
                  {formatMinorAmount(activeForecast.startingTotalBalanceMinor, {
                    currencyCode: activeForecast.currencyCode,
                    showDecimals: false,
                    masked: balancesMasked,
                  })}{' '}
                  • Net{' '}
                  {formatMinorAmount(activeForecast.projectedNetMinor, {
                    currencyCode: activeForecast.currencyCode,
                    signMode: 'arithmetic',
                    showDecimals: false,
                    masked: balancesMasked,
                  })}
                </Text>
              </View>
            </View>

            <View style={styles.confidenceActionRow}>
              {confidenceBadge ? (
                <Pressable
                  onPress={() => setAssumptionsOpen(true)}
                  hitSlop={4}
                  style={[
                    styles.confidenceBtn,
                    {
                      backgroundColor: confidenceBadge.bg,
                      borderRadius: tokens.radius.full,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[tokens.typography.caption, { color: confidenceBadge.color, fontWeight: '700' }]}
                  >
                    {activeForecast.confidence.label} ({Math.round(activeForecast.confidence.totalScoreBps / 100)}%) • How this is calculated →
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => router.push('/simulator')}
                hitSlop={4}
                style={[
                  styles.simQuickBtn,
                  {
                    backgroundColor: tokens.colors.brandPrimarySoft,
                    borderRadius: tokens.radius.md,
                  },
                ]}
              >
                <Ionicons name="analytics-outline" size={16} color={selectedTextColor} />
                <Text style={[tokens.typography.caption, { color: selectedTextColor, fontWeight: '700' }]}>
                  Test What-If →
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Projected Balance Trajectory Chart */}
          <View
            style={[
              styles.dashedForecastCard,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.forecast,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
                gap: tokens.spacing.sm,
              },
            ]}
          >
            <View style={styles.chartHeader}>
              <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
                Projected Balance Trajectory
              </Text>
              <View style={[styles.tinyTag, { backgroundColor: tokens.colors.forecastBg }]}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.colors.forecast }}>
                  Dashed = Projected
                </Text>
              </View>
            </View>

            {selectedTrajectoryPoint ? (
              <View
                style={[
                  styles.tooltipCard,
                  {
                    backgroundColor: tokens.colors.bgSurfaceElevated,
                    borderColor: tokens.colors.forecast,
                    borderRadius: tokens.radius.md,
                    padding: tokens.spacing.sm,
                  },
                ]}
              >
                <View style={styles.tooltipTop}>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.forecast, fontWeight: '700' }]}>
                    {formatMonthLabel(selectedTrajectoryPoint.month)}
                    {selectedTrajectoryPoint.isProjection ? ' (Projected)' : ' (Base Est.)'}
                  </Text>
                  <Pressable onPress={() => setSelectedPointIdx(null)} hitSlop={8}>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
                      Dismiss
                    </Text>
                  </Pressable>
                </View>
                <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                  Ending:{' '}
                  {formatMinorAmount(selectedTrajectoryPoint.endingBalanceMinor, {
                    currencyCode: activeForecast.currencyCode,
                    showDecimals,
                    masked: balancesMasked,
                  })}
                </Text>
                {selectedTrajectoryPoint.isProjection ? (
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Income:{' '}
                    {formatMinorAmount(selectedTrajectoryPoint.projectedIncomeMinor, {
                      currencyCode: activeForecast.currencyCode,
                      showDecimals: false,
                      masked: balancesMasked,
                    })}{' '}
                    • Expense:{' '}
                    {formatMinorAmount(selectedTrajectoryPoint.projectedExpenseMinor, {
                      currencyCode: activeForecast.currencyCode,
                      showDecimals: false,
                      masked: balancesMasked,
                    })}{' '}
                    • Net:{' '}
                    {formatMinorAmount(selectedTrajectoryPoint.projectedNetMinor, {
                      currencyCode: activeForecast.currencyCode,
                      signMode: 'arithmetic',
                      showDecimals: false,
                      masked: balancesMasked,
                    })}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {trajectoryPoints.length >= 2 ? (
              <View style={{ height: 205, width: '100%' }}>
                <CartesianChart
                  data={trajectoryPoints}
                  xKey="index"
                  yKeys={['endingBalanceMinor']}
                  domain={{ y: domainY }}
                  domainPadding={{ left: 18, right: 18, top: 14, bottom: 10 }}
                  chartPressState={pressState}
                  xAxis={{
                    font: axisFont,
                    lineColor: 'transparent',
                    lineWidth: 0,
                    labelColor: tokens.colors.textMuted,
                    tickCount: Math.min(6, trajectoryPoints.length),
                    formatXLabel: (val) => {
                      const pt = trajectoryPoints[Math.round(Number(val))];
                      return pt ? pt.label : '';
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
                              currencyCode: activeForecast.currencyCode,
                              compact: true,
                              labelStyle: 'none',
                            }),
                    },
                  ]}
                >
                  {({ points, chartBounds }) => (
                    <>
                      <Area
                        points={points.endingBalanceMinor}
                        y0={chartBounds.bottom}
                        color={tokens.colors.forecast}
                        opacity={0.14}
                        animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                      />
                      <Line
                        points={points.endingBalanceMinor}
                        color={tokens.colors.forecast}
                        strokeWidth={2.5}
                        animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                      >
                        <DashPathEffect intervals={[6, 4]} />
                      </Line>
                    </>
                  )}
                </CartesianChart>
              </View>
            ) : null}
          </View>

          {/* On-Device Intelligence Insights */}
          {insights.length > 0 ? (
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
              <View style={styles.chartHeader}>
                <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
                  Financial Insights
                </Text>
                <View style={[styles.tinyTag, { backgroundColor: tokens.colors.bgSurfaceMuted }]}>
                  <Text style={{ fontSize: 10, fontWeight: '600', color: tokens.colors.textSecondary }}>
                    On-Device
                  </Text>
                </View>
              </View>

              {insights.map((card) => {
                const isRisk = card.category === 'risk';
                return (
                  <View
                    key={card.id}
                    style={[
                      styles.insightItem,
                      {
                        backgroundColor: isRisk
                          ? tokens.colors.warningBg
                          : tokens.colors.bgSurfaceMuted,
                        borderRadius: tokens.radius.md,
                        padding: tokens.spacing.md,
                      },
                    ]}
                  >
                    <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                      {card.title}
                    </Text>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                      {card.summary}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}

          {/* Category-Wise Projected Breakdown */}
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
            <View style={styles.chartHeader}>
              <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary, flex: 1 }]}>
                Category Projections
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
                {(['expense', 'income'] as const).map((kind) => {
                  const active = categoryKindFilter === kind;
                  return (
                    <Pressable
                      key={kind}
                      onPress={() => setCategoryKindFilter(kind)}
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
                        {kind === 'expense' ? 'Expenses' : 'Income'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {filteredCategories.length === 0 ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                No projected {categoryKindFilter} categories in this {forecastHorizon}-month window.
              </Text>
            ) : (
              filteredCategories.map((cat, idx) => (
                <View
                  key={cat.categoryId}
                  style={[
                    styles.catRow,
                    {
                      borderBottomWidth: idx < filteredCategories.length - 1 ? 1 : 0,
                      borderBottomColor: tokens.colors.borderSubtle,
                    },
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                      {cat.categoryName}
                    </Text>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                      Scheduled Recurring:{' '}
                      {formatMinorAmount(cat.projectedRecurringMinor, {
                        currencyCode: activeForecast.currencyCode,
                        showDecimals: false,
                        masked: balancesMasked,
                      })}{' '}
                      + Est. Variable:{' '}
                      {formatMinorAmount(cat.projectedVariableMinor, {
                        currencyCode: activeForecast.currencyCode,
                        showDecimals: false,
                        masked: balancesMasked,
                      })}
                    </Text>
                  </View>
                  <Text style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary }]}>
                    {formatMinorAmount(cat.projectedTotalMinor, {
                      currencyCode: activeForecast.currencyCode,
                      showDecimals,
                      masked: balancesMasked,
                    })}
                  </Text>
                </View>
              ))
            )}
          </View>

          {/* Upcoming Commitments Grouped by Month */}
          <View style={{ gap: tokens.spacing.sm }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              UPCOMING RECURRING & LOAN COMMITMENTS
            </Text>

            {activeForecast.monthlyForecasts.every((m) => m.scheduledItems.length === 0) ? (
              <View
                style={[
                  styles.dashedForecastCard,
                  {
                    backgroundColor: tokens.colors.bgSurface,
                    borderColor: tokens.colors.borderStrong,
                    borderRadius: tokens.radius.lg,
                    padding: tokens.spacing.lg,
                  },
                ]}
              >
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  No unpaid recurring bills or active loan installments scheduled across this horizon.
                </Text>
              </View>
            ) : (
              activeForecast.monthlyForecasts.map((m) => {
                if (m.scheduledItems.length === 0) return null;
                return (
                  <View
                    key={m.month}
                    style={[
                      styles.dashedForecastCard,
                      {
                        backgroundColor: tokens.colors.bgSurface,
                        borderColor: tokens.colors.forecast,
                        borderRadius: tokens.radius.lg,
                        padding: tokens.spacing.lg,
                        gap: tokens.spacing.sm,
                      },
                    ]}
                  >
                    <Text style={[tokens.typography.heading3, { color: tokens.colors.forecast }]}>
                      {formatMonthLabel(m.month)}
                    </Text>

                    {m.scheduledItems.map((item, idx) => (
                      <View
                        key={`${item.sourceId}-${item.dueDate}-${idx}`}
                        style={[
                          styles.commitRow,
                          {
                            borderTopWidth: 1,
                            borderTopColor: tokens.colors.borderSubtle,
                          },
                        ]}
                      >
                        <View style={{ flex: 1, gap: 3 }}>
                          <Text
                            numberOfLines={1}
                            style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}
                          >
                            {item.title}
                          </Text>
                          <View style={styles.commitMetaRow}>
                            <View
                              style={[
                                styles.tinyTag,
                                { backgroundColor: tokens.colors.forecastBg },
                              ]}
                            >
                              <Text style={{ fontSize: 10, fontWeight: '700', color: tokens.colors.forecast }}>
                                {item.source === 'recurring_rule' ? 'Recurring' : 'Loan Installment'}
                              </Text>
                            </View>
                            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                              Due {formatDisplayDate(item.dueDate)}
                            </Text>
                          </View>
                        </View>
                        <Text
                          style={[
                            tokens.typography.monoAmountMd,
                            {
                              color:
                                item.type === 'income' ? tokens.colors.income : tokens.colors.expense,
                            },
                          ]}
                        >
                          {formatMinorAmount(
                            item.type === 'income' ? item.amountMinor : -item.amountMinor,
                            {
                              currencyCode: activeForecast.currencyCode,
                              signMode: 'arithmetic',
                              showDecimals,
                              masked: balancesMasked,
                            },
                          )}
                        </Text>
                      </View>
                    ))}
                  </View>
                );
              })
            )}
          </View>

          <PrimaryButton
            label="Test What-If Scenarios in Future Simulator →"
            onPress={() => router.push('/simulator')}
            style={{ width: '100%' }}
          />
        </>
      )}

      <ForecastAssumptionsSheet
        visible={assumptionsOpen}
        forecast={activeForecast}
        masked={balancesMasked}
        onOpenSimulator={() => router.push('/simulator')}
        onClose={() => setAssumptionsOpen(false)}
      />
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  segmentedTrack: { minHeight: 52, flexDirection: 'row', padding: 4, borderWidth: 1, gap: 4 },
  segmentedTab: { flex: 1, minHeight: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    padding: 12,
    gap: 6,
  },
  kpiHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  tinyTag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 9999 },
  dashedForecastCard: { borderWidth: 1.5, borderStyle: 'dashed' },
  balanceStripTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  confidenceActionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  confidenceBtn: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  simQuickBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  tooltipCard: { borderWidth: 1, gap: 4 },
  tooltipTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  insightItem: { gap: 4 },
  toggleTrack: { flexDirection: 'row', padding: 3, borderWidth: 1, gap: 2 },
  toggleBtn: { minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  commitRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10 },
  commitMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
