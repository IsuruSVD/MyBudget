import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { savingsGoalRepository } from '@/db';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { CurrencyCode, SavingsGoal } from '@/types';
import { formatMinorAmount, formatMonthLabel, todayIsoDate } from '@/utils';

export interface SavingsOverviewCardProps {
  goals: readonly SavingsGoal[];
  primaryCurrency: CurrencyCode;
  showDecimals: boolean;
  masked: boolean;
  onManagePress: () => void;
}

export function SavingsOverviewCard({
  goals,
  primaryCurrency,
  showDecimals,
  masked,
  onManagePress,
}: SavingsOverviewCardProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const today = todayIsoDate();

  const activeGoals = useMemo(
    () => goals.filter((g) => g.deletedAt === null && g.status === 'active'),
    [goals],
  );

  const summary = useMemo(() => {
    let savedBig = 0n;
    let targetBig = 0n;
    for (const g of activeGoals) {
      savedBig += BigInt(g.currentSavedMinor);
      targetBig += BigInt(g.targetAmountMinor);
    }
    const savedMinor = Number(savedBig);
    const targetMinor = Number(targetBig);
    const progressPct =
      targetBig > 0n
        ? Math.min(100, Math.round(Number((savedBig * 10000n) / targetBig) / 100))
        : 0;

    const topGoal = activeGoals[0] ?? null;
    const topEstimate = topGoal
      ? savingsGoalRepository.estimateGoalCompletion(topGoal, today)
      : null;

    return {
      savedMinor,
      targetMinor,
      progressPct,
      topGoal,
      topEstimate,
    };
  }, [activeGoals, today]);

  return (
    <View
      style={[
        tokens.elevation.sm,
        styles.card,
        {
          backgroundColor: tokens.colors.bgSurface,
          borderRadius: tokens.radius.lg,
          padding: tokens.spacing.lg,
          gap: tokens.spacing.sm,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons name="flag-outline" size={18} color={tokens.colors.brandPrimary} />
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            SAVINGS GOALS ({activeGoals.length})
          </Text>
        </View>

        <Pressable onPress={onManagePress} hitSlop={8} style={styles.manageBtn}>
          <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary, fontWeight: '600' }]}>
            Manage →
          </Text>
        </Pressable>
      </View>

      {activeGoals.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, flex: 1 }]}>
            Set a savings target to track progress and forecast ETAs
          </Text>
          <Pressable
            onPress={onManagePress}
            hitSlop={4}
            style={[
              styles.newGoalBtn,
              {
                backgroundColor: tokens.colors.brandPrimarySoft,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: selectedTextColor, fontWeight: '700' }]}>
              + New Goal
            </Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.amountsRow}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary, flex: 1 }]}
            >
              {formatMinorAmount(summary.savedMinor, {
                currencyCode: primaryCurrency,
                showDecimals,
                masked,
              })}{' '}
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                of{' '}
                {formatMinorAmount(summary.targetMinor, {
                  currencyCode: primaryCurrency,
                  showDecimals,
                  masked,
                })}
              </Text>
            </Text>
            <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.brandPrimary }]}>
              {masked ? '••%' : `${summary.progressPct}%`}
            </Text>
          </View>

          <View style={[styles.track, { backgroundColor: tokens.colors.bgSurfaceMuted }]}>
            <View
              style={[
                styles.fill,
                {
                  width: `${summary.progressPct}%`,
                  backgroundColor:
                    summary.progressPct >= 100 ? tokens.colors.income : tokens.colors.brandPrimary,
                },
              ]}
            />
          </View>

          {summary.topGoal && summary.topEstimate ? (
            <Pressable
              onPress={onManagePress}
              hitSlop={4}
              style={[
                styles.topGoalPill,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}
              >
                {summary.topGoal.name} •{' '}
                {masked ? '••%' : `${Math.min(100, Math.round(summary.topEstimate.progressBps / 100))}%`}{' '}
                •{' '}
                {summary.topEstimate.isTargetMet
                  ? 'Target Reached'
                  : summary.topEstimate.estimatedCompletionMonth
                    ? `ETA ${formatMonthLabel(summary.topEstimate.estimatedCompletionMonth)}`
                    : 'Set monthly target for ETA'}
              </Text>
              <Ionicons name="chevron-forward" size={14} color={tokens.colors.textMuted} />
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {},
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  manageBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  emptyWrap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  newGoalBtn: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center' },
  amountsRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  track: { height: 8, borderRadius: 9999, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 9999 },
  topGoalPill: {
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
