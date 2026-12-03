import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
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
import type { SavingsContribution, SavingsGoal } from '@/types';
import { formatDisplayDate, formatMinorAmount, formatMonthLabel, todayIsoDate } from '@/utils';

export default function GoalDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const router = useRouter();
  const today = todayIsoDate();

  const savingsGoals = useAppStore((s) => s.savingsGoals);
  const accounts = useAppStore((s) => s.accounts);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const updateGoal = useAppStore((s) => s.updateGoal);
  const softDeleteGoal = useAppStore((s) => s.softDeleteGoal);
  const recordGoalContribution = useAppStore((s) => s.recordGoalContribution);

  const storeGoal = useMemo(
    () => savingsGoals.find((g) => g.id === id) ?? null,
    [savingsGoals, id],
  );
  const [fallbackGoal, setFallbackGoal] = useState<SavingsGoal | null>(null);
  const [contributions, setContributions] = useState<SavingsContribution[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [contributionOpen, setContributionOpen] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  const goal = storeGoal ?? fallbackGoal;
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    try {
      const [loadedGoal, list] = await Promise.all([
        savingsGoalRepository.getGoalById(id),
        savingsGoalRepository.listContributions(id),
      ]);
      if (loadedGoal) setFallbackGoal(loadedGoal);
      setContributions(list);
    } catch {
      // Errors handled silently; fallback state preserved.
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadDetail();
    });
    return () => {
      active = false;
    };
  }, [loadDetail, storeGoal?.updatedAt]);

  if (!goal) {
    return (
      <ScreenShell title="Goal Details">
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
          <Ionicons name="flag-outline" size={28} color={tokens.colors.textMuted} />
          <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
            Savings goal not found
          </Text>
          <PrimaryButton label="Back to Goals" onPress={() => router.back()} style={{ width: '100%' }} />
        </View>
      </ScreenShell>
    );
  }

  const estimate = savingsGoalRepository.estimateGoalCompletion(goal, today);
  const pct = Math.min(100, Math.round(estimate.progressBps / 100));
  const rawColor = goal.colorToken ?? CATEGORY_PALETTE[0] ?? '#0F766E';
  const accentColor = getCategoryDisplayColor(rawColor, tokens.mode);
  const linkedAccount = goal.linkedAccountId ? accountMap.get(goal.linkedAccountId) ?? null : null;

  const handleTogglePause = async () => {
    if (statusBusy) return;
    setStatusBusy(true);
    try {
      const nextStatus = goal.status === 'paused' ? 'active' : 'paused';
      await updateGoal(goal.id, { status: nextStatus });
    } finally {
      setStatusBusy(false);
    }
  };

  const handleMarkCompleted = async () => {
    if (statusBusy) return;
    setStatusBusy(true);
    try {
      await updateGoal(goal.id, { status: 'completed' });
    } finally {
      setStatusBusy(false);
    }
  };

  return (
    <ScreenShell title={goal.name} subtitle="Progress, completion ETA & contributions">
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
        <View style={styles.heroHeader}>
          <View style={[styles.iconCircle, { backgroundColor: `${rawColor}24` }]}>
            <Ionicons
              name={resolveCategoryIconName(goal.iconName ?? 'trending-up-outline')}
              size={22}
              color={accentColor}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
              {goal.name}
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              {linkedAccount ? `Linked: ${linkedAccount.name}` : 'Virtual Savings Goal'}
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor:
                  goal.status === 'completed'
                    ? tokens.colors.incomeBg
                    : goal.status === 'paused'
                      ? tokens.colors.bgSurfaceMuted
                      : tokens.colors.brandPrimarySoft,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text
              style={[
                tokens.typography.caption,
                {
                  color:
                    goal.status === 'completed'
                      ? tokens.colors.income
                      : goal.status === 'paused'
                        ? tokens.colors.textSecondary
                        : selectedTextColor,
                  fontWeight: '700',
                  textTransform: 'capitalize',
                },
              ]}
            >
              {goal.status}
            </Text>
          </View>
        </View>

        <View style={styles.amountRow}>
          <View style={{ flex: 1 }}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Saved so far
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[tokens.typography.monoAmountLg, { color: tokens.colors.textPrimary }]}
            >
              {formatMinorAmount(goal.currentSavedMinor, {
                currencyCode: goal.currencyCode,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Target
            </Text>
            <Text style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary }]}>
              {formatMinorAmount(goal.targetAmountMinor, {
                currencyCode: goal.currencyCode,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>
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

        <View style={styles.etaGrid}>
          <View
            style={[
              styles.etaBox,
              { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Estimated Completion
            </Text>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              {estimate.isTargetMet
                ? 'Target Reached'
                : estimate.estimatedCompletionMonth
                  ? `${formatMonthLabel(estimate.estimatedCompletionMonth)} (${estimate.monthsNeeded} mos)`
                  : 'No monthly pace'}
            </Text>
          </View>

          <View
            style={[
              styles.etaBox,
              { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Target Deadline
            </Text>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              {goal.targetDate ? formatDisplayDate(goal.targetDate) : 'Flexible'}
            </Text>
          </View>
        </View>

        {goal.notes ? (
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            {goal.notes}
          </Text>
        ) : null}

        <PrimaryButton
          label="+ Record Deposit / Withdrawal"
          onPress={() => setContributionOpen(true)}
          style={{ width: '100%' }}
        />

        <View style={styles.actionPillRow}>
          <Pressable
            onPress={() => setEditOpen(true)}
            hitSlop={4}
            style={[
              styles.actionPill,
              { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '600' }]}>
              Edit Goal
            </Text>
          </Pressable>

          <Pressable
            disabled={statusBusy}
            onPress={handleTogglePause}
            hitSlop={4}
            style={[
              styles.actionPill,
              { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.md },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '600' }]}>
              {goal.status === 'paused' ? 'Resume' : 'Pause'}
            </Text>
          </Pressable>

          {goal.status !== 'completed' ? (
            <Pressable
              disabled={statusBusy}
              onPress={handleMarkCompleted}
              hitSlop={4}
              style={[
                styles.actionPill,
                { backgroundColor: tokens.colors.incomeBg, borderRadius: tokens.radius.md },
              ]}
            >
              <Text style={[tokens.typography.caption, { color: tokens.colors.income, fontWeight: '700' }]}>
                Mark Completed
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={{ gap: tokens.spacing.xs }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          CONTRIBUTION HISTORY ({contributions.length})
        </Text>

        {contributions.length === 0 ? (
          <View
            style={[
              tokens.elevation.sm,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
                gap: tokens.spacing.xs,
              },
            ]}
          >
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              No contributions yet
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Record your first deposit to start building toward this savings target.
            </Text>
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
            {contributions.map((item, idx) => {
              const isDeposit = item.contributionType === 'deposit';
              const rowColor = isDeposit ? tokens.colors.income : tokens.colors.warning;
              const signedAmt = formatMinorAmount(
                isDeposit ? item.amountMinor : -item.amountMinor,
                {
                  currencyCode: item.currencyCode,
                  signMode: 'arithmetic',
                  showDecimals,
                  masked: balancesMasked,
                },
              );

              return (
                <Pressable
                  key={item.id}
                  disabled={!item.linkedTransactionId}
                  onPress={() => {
                    if (item.linkedTransactionId) {
                      router.push({
                        pathname: '/transaction/[id]',
                        params: { id: item.linkedTransactionId },
                      });
                    }
                  }}
                  style={[
                    styles.contribRow,
                    {
                      borderBottomWidth: idx < contributions.length - 1 ? 1 : 0,
                      borderBottomColor: tokens.colors.borderSubtle,
                      paddingHorizontal: tokens.spacing.lg,
                    },
                  ]}
                >
                  <Ionicons
                    name={isDeposit ? 'arrow-up-circle' : 'arrow-down-circle'}
                    size={22}
                    color={rowColor}
                  />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                      {isDeposit ? 'Deposit' : 'Withdrawal'} • {formatDisplayDate(item.contributionDate)}
                    </Text>
                    <View style={styles.contribMetaRow}>
                      {item.linkedTransactionId ? (
                        <View
                          style={[
                            styles.transferPill,
                            {
                              backgroundColor: tokens.colors.infoBg,
                              borderRadius: tokens.radius.full,
                            },
                          ]}
                        >
                          <Text style={[tokens.typography.caption, { fontSize: 11, color: tokens.colors.info, fontWeight: '600' }]}>
                            Internal Transfer Linked →
                          </Text>
                        </View>
                      ) : null}
                      {item.notes ? (
                        <Text
                          numberOfLines={1}
                          style={[tokens.typography.caption, { color: tokens.colors.textSecondary, flexShrink: 1 }]}
                        >
                          {item.notes}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <Text style={[tokens.typography.monoAmountMd, { color: rowColor }]}>
                    {signedAmt}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      <GoalFormSheet
        visible={editOpen}
        goal={goal}
        accounts={accounts}
        primaryCurrency={primaryCurrency}
        onSave={async (payload) => {
          await updateGoal(goal.id, {
            name: payload.name,
            linkedAccountId: payload.linkedAccountId,
            targetAmountMinor: payload.targetAmountMinor,
            targetDate: payload.targetDate,
            monthlyContributionTargetMinor: payload.monthlyContributionTargetMinor,
            iconName: payload.iconName,
            colorToken: payload.colorToken,
            notes: payload.notes,
          });
          await loadDetail();
        }}
        onDelete={async (goalId) => {
          await softDeleteGoal(goalId);
          router.back();
        }}
        onClose={() => setEditOpen(false)}
      />

      <GoalContributionSheet
        visible={contributionOpen}
        goal={goal}
        accounts={accounts}
        onConfirm={async (input) => {
          const result = await recordGoalContribution(input);
          await loadDetail();
          return result;
        }}
        onClose={() => setContributionOpen(false)}
      />
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  emptyCard: { alignItems: 'center', gap: 12 },
  heroHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconCircle: { width: 44, height: 44, borderRadius: 9999, alignItems: 'center', justifyContent: 'center' },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4 },
  amountRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 },
  progressTrack: { height: 8, borderRadius: 9999, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 9999 },
  etaGrid: { flexDirection: 'row', gap: 10 },
  etaBox: { flex: 1, padding: 10, gap: 2 },
  actionPillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionPill: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center' },
  contribRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  contribMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  transferPill: { paddingHorizontal: 8, paddingVertical: 2 },
});
