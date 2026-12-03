import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  GoalContributionSheet,
  GoalFormSheet,
  PrimaryButton,
  ScreenShell,
  resolveCategoryIconName,
} from '@/components';
import { savingsGoalRepository } from '@/db';
import { useAppStore } from '@/store';
import {
  CATEGORY_PALETTE,
  getCategoryDisplayColor,
  getSelectedChipTextColor,
  useTheme,
} from '@/theme';
import type { SavingsGoal } from '@/types';
import { addMinor, formatMinorAmount, formatMonthLabel, todayIsoDate } from '@/utils';

type GoalStatusFilter = 'active' | 'completed' | 'paused' | 'all';

const FILTER_OPTIONS: ReadonlyArray<{ key: GoalStatusFilter; label: string }> = [
  { key: 'active', label: 'Active' },
  { key: 'completed', label: 'Completed' },
  { key: 'paused', label: 'Paused' },
  { key: 'all', label: 'All' },
];

export default function GoalsOverviewScreen() {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const router = useRouter();
  const today = todayIsoDate();

  const savingsGoals = useAppStore((s) => s.savingsGoals);
  const accounts = useAppStore((s) => s.accounts);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const createGoal = useAppStore((s) => s.createGoal);
  const updateGoal = useAppStore((s) => s.updateGoal);
  const softDeleteGoal = useAppStore((s) => s.softDeleteGoal);
  const recordGoalContribution = useAppStore((s) => s.recordGoalContribution);

  const [statusFilter, setStatusFilter] = useState<GoalStatusFilter>('active');
  const [formOpen, setFormOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [contributingGoal, setContributingGoal] = useState<SavingsGoal | null>(null);

  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const nonArchivedGoals = useMemo(
    () => savingsGoals.filter((g) => g.deletedAt === null && g.status !== 'archived'),
    [savingsGoals],
  );

  const activeTotals = useMemo(() => {
    const active = nonArchivedGoals.filter((g) => g.status === 'active');
    let savedMinor = 0;
    let remainingMinor = 0;
    for (const g of active) {
      savedMinor = addMinor(savedMinor, g.currentSavedMinor);
      const rem = Math.max(0, g.targetAmountMinor - g.currentSavedMinor);
      remainingMinor = addMinor(remainingMinor, rem);
    }
    return {
      activeCount: active.length,
      savedMinor,
      remainingMinor,
    };
  }, [nonArchivedGoals]);

  const filteredGoals = useMemo(() => {
    if (statusFilter === 'all') return nonArchivedGoals;
    return nonArchivedGoals.filter((g) => g.status === statusFilter);
  }, [nonArchivedGoals, statusFilter]);

  const getBadgeStyle = (status: SavingsGoal['status']) => {
    if (status === 'completed') {
      return {
        label: 'Completed',
        bg: tokens.colors.incomeBg,
        color: tokens.colors.income,
      };
    }
    if (status === 'paused') {
      return {
        label: 'Paused',
        bg: tokens.colors.bgSurfaceMuted,
        color: tokens.colors.textSecondary,
      };
    }
    return {
      label: 'Active',
      bg: tokens.colors.brandPrimarySoft,
      color: selectedTextColor,
    };
  };

  return (
    <ScreenShell
      title="Savings Goals"
      subtitle="Track savings targets, contributions & completion ETAs"
      rightSlot={
        <Pressable
          accessibilityLabel="Create savings goal"
          onPress={() => {
            setEditingGoal(null);
            setFormOpen(true);
          }}
          hitSlop={4}
          style={[
            styles.addBtn,
            { backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.full },
          ]}
        >
          <Ionicons name="add" size={22} color={selectedTextColor} />
        </Pressable>
      }
    >
      <View
        style={[
          tokens.elevation.sm,
          styles.summaryCard,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.sm,
          },
        ]}
      >
        <View style={styles.summaryTopRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              TOTAL SAVED IN ACTIVE GOALS
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[tokens.typography.monoAmountLg, { color: tokens.colors.textPrimary }]}
            >
              {formatMinorAmount(activeTotals.savedMinor, {
                currencyCode: primaryCurrency,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>
          <View
            style={[
              styles.countBadge,
              {
                backgroundColor: tokens.colors.brandPrimarySoft,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: selectedTextColor, fontWeight: '700' }]}>
              {activeTotals.activeCount} Active
            </Text>
          </View>
        </View>

        <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
          Remaining to active targets:{' '}
          <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
            {formatMinorAmount(activeTotals.remainingMinor, {
              currencyCode: primaryCurrency,
              showDecimals,
              masked: balancesMasked,
            })}
          </Text>
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
      >
        {FILTER_OPTIONS.map((opt) => {
          const active = statusFilter === opt.key;
          return (
            <Pressable
              key={opt.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setStatusFilter(opt.key)}
              hitSlop={4}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active
                    ? tokens.colors.brandPrimarySoft
                    : tokens.colors.bgSurfaceMuted,
                  borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.full,
                },
              ]}
            >
              <Text
                style={[
                  tokens.typography.caption,
                  {
                    color: active ? selectedTextColor : tokens.colors.textSecondary,
                    fontWeight: active ? '700' : '600',
                  },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {nonArchivedGoals.length === 0 ? (
        <View
          style={[
            tokens.elevation.sm,
            styles.emptyCard,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.xl,
            },
          ]}
        >
          <View
            style={[
              styles.emptyIconCircle,
              { backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.full },
            ]}
          >
            <Ionicons name="flag-outline" size={28} color={selectedTextColor} />
          </View>
          <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
            No savings goals yet
          </Text>
          <Text
            style={[
              tokens.typography.body,
              { color: tokens.colors.textSecondary, textAlign: 'center' },
            ]}
          >
            Create a goal for emergencies, travel, or big purchases and track completion ETAs.
          </Text>
          <PrimaryButton
            label="+ Create Savings Goal"
            onPress={() => {
              setEditingGoal(null);
              setFormOpen(true);
            }}
            style={{ width: '100%', marginTop: tokens.spacing.xs }}
          />
        </View>
      ) : filteredGoals.length === 0 ? (
        <View
          style={[
            tokens.elevation.sm,
            styles.emptyCard,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.xl,
            },
          ]}
        >
          <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
            No {statusFilter} goals
          </Text>
          <Text
            style={[
              tokens.typography.caption,
              { color: tokens.colors.textSecondary, textAlign: 'center' },
            ]}
          >
            Switch status filters to view other savings goals or create a new target.
          </Text>
          <PrimaryButton
            label="Show All Goals"
            onPress={() => setStatusFilter('all')}
            style={{ width: '100%', marginTop: tokens.spacing.xs }}
          />
        </View>
      ) : (
        <View style={{ gap: tokens.spacing.md }}>
          {filteredGoals.map((goal) => {
            const estimate = savingsGoalRepository.estimateGoalCompletion(goal, today);
            const pct = Math.min(100, Math.round(estimate.progressBps / 100));
            const rawColor = goal.colorToken ?? CATEGORY_PALETTE[0] ?? '#0F766E';
            const accentColor = getCategoryDisplayColor(rawColor, tokens.mode);
            const badge = getBadgeStyle(goal.status);
            const linkedAccount = goal.linkedAccountId
              ? accountMap.get(goal.linkedAccountId) ?? null
              : null;

            return (
              <Pressable
                key={goal.id}
                onPress={() =>
                  router.push({ pathname: '/goals/[id]', params: { id: goal.id } })
                }
                style={({ pressed }) => [
                  tokens.elevation.sm,
                  styles.goalCard,
                  {
                    backgroundColor: pressed
                      ? tokens.colors.bgSurfaceMuted
                      : tokens.colors.bgSurface,
                    borderRadius: tokens.radius.lg,
                    padding: tokens.spacing.lg,
                    gap: tokens.spacing.sm,
                  },
                ]}
              >
                <View style={styles.goalTopRow}>
                  <View style={[styles.iconCircle, { backgroundColor: `${rawColor}24` }]}>
                    <Ionicons
                      name={resolveCategoryIconName(goal.iconName ?? 'trending-up-outline')}
                      size={20}
                      color={accentColor}
                    />
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}
                    >
                      {goal.name}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: badge.bg, borderRadius: tokens.radius.full },
                    ]}
                  >
                    <Text
                      style={[
                        tokens.typography.caption,
                        { color: badge.color, fontWeight: '700', fontSize: 11 },
                      ]}
                    >
                      {badge.label}
                    </Text>
                  </View>
                </View>

                <View style={styles.progressRow}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary, flex: 1 }]}
                  >
                    {formatMinorAmount(goal.currentSavedMinor, {
                      currencyCode: goal.currencyCode,
                      showDecimals,
                      masked: balancesMasked,
                    })}{' '}
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                      /{' '}
                      {formatMinorAmount(goal.targetAmountMinor, {
                        currencyCode: goal.currencyCode,
                        showDecimals,
                        masked: balancesMasked,
                      })}
                    </Text>
                  </Text>
                  <Text style={[tokens.typography.monoAmountSm, { color: accentColor }]}>
                    {balancesMasked ? '••%' : `${pct}%`}
                  </Text>
                </View>

                <View style={[styles.progressTrack, { backgroundColor: tokens.colors.bgSurfaceMuted }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${pct}%`,
                        backgroundColor:
                          pct >= 100 || goal.status === 'completed'
                            ? tokens.colors.income
                            : tokens.colors.brandPrimary,
                      },
                    ]}
                  />
                </View>

                <View style={styles.metaChipRow}>
                  {goal.monthlyContributionTargetMinor !== null ? (
                    <View
                      style={[
                        styles.metaChip,
                        {
                          backgroundColor: tokens.colors.bgSurfaceMuted,
                          borderRadius: tokens.radius.sm,
                        },
                      ]}
                    >
                      <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                        Target:{' '}
                        {formatMinorAmount(goal.monthlyContributionTargetMinor, {
                          currencyCode: goal.currencyCode,
                          showDecimals: false,
                          masked: balancesMasked,
                        })}
                        /mo
                      </Text>
                    </View>
                  ) : null}

                  <View
                    style={[
                      styles.metaChip,
                      {
                        backgroundColor: tokens.colors.bgSurfaceMuted,
                        borderRadius: tokens.radius.sm,
                      },
                    ]}
                  >
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary }]}>
                      {estimate.isTargetMet
                        ? 'Target Reached'
                        : estimate.estimatedCompletionMonth
                          ? `ETA: ${formatMonthLabel(estimate.estimatedCompletionMonth)}`
                          : 'Set monthly target for ETA'}
                    </Text>
                  </View>

                  {linkedAccount ? (
                    <View
                      style={[
                        styles.metaChip,
                        {
                          backgroundColor: tokens.colors.bgSurfaceMuted,
                          borderRadius: tokens.radius.sm,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                        },
                      ]}
                    >
                      <Ionicons
                        name="business-outline"
                        size={12}
                        color={tokens.colors.textSecondary}
                      />
                      <Text
                        numberOfLines={1}
                        style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}
                      >
                        {linkedAccount.name}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <Pressable
                  onPress={(e) => {
                    e.stopPropagation();
                    setContributingGoal(goal);
                  }}
                  hitSlop={4}
                  style={[
                    styles.quickActionBtn,
                    {
                      backgroundColor: tokens.colors.brandPrimarySoft,
                      borderRadius: tokens.radius.md,
                    },
                  ]}
                >
                  <Ionicons name="add-circle-outline" size={18} color={selectedTextColor} />
                  <Text
                    style={[
                      tokens.typography.buttonLabel,
                      { color: selectedTextColor, fontSize: 13 },
                    ]}
                  >
                    Record Contribution
                  </Text>
                </Pressable>
              </Pressable>
            );
          })}
        </View>
      )}

      <GoalFormSheet
        visible={formOpen}
        goal={editingGoal}
        accounts={accounts}
        primaryCurrency={primaryCurrency}
        onSave={async (payload) => {
          if (payload.goalId) {
            await updateGoal(payload.goalId, {
              name: payload.name,
              linkedAccountId: payload.linkedAccountId,
              targetAmountMinor: payload.targetAmountMinor,
              targetDate: payload.targetDate,
              monthlyContributionTargetMinor: payload.monthlyContributionTargetMinor,
              iconName: payload.iconName,
              colorToken: payload.colorToken,
              notes: payload.notes,
            });
          } else {
            await createGoal({
              name: payload.name,
              linkedAccountId: payload.linkedAccountId,
              targetAmountMinor: payload.targetAmountMinor,
              currencyCode: payload.currencyCode,
              targetDate: payload.targetDate,
              monthlyContributionTargetMinor: payload.monthlyContributionTargetMinor,
              iconName: payload.iconName,
              colorToken: payload.colorToken,
              notes: payload.notes,
            });
          }
        }}
        onDelete={async (goalId) => {
          await softDeleteGoal(goalId);
        }}
        onClose={() => {
          setFormOpen(false);
          setEditingGoal(null);
        }}
      />

      <GoalContributionSheet
        visible={contributingGoal !== null}
        goal={contributingGoal}
        accounts={accounts}
        onConfirm={recordGoalContribution}
        onClose={() => setContributingGoal(null)}
      />
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  addBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  summaryCard: {},
  summaryTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  countBadge: { paddingHorizontal: 12, paddingVertical: 6 },
  filterChip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyCard: { alignItems: 'center', gap: 10 },
  emptyIconCircle: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  goalCard: {},
  goalTopRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconCircle: { width: 40, height: 40, borderRadius: 9999, alignItems: 'center', justifyContent: 'center' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4 },
  progressRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  progressTrack: { height: 8, borderRadius: 9999, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 9999 },
  metaChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metaChip: { paddingHorizontal: 10, paddingVertical: 4 },
  quickActionBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 2,
  },
});
