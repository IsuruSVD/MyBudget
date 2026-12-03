import React, { useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { DashPathEffect, matchFont } from '@shopify/react-native-skia';
import { runOnJS, useAnimatedReaction } from 'react-native-reanimated';
import { BarGroup, CartesianChart, Line, useChartPressState, type ChartSeriesDatum } from '@/services/charts';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { CurrencyCode } from '@/types';
import { formatMinorAmount, subtractMinor } from '@/utils';
import { PrimaryButton } from './Buttons';

export interface CashflowChartCardProps {
  data: readonly ChartSeriesDatum[];
  currencyCode: CurrencyCode;
  masked: boolean;
  hasAnyTransactions: boolean;
  onAddTransactionPress: () => void;
}

export function CashflowChartCard({
  data,
  currencyCode,
  masked,
  hasAnyTransactions,
  onAddTransactionPress,
}: CashflowChartCardProps) {
  const { tokens } = useTheme();
  const { width } = useWindowDimensions();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [chartMode, setChartMode] = useState<'bar' | 'line'>('bar');
  const [reduceMotion, setReduceMotion] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const { state: pressState } = useChartPressState({
    x: 0,
    y: { incomeMinor: 0, expenseMinor: 0 },
  });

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

  useAnimatedReaction(
    () => (pressState.isActive.value ? pressState.matchedIndex.value : -1),
    (nextIdx, prevIdx) => {
      if (nextIdx !== prevIdx && nextIdx >= 0) {
        runOnJS(setSelectedIndex)(nextIdx);
      }
    },
    [pressState],
  );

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

  const chartData = useMemo(() => data.map((item) => ({ ...item })), [data]);

  const maxSeriesMinor = useMemo(() => {
    let maxVal = 0;
    for (const row of chartData) {
      if (row.incomeMinor > maxVal) maxVal = row.incomeMinor;
      if (row.expenseMinor > maxVal) maxVal = row.expenseMinor;
    }
    return maxVal > 0 ? Math.ceil(maxVal * 1.15) : 100_000;
  }, [chartData]);

  const hasWindowActivity = useMemo(
    () => chartData.some((row) => row.incomeMinor > 0 || row.expenseMinor > 0),
    [chartData],
  );

  const activeDatum =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < chartData.length
      ? chartData[selectedIndex] ?? null
      : null;

  const barWidth = width < 380 ? 10 : 12;

  return (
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
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
            Cashflow (6 Months)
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

        <View
          style={[
            styles.modeTrack,
            {
              backgroundColor: tokens.colors.bgSurfaceMuted,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.full,
            },
          ]}
        >
          {(['bar', 'line'] as const).map((mode) => {
            const active = chartMode === mode;
            return (
              <Pressable
                key={mode}
                onPress={() => setChartMode(mode)}
                hitSlop={4}
                style={[
                  styles.modePill,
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
                  {mode === 'bar' ? 'Bar' : 'Line'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {!hasWindowActivity ? (
        <View style={styles.emptyBox}>
          <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
            No cashflow history yet
          </Text>
          <Text
            style={[
              tokens.typography.caption,
              { color: tokens.colors.textSecondary, textAlign: 'center' },
            ]}
          >
            {hasAnyTransactions
              ? 'No income or expenses recorded in this 6-month window.'
              : 'Record an income or expense to visualize your monthly cashflow.'}
          </Text>
          <PrimaryButton
            label="+ Add Transaction"
            onPress={onAddTransactionPress}
            style={{ width: '100%', marginTop: tokens.spacing.xs }}
          />
        </View>
      ) : (
        <>
          {activeDatum ? (
            <View
              style={[
                styles.tooltipCard,
                tokens.elevation.sm,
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
                  {activeDatum.monthKey} ({activeDatum.label})
                </Text>
                <Pressable onPress={() => setSelectedIndex(null)} hitSlop={8}>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
                    Dismiss
                  </Text>
                </Pressable>
              </View>
              <View style={styles.tooltipMetrics}>
                <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.income }]}>
                  +{formatMinorAmount(activeDatum.incomeMinor, {
                    currencyCode,
                    masked,
                    labelStyle: 'code',
                  })}
                </Text>
                <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.expense }]}>
                  {formatMinorAmount(-activeDatum.expenseMinor, {
                    currencyCode,
                    masked,
                    labelStyle: 'code',
                  })}
                </Text>
                <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                  Net:{' '}
                  {formatMinorAmount(
                    subtractMinor(activeDatum.incomeMinor, activeDatum.expenseMinor),
                    {
                      currencyCode,
                      signMode: 'arithmetic',
                      masked,
                      labelStyle: 'none',
                    },
                  )}
                </Text>
              </View>
            </View>
          ) : null}

          <View style={{ height: 210, width: '100%' }}>
            <CartesianChart
              data={chartData}
              xKey="index"
              yKeys={['incomeMinor', 'expenseMinor']}
              domain={{ y: [0, maxSeriesMinor] }}
              domainPadding={{ left: 26, right: 26, top: 14, bottom: 0 }}
              chartPressState={pressState}
              xAxis={{
                font: axisFont,
                lineColor: 'transparent',
                lineWidth: 0,
                labelColor: tokens.colors.textMuted,
                tickCount: chartData.length,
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
                    masked
                      ? '••••'
                      : formatMinorAmount(Math.round(Number(val)), {
                          currencyCode,
                          compact: true,
                          labelStyle: 'none',
                        }),
                },
              ]}
            >
              {({ points, chartBounds }) =>
                chartMode === 'bar' ? (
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
                ) : (
                  <>
                    <Line
                      points={points.incomeMinor}
                      color={tokens.colors.income}
                      strokeWidth={2.5}
                      animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                    />
                    <Line
                      points={points.expenseMinor}
                      color={tokens.colors.expense}
                      strokeWidth={2.5}
                      animate={{ type: 'timing', duration: reduceMotion ? 0 : 250 }}
                    />
                  </>
                )
              }
            </CartesianChart>
          </View>

          <View style={styles.monthChipBar}>
            {chartData.map((row, idx) => {
              const active = selectedIndex === idx;
              return (
                <Pressable
                  key={row.monthKey}
                  onPress={() => setSelectedIndex(active ? null : idx)}
                  hitSlop={6}
                  style={[
                    styles.monthTapChip,
                    {
                      backgroundColor: active
                        ? tokens.colors.brandPrimarySoft
                        : tokens.colors.bgSurfaceMuted,
                      borderColor: active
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
                        fontSize: 11,
                        color: active ? selectedTextColor : tokens.colors.textSecondary,
                        fontWeight: '600',
                      },
                    ]}
                  >
                    {row.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 9999,
  },
  modeTrack: {
    flexDirection: 'row',
    padding: 3,
    borderWidth: 1,
    gap: 2,
  },
  modePill: {
    minHeight: 44,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  tooltipCard: {
    borderWidth: 1,
    gap: 4,
  },
  tooltipHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tooltipMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  monthChipBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
  },
  monthTapChip: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});