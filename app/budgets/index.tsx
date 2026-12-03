import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  BudgetFormSheet,
  MonthJumpSheet,
  PrimaryButton,
  ScreenShell,
  SecondaryButton,
  resolveCategoryIconName,
} from '@/components';
import { budgetRepository } from '@/db';
import { useAppStore } from '@/store';
import { getCategoryDisplayColor, getSelectedChipTextColor, useTheme } from '@/theme';
import type { BudgetWithUtilization, MonthKey, UUID } from '@/types';
import {
  formatMinorAmount,
  formatMonthLabel,
  parseMonthKey,
  subtractMinor,
} from '@/utils';

interface HistoricalTrendRow {
  budgetMonth: MonthKey;
  limitMinor: number | null;
  spentMinor: number;
  momDeltaMinor: number | null;
  prevMonthShort: string | null;
}

function getPreviousMonthKey(monthKey: MonthKey): MonthKey {
  const { year, month } = parseMonthKey(monthKey);
  const d = new Date(year, month - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getTrailingFourMonths(monthKey: MonthKey): MonthKey[] {
  const { year, month } = parseMonthKey(monthKey);
  const res: MonthKey[] = [];
  for (let offset = 3; offset >= 0; offset -= 1) {
    const d = new Date(year, month - 1 - offset, 1);
    res.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return res;
}

export default function MonthlyBudgetsScreen() {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const budgetMonth = useAppStore((s) => s.budgetMonth);
  const budgetSummary = useAppStore((s) => s.budgetSummary);
  const categories = useAppStore((s) => s.categories);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const refreshBudgets = useAppStore((s) => s.refreshBudgets);
  const upsertBudget = useAppStore((s) => s.upsertBudget);
  const deleteBudget = useAppStore((s) => s.deleteBudget);

  const now = new Date();
  const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const maxMonthKey: MonthKey = `${nextMonthDate.getFullYear()}-${String(nextMonthDate.getMonth() + 1).padStart(2, '0')}`;

  const [formOpen, setFormOpen] = useState(false);
  const [monthJumpOpen, setMonthJumpOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetWithUtilization | null>(null);
  const [defaultScopeCategoryId, setDefaultScopeCategoryId] = useState<UUID | null>(null);
  const [trendTargetCategoryId, setTrendTargetCategoryId] = useState<UUID | null>(null);
  const [trendRows, setTrendRows] = useState<HistoricalTrendRow[]>([]);
  const [hasPrevMonthBudgets, setHasPrevMonthBudgets] = useState(false);
  const [copyingPrev, setCopyingPrev] = useState(false);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const loadTrendAndPrev = useCallback(async () => {
    try {
      const months = getTrailingFourMonths(budgetMonth);
      const history = await budgetRepository.getHistoricalComparison({
        categoryId: trendTargetCategoryId,
        months,
        currencyCode: primaryCurrency,
      });

      const computed: HistoricalTrendRow[] = history.map((item, idx) => {
        const prev = idx > 0 ? history[idx - 1] : null;
        return {
          budgetMonth: item.budgetMonth,
          limitMinor: item.limitMinor,
          spentMinor: item.spentMinor,
          momDeltaMinor: prev ? subtractMinor(item.spentMinor, prev.spentMinor) : null,
          prevMonthShort: prev ? formatMonthLabel(prev.budgetMonth).split(' ')[0] ?? null : null,
        };
      });
      setTrendRows(computed);

      const prevKey = getPreviousMonthKey(budgetMonth);
      const prevList = await budgetRepository.listMonthBudgets(prevKey, primaryCurrency);
      setHasPrevMonthBudgets(prevList.length > 0);
    } catch {
      // Trend load errors degrade gracefully without blocking budgets list.
    }
  }, [budgetMonth, trendTargetCategoryId, primaryCurrency]);

  useEffect(() => {
    refreshBudgets(budgetMonth).catch(() => {});
  }, [budgetMonth, refreshBudgets]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadTrendAndPrev();
    });
    return () => {
      active = false;
    };
  }, [loadTrendAndPrev, budgetSummary]);

  const stepMonth = (delta: -1 | 1) => {
    if (delta === 1 && budgetMonth >= maxMonthKey) return;
    const { year, month } = parseMonthKey(budgetMonth);
    const d = new Date(year, month - 1 + delta, 1);
    const nextKey: MonthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (nextKey > maxMonthKey) return;
    refreshBudgets(nextKey).catch(() => {});
  };

  const handleCopyPreviousMonth = async () => {
    setCopyingPrev(true);
    try {
      const prevKey = getPreviousMonthKey(budgetMonth);
      const prevBudgets = await budgetRepository.listMonthBudgets(prevKey, primaryCurrency);
      for (const prev of prevBudgets) {
        await upsertBudget({
          categoryId: prev.categoryId,
          budgetMonth,
          limitMinor: prev.limitMinor,
          currencyCode: prev.currencyCode,
          warningThresholdBps: prev.warningThresholdBps,
          rolloverEnabled: prev.rolloverEnabled,
          notes: prev.notes,
        });
      }
    } finally {
      setCopyingPrev(false);
    }
  };

  const openNewBudget = (scopeId: UUID | null = null) => {
    setEditingBudget(null);
    setDefaultScopeCategoryId(scopeId);
    setFormOpen(true);
  };

  const openEditBudget = (budget: BudgetWithUtilization) => {
    setEditingBudget(budget);
    setFormOpen(true);
  };

  const overallBudget = budgetSummary?.overallBudget ?? null;
  const categoryBudgets = budgetSummary?.categoryBudgets ?? [];
  const allMonthBudgets = useMemo(
    () => [...(overallBudget ? [overallBudget] : []), ...categoryBudgets],
    [overallBudget, categoryBudgets],
  );

  const renderStatusMeta = (b: BudgetWithUtilization) => {
    if (b.statusFlag === 'exceeded') {
      return {
        label: 'Exceeded',
        fillColor: tokens.colors.expense,
        badgeBg: tokens.colors.expenseBg,
        badgeText: tokens.colors.expense,
        icon: 'alert-circle' as const,
      };
    }
    if (b.statusFlag === 'warning') {
      return {
        label: 'Near Limit',
        fillColor: tokens.colors.warning,
        badgeBg: tokens.colors.warningBg,
        badgeText: tokens.colors.warning,
        icon: 'warning' as const,
      };
    }
    return {
      label: 'On Track',
      fillColor: tokens.colors.brandPrimary,
      badgeBg: tokens.colors.incomeBg,
      badgeText: tokens.colors.income,
      icon: 'checkmark-circle' as const,
    };
  };

  const trendTargetName =
    trendTargetCategoryId === null
      ? 'Overall Spending'
      : categoryMap.get(trendTargetCategoryId)?.name ?? 'Selected Category';

  return (
    <ScreenShell
      title="Monthly Budgets"
      subtitle="Spending Caps & Alerts"
      rightSlot={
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
            accessibilityLabel="Previous budget month"
            onPress={() => stepMonth(-1)}
            hitSlop={4}
            style={styles.monthStepBtn}
          >
            <Ionicons name="chevron-back" size={18} color={tokens.colors.textPrimary} />
          </Pressable>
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
                paddingHorizontal: 4,
              },
            ]}
          >
            {formatMonthLabel(budgetMonth)}
          </Text>
          <Pressable
            accessibilityLabel="Next budget month"
            disabled={budgetMonth >= maxMonthKey}
            onPress={() => stepMonth(1)}
            hitSlop={4}
            style={[styles.monthStepBtn, { opacity: budgetMonth >= maxMonthKey ? 0.35 : 1 }]}
          >
            <Ionicons name="chevron-forward" size={18} color={tokens.colors.textPrimary} />
          </Pressable>
        </View>
      }
    >
      {allMonthBudgets.length === 0 ? (
        <View
          style={[
            tokens.elevation.sm,
            styles.emptyCard,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderRadius: tokens.radius.xl,
              padding: tokens.spacing.xxl,
            },
          ]}
        >
          <View
            style={[
              styles.emptyIcon,
              { backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.full },
            ]}
          >
            <Ionicons name="pie-chart-outline" size={28} color={selectedTextColor} />
          </View>
          <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
            No budgets set for {formatMonthLabel(budgetMonth)}
          </Text>
          <Text
            style={[
              tokens.typography.caption,
              { color: tokens.colors.textSecondary, textAlign: 'center' },
            ]}
          >
            Create an overall limit or category caps to monitor monthly spending.
          </Text>
          <PrimaryButton
            label="+ Create Budget"
            onPress={() => openNewBudget(null)}
            style={{ width: '100%' }}
          />
          {hasPrevMonthBudgets ? (
            <SecondaryButton
              label="Copy from Previous Month"
              loading={copyingPrev}
              onPress={handleCopyPreviousMonth}
              style={{ width: '100%' }}
            />
          ) : null}
        </View>
      ) : (
        <>
          {overallBudget ? (
            (() => {
              const meta = renderStatusMeta(overallBudget);
              const fillPct = Math.min(100, Math.max(0, Math.round(overallBudget.utilizationBps / 100)));
              const displayPct = Math.round(overallBudget.utilizationBps / 100);
              const overspentMinor = subtractMinor(overallBudget.spentMinor, overallBudget.limitMinor);

              return (
                <Pressable
                  onPress={() => openEditBudget(overallBudget)}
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
                  <View style={styles.cardHeader}>
                    <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                      OVERALL BUDGET
                    </Text>
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: meta.badgeBg, borderRadius: tokens.radius.full },
                      ]}
                    >
                      <Ionicons name={meta.icon} size={13} color={meta.badgeText} />
                      <Text style={[tokens.typography.caption, { fontSize: 11, color: meta.badgeText, fontWeight: '700' }]}>
                        {meta.label}
                      </Text>
                    </View>
                  </View>

                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={[tokens.typography.monoAmountLg, { color: tokens.colors.textPrimary }]}
                  >
                    {formatMinorAmount(overallBudget.spentMinor, {
                      currencyCode: overallBudget.currencyCode,
                      showDecimals,
                      masked: balancesMasked,
                    })}{' '}
                    /{' '}
                    {formatMinorAmount(overallBudget.limitMinor, {
                      currencyCode: overallBudget.currencyCode,
                      showDecimals,
                      masked: balancesMasked,
                    })}
                  </Text>

                  <View style={styles.barRow}>
                    <View
                      style={[
                        styles.progressTrack,
                        { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.full },
                      ]}
                    >
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: `${fillPct}%`,
                            backgroundColor: meta.fillColor,
                            borderRadius: tokens.radius.full,
                          },
                        ]}
                      />
                    </View>
                    <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                      {displayPct}%
                    </Text>
                  </View>

                  <View style={styles.cardFooter}>
                    <Text
                      style={[
                        tokens.typography.monoAmountSm,
                        {
                          color:
                            overallBudget.statusFlag === 'exceeded'
                              ? tokens.colors.expense
                              : tokens.colors.textSecondary,
                        },
                      ]}
                    >
                      {overallBudget.statusFlag === 'exceeded'
                        ? `Overspent by ${formatMinorAmount(overspentMinor, {
                            currencyCode: overallBudget.currencyCode,
                            showDecimals,
                            masked: balancesMasked,
                          })}`
                        : `Remaining: ${formatMinorAmount(overallBudget.remainingMinor, {
                            currencyCode: overallBudget.currencyCode,
                            showDecimals,
                            masked: balancesMasked,
                          })}`}
                    </Text>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary, fontWeight: '600' }]}>
                      Edit
                    </Text>
                  </View>
                </Pressable>
              );
            })()
          ) : (
            <Pressable
              onPress={() => openNewBudget(null)}
              style={[
                styles.dashedPrompt,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderColor: tokens.colors.borderStrong,
                  borderRadius: tokens.radius.lg,
                  padding: tokens.spacing.lg,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
                  Set an Overall Monthly Budget
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Track total spending across all expense categories.
                </Text>
              </View>
              <Text style={[tokens.typography.buttonLabel, { color: tokens.colors.brandPrimary }]}>
                + Set Limit
              </Text>
            </Pressable>
          )}

          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            ℹ Internal transfers & unpaid recurring bills are excluded from budget spent totals.
          </Text>

          <View style={styles.sectionHeader}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              CATEGORY BUDGETS ({categoryBudgets.length})
            </Text>
            <Pressable
              onPress={() => openNewBudget(categories.find((c) => c.kind === 'expense')?.id ?? null)}
              hitSlop={6}
              style={styles.inlineAddBtn}
            >
              <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary, fontWeight: '700' }]}>
                + Add Budget
              </Text>
            </Pressable>
          </View>

          {categoryBudgets.map((b) => {
            const cat = b.categoryId ? categoryMap.get(b.categoryId) : null;
            const meta = renderStatusMeta(b);
            const fillPct = Math.min(100, Math.max(0, Math.round(b.utilizationBps / 100)));
            const displayPct = Math.round(b.utilizationBps / 100);
            const overspentMinor = subtractMinor(b.spentMinor, b.limitMinor);
            const isTrendActive = trendTargetCategoryId === b.categoryId;

            return (
              <Pressable
                key={b.id}
                onPress={() => openEditBudget(b)}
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
                <View style={styles.cardHeader}>
                  <View style={styles.catTitleWrap}>
                    <View
                      style={[
                        styles.catIconDot,
                        {
                          backgroundColor: `${cat?.colorToken ?? '#64748B'}24`,
                          borderColor: `${cat?.colorToken ?? '#64748B'}55`,
                        },
                      ]}
                    >
                      <Ionicons
                        name={resolveCategoryIconName(cat?.iconName)}
                        size={18}
                        color={getCategoryDisplayColor(cat?.colorToken ?? '#64748B', tokens.mode)}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[tokens.typography.heading3, { color: tokens.colors.textPrimary, flexShrink: 1 }]}
                    >
                      {b.categoryName ?? 'Category'}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: meta.badgeBg, borderRadius: tokens.radius.full },
                    ]}
                  >
                    <Ionicons name={meta.icon} size={13} color={meta.badgeText} />
                    <Text style={[tokens.typography.caption, { fontSize: 11, color: meta.badgeText, fontWeight: '700' }]}>
                      {meta.label}
                    </Text>
                  </View>
                </View>

                <View style={styles.amountLine}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary, flex: 1 }]}
                  >
                    {formatMinorAmount(b.spentMinor, {
                      currencyCode: b.currencyCode,
                      showDecimals,
                      masked: balancesMasked,
                    })}{' '}
                    /{' '}
                    {formatMinorAmount(b.limitMinor, {
                      currencyCode: b.currencyCode,
                      showDecimals,
                      masked: balancesMasked,
                    })}
                  </Text>
                  <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textSecondary }]}>
                    ({displayPct}%)
                  </Text>
                </View>

                <View
                  style={[
                    styles.progressTrack,
                    { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.full },
                  ]}
                >
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${fillPct}%`,
                        backgroundColor: meta.fillColor,
                        borderRadius: tokens.radius.full,
                      },
                    ]}
                  />
                </View>

                <View style={styles.cardFooter}>
                  <Text
                    style={[
                      tokens.typography.caption,
                      {
                        color:
                          b.statusFlag === 'exceeded'
                            ? tokens.colors.expense
                            : tokens.colors.textSecondary,
                        fontWeight: b.statusFlag === 'exceeded' ? '600' : '400',
                      },
                    ]}
                  >
                    {b.statusFlag === 'exceeded'
                      ? `Overspent by ${formatMinorAmount(overspentMinor, {
                          currencyCode: b.currencyCode,
                          showDecimals,
                          masked: balancesMasked,
                        })}`
                      : `Remaining: ${formatMinorAmount(b.remainingMinor, {
                          currencyCode: b.currencyCode,
                          showDecimals,
                          masked: balancesMasked,
                        })}`}
                  </Text>

                  <Pressable
                    onPress={() => setTrendTargetCategoryId(isTrendActive ? null : b.categoryId)}
                    hitSlop={8}
                  >
                    <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary, fontWeight: '600' }]}>
                      {isTrendActive ? 'Viewing Trend' : '4m Trend ▾'}
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            );
          })}
        </>
      )}

      <View style={{ gap: tokens.spacing.sm, marginTop: tokens.spacing.xs }}>
        <View style={styles.sectionHeader}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            HISTORICAL COMPARISON (4M) — {trendTargetName}
          </Text>
          {trendTargetCategoryId !== null ? (
            <Pressable onPress={() => setTrendTargetCategoryId(null)} hitSlop={8}>
              <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary }]}>
                Overall
              </Text>
            </Pressable>
          ) : null}
        </View>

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
          {trendRows.map((row) => {
            const limit = row.limitMinor;
            const ratioPct =
              limit && limit > 0
                ? Math.min(100, Math.round((row.spentMinor / limit) * 100))
                : row.spentMinor > 0
                  ? 100
                  : 0;
            const barColor =
              limit && limit > 0
                ? row.spentMinor >= limit
                  ? tokens.colors.expense
                  : row.spentMinor * 10000 >= limit * 8000
                    ? tokens.colors.warning
                    : tokens.colors.brandPrimary
                : tokens.colors.info;

            return (
              <View key={row.budgetMonth} style={{ gap: 4 }}>
                <View style={styles.trendTopRow}>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '600', width: 64 }]}>
                    {formatMonthLabel(row.budgetMonth)}
                  </Text>
                  <View
                    style={[
                      styles.progressTrack,
                      {
                        flex: 1,
                        backgroundColor: tokens.colors.bgSurfaceMuted,
                        borderRadius: tokens.radius.full,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${ratioPct}%`,
                          backgroundColor: barColor,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary, minWidth: 96, textAlign: 'right' }]}>
                    {formatMinorAmount(row.spentMinor, {
                      currencyCode: primaryCurrency,
                      compact: true,
                      labelStyle: 'none',
                      masked: balancesMasked,
                    })}
                    {limit
                      ? ` / ${formatMinorAmount(limit, {
                          currencyCode: primaryCurrency,
                          compact: true,
                          labelStyle: 'none',
                          masked: balancesMasked,
                        })}`
                      : ''}
                  </Text>
                </View>

                {row.momDeltaMinor !== null && row.prevMonthShort ? (
                  <Text
                    style={[
                      tokens.typography.caption,
                      {
                        fontSize: 11,
                        color:
                          row.momDeltaMinor > 0
                            ? tokens.colors.expense
                            : row.momDeltaMinor < 0
                              ? tokens.colors.income
                              : tokens.colors.textMuted,
                      },
                    ]}
                  >
                    {formatMinorAmount(row.momDeltaMinor, {
                      currencyCode: primaryCurrency,
                      signMode: 'arithmetic',
                      showDecimals: false,
                      masked: balancesMasked,
                    })}{' '}
                    vs {row.prevMonthShort}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>

      <MonthJumpSheet
        visible={monthJumpOpen}
        year={parseMonthKey(budgetMonth).year}
        month={parseMonthKey(budgetMonth).month}
        maxYear={nextMonthDate.getFullYear()}
        maxMonth={nextMonthDate.getMonth() + 1}
        onSelectMonth={(y, m) => {
          const nextKey: MonthKey = `${y}-${String(m).padStart(2, '0')}`;
          refreshBudgets(nextKey).catch(() => {});
        }}
        onClose={() => setMonthJumpOpen(false)}
      />

      <BudgetFormSheet
        visible={formOpen}
        budgetMonth={budgetMonth}
        currencyCode={primaryCurrency}
        existingBudget={editingBudget}
        existingBudgetsForMonth={allMonthBudgets}
        categories={categories}
        defaultScopeCategoryId={defaultScopeCategoryId}
        onSave={upsertBudget}
        onDelete={deleteBudget}
        onClose={() => setFormOpen(false)}
      />
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  monthPill: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    gap: 2,
  },
  monthStepBtn: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  emptyCard: { alignItems: 'center', gap: 10 },
  emptyIcon: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: { height: 8, flex: 1, overflow: 'hidden' },
  progressFill: { height: 8 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  dashedPrompt: { borderWidth: 1.5, borderStyle: 'dashed', flexDirection: 'row', alignItems: 'center', gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  inlineAddBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  catTitleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  catIconDot: {
    width: 34,
    height: 34,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountLine: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  trendTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});