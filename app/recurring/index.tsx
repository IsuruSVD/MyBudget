import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  MarkPaidSheet,
  PrimaryButton,
  ScreenShell,
  SkipConfirmationSheet,
  SnoozeSheet,
  getOccurrenceBadgeStyle,
  resolveCategoryIconName,
} from '@/components';
import type { UpcomingRecurringItem } from '@/db';
import { useAppStore } from '@/store';
import { getCategoryDisplayColor, getSelectedChipTextColor, useTheme } from '@/theme';
import type { IsoDateString, RecurringRule } from '@/types';
import {
  daysInMonth,
  formatDisplayDate,
  formatMinorAmount,
  formatMonthLabel,
  todayIsoDate,
} from '@/utils';

type MainTab = 'upcoming' | 'rules';
type UpcomingMode = 'list' | 'calendar';
type RuleFilter = 'all' | 'expense' | 'income' | 'active' | 'paused';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

export function formatRuleFrequencyLabel(rule: RecurringRule): string {
  switch (rule.frequency) {
    case 'daily':
      return 'Daily';
    case 'weekly':
      return 'Weekly';
    case 'monthly':
      return `Monthly (Day ${rule.anchorDay})`;
    case 'quarterly':
      return `Quarterly (Day ${rule.anchorDay})`;
    case 'semi_annual':
      return `Every 6 Months (Day ${rule.anchorDay})`;
    case 'yearly':
      return 'Yearly';
    case 'custom': {
      const unit = rule.customUnit ?? 'month';
      const plural = rule.intervalCount === 1 ? unit : `${unit}s`;
      return `Every ${rule.intervalCount} ${plural}`;
    }
  }
}

export default function RecurringHomeScreen() {
  const { tokens } = useTheme();
  const router = useRouter();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const params = useLocalSearchParams<{ tab?: string; occurrenceId?: string; action?: string }>();

  const recurringRules = useAppStore((s) => s.recurringRules);
  const upcomingOccurrences = useAppStore((s) => s.upcomingOccurrences);
  const accounts = useAppStore((s) => s.accounts);
  const categories = useAppStore((s) => s.categories);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const refreshRecurring = useAppStore((s) => s.refreshRecurring);
  const markOccurrencePaid = useAppStore((s) => s.markOccurrencePaid);
  const skipOccurrence = useAppStore((s) => s.skipOccurrence);
  const snoozeOccurrence = useAppStore((s) => s.snoozeOccurrence);

  const today = todayIsoDate();
  const now = new Date();

  const [activeTab, setActiveTab] = useState<MainTab>(
    params.tab === 'rules' ? 'rules' : 'upcoming',
  );
  const [upcomingMode, setUpcomingMode] = useState<UpcomingMode>('list');
  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('all');

  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth() + 1);
  const [selectedCalDate, setSelectedCalDate] = useState<IsoDateString | null>(null);

  const [payingItem, setPayingItem] = useState<UpcomingRecurringItem | null>(null);
  const [skippingItem, setSkippingItem] = useState<UpcomingRecurringItem | null>(null);
  const [snoozingItem, setSnoozingItem] = useState<UpcomingRecurringItem | null>(null);

  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  useEffect(() => {
    refreshRecurring().catch(() => {});
  }, [refreshRecurring]);

  useEffect(() => {
    if (params.tab !== 'rules' && params.tab !== 'upcoming') return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (params.tab === 'rules') setActiveTab('rules');
      else if (params.tab === 'upcoming') setActiveTab('upcoming');
    });
    return () => {
      active = false;
    };
  }, [params.tab]);

  useEffect(() => {
    if (params.occurrenceId && params.action === 'review' && upcomingOccurrences.length > 0) {
      const match = upcomingOccurrences.find(
        (item) => item.occurrence.id === params.occurrenceId,
      );
      if (match) {
        let active = true;
        void Promise.resolve().then(() => {
          if (!active) return;
          setActiveTab('upcoming');
          setPayingItem(match);
        });
        return () => {
          active = false;
        };
      }
    }
  }, [params.occurrenceId, params.action, upcomingOccurrences]);

  const calendarMonthKey = `${calYear}-${String(calMonth).padStart(2, '0')}`;

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(calYear, calMonth - 1, 1).getDay();
    const totalDays = daysInMonth(calYear, calMonth);
    const cells: Array<{ day: number | null; isoDate: IsoDateString | null }> = [];
    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ day: null, isoDate: null });
    }
    for (let d = 1; d <= totalDays; d += 1) {
      const iso = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, isoDate: iso });
    }
    return cells;
  }, [calYear, calMonth]);

  const occurrencesByDate = useMemo(() => {
    const map = new Map<IsoDateString, UpcomingRecurringItem[]>();
    for (const item of upcomingOccurrences) {
      const d = item.occurrence.effectiveDueDate;
      const list = map.get(d);
      if (list) list.push(item);
      else map.set(d, [item]);
    }
    return map;
  }, [upcomingOccurrences]);

  const filteredUpcoming = useMemo(() => {
    if (upcomingMode === 'calendar' && selectedCalDate) {
      return upcomingOccurrences.filter(
        (item) => item.occurrence.effectiveDueDate === selectedCalDate,
      );
    }
    return upcomingOccurrences;
  }, [upcomingOccurrences, upcomingMode, selectedCalDate]);

  const filteredRules = useMemo(() => {
    return recurringRules.filter((r) => {
      if (ruleFilter === 'expense') return r.type === 'expense';
      if (ruleFilter === 'income') return r.type === 'income';
      if (ruleFilter === 'active') return r.isActive;
      if (ruleFilter === 'paused') return !r.isActive;
      return true;
    });
  }, [recurringRules, ruleFilter]);

  const stepCalendarMonth = (delta: -1 | 1) => {
    const d = new Date(calYear, calMonth - 1 + delta, 1);
    setCalYear(d.getFullYear());
    setCalMonth(d.getMonth() + 1);
    setSelectedCalDate(null);
  };

  return (
    <ScreenShell
      title="Recurring"
      subtitle="Bills, Subscriptions & Scheduled Income"
      rightSlot={
        <Pressable
          accessibilityLabel="Create recurring rule"
          onPress={() => router.push('/recurring/new')}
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
          styles.segmentedTrack,
          {
            backgroundColor: tokens.colors.bgSurfaceMuted,
            borderRadius: tokens.radius.md,
            borderColor: tokens.colors.borderSubtle,
          },
        ]}
      >
        {(
          [
            { key: 'upcoming', label: `Upcoming (${upcomingOccurrences.length})` },
            { key: 'rules', label: `Rules (${recurringRules.length})` },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setActiveTab(tab.key)}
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
                    color: active ? tokens.colors.textPrimary : tokens.colors.textSecondary,
                    fontSize: 13,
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

      {activeTab === 'upcoming' ? (
        <>
          <View style={styles.topUtilityRow}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, flex: 1 }]}>
              Scheduled & overdue items are NOT included in completed expenses until marked paid.
            </Text>
            <View
              style={[
                styles.viewToggle,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.full,
                },
              ]}
            >
              {(['list', 'calendar'] as const).map((m) => {
                const active = upcomingMode === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setUpcomingMode(m)}
                    hitSlop={4}
                    style={[
                      styles.viewToggleBtn,
                      {
                        backgroundColor: active ? tokens.colors.brandPrimarySoft : 'transparent',
                        borderRadius: tokens.radius.full,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        tokens.typography.caption,
                        { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' },
                      ]}
                    >
                      {m === 'list' ? 'List' : 'Calendar'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {upcomingMode === 'calendar' ? (
            <View
              style={[
                tokens.elevation.sm,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderRadius: tokens.radius.lg,
                  padding: tokens.spacing.md,
                  gap: tokens.spacing.sm,
                },
              ]}
            >
              <View style={styles.calHeader}>
                <Pressable onPress={() => stepCalendarMonth(-1)} style={styles.calStepBtn}>
                  <Ionicons name="chevron-back" size={18} color={tokens.colors.textPrimary} />
                </Pressable>
                <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
                  {formatMonthLabel(calendarMonthKey)}
                </Text>
                <Pressable onPress={() => stepCalendarMonth(1)} style={styles.calStepBtn}>
                  <Ionicons name="chevron-forward" size={18} color={tokens.colors.textPrimary} />
                </Pressable>
              </View>

              <View style={styles.weekdayRow}>
                {WEEKDAYS.map((wd) => (
                  <Text
                    key={wd}
                    style={[
                      tokens.typography.caption,
                      { width: '14.2%', textAlign: 'center', color: tokens.colors.textMuted, fontSize: 11 },
                    ]}
                  >
                    {wd}
                  </Text>
                ))}
              </View>

              <View style={styles.calGrid}>
                {calendarCells.map((cell, idx) => {
                  if (!cell.day || !cell.isoDate) {
                    return <View key={`empty-${idx}`} style={styles.calCell} />;
                  }
                  const dayItems = occurrencesByDate.get(cell.isoDate) ?? [];
                  const hasExpense = dayItems.some((i) => i.type === 'expense');
                  const hasIncome = dayItems.some((i) => i.type === 'income');
                  const hasDueOrOverdue = dayItems.some(
                    (i) => i.occurrence.effectiveDueDate <= today,
                  );
                  const selected = selectedCalDate === cell.isoDate;

                  return (
                    <Pressable
                      key={cell.isoDate}
                      onPress={() =>
                        setSelectedCalDate(selected ? null : cell.isoDate)
                      }
                      style={[
                        styles.calCell,
                        {
                          backgroundColor: selected
                            ? tokens.colors.brandPrimarySoft
                            : 'transparent',
                          borderColor: hasDueOrOverdue
                            ? tokens.colors.warning
                            : selected
                              ? tokens.colors.brandPrimary
                              : 'transparent',
                          borderWidth: hasDueOrOverdue || selected ? 1.5 : 0,
                          borderRadius: tokens.radius.sm,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          tokens.typography.caption,
                          {
                            color: selected ? selectedTextColor : tokens.colors.textPrimary,
                            fontWeight: cell.isoDate === today || selected ? '700' : '400',
                          },
                        ]}
                      >
                        {cell.day}
                      </Text>
                      <View style={styles.dotRow}>
                        {hasExpense ? (
                          <View style={[styles.calDot, { backgroundColor: tokens.colors.expense }]} />
                        ) : null}
                        {hasIncome ? (
                          <View style={[styles.calDot, { backgroundColor: tokens.colors.income }]} />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {selectedCalDate ? (
                <View style={styles.calFilterPill}>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Showing {formatDisplayDate(selectedCalDate)} ({selectedCalDate})
                  </Text>
                  <Pressable onPress={() => setSelectedCalDate(null)} hitSlop={8}>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary, fontWeight: '600' }]}>
                      Clear
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}

          {filteredUpcoming.length === 0 ? (
            <View
              style={[
                tokens.elevation.sm,
                styles.emptyCard,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderRadius: tokens.radius.lg,
                  padding: tokens.spacing.xxl,
                },
              ]}
            >
              <Ionicons name="calendar-outline" size={32} color={tokens.colors.textMuted} />
              <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
                No upcoming occurrences
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, textAlign: 'center' }]}>
                Add a recurring bill or salary rule to track upcoming due dates and reminders.
              </Text>
              <PrimaryButton
                label="+ New Recurring Rule"
                onPress={() => router.push('/recurring/new')}
                style={{ width: '100%' }}
              />
            </View>
          ) : (
            filteredUpcoming.map((item) => {
              const badge = getOccurrenceBadgeStyle(item.occurrence, today, tokens);
              const cat = categoryMap.get(item.categoryId);
              const acc = accountMap.get(item.accountId);
              const isIncome = item.type === 'income';
              const payLabel = isIncome ? 'Confirm Receipt' : 'Mark Paid';

              return (
                <View
                  key={item.occurrence.id}
                  style={[
                    styles.dashedCard,
                    {
                      backgroundColor: tokens.colors.bgSurface,
                      borderColor: badge.borderColor,
                      borderRadius: tokens.radius.lg,
                      padding: tokens.spacing.md,
                      gap: tokens.spacing.sm,
                    },
                  ]}
                >
                  <View style={styles.cardTop}>
                    <View
                      style={[
                        styles.catIconCircle,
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

                    <View style={{ flex: 1, flexShrink: 1 }}>
                      <View style={styles.titleBadgeRow}>
                        <Text
                          numberOfLines={1}
                          style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary, flexShrink: 1 }]}
                        >
                          {item.ruleTitle}
                        </Text>
                        <View
                          style={[
                            styles.statusBadge,
                            { backgroundColor: badge.bgColor, borderRadius: tokens.radius.full },
                          ]}
                        >
                          <Text style={[tokens.typography.caption, { fontSize: 11, color: badge.textColor, fontWeight: '700' }]}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>
                      <Text numberOfLines={1} style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                        Due: {formatDisplayDate(item.occurrence.effectiveDueDate)} • {acc?.name ?? 'Account'} •{' '}
                        {item.recordingMode === 'auto_record' ? 'Auto' : 'Manual'}
                      </Text>
                    </View>

                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      style={[
                        tokens.typography.monoAmountMd,
                        {
                          color: isIncome ? tokens.colors.income : tokens.colors.expense,
                          maxWidth: 130,
                        },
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

                  <View style={styles.actionRow}>
                    <Pressable
                      onPress={() => setPayingItem(item)}
                      style={[
                        styles.occBtn,
                        {
                          flex: 1.35,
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
                            color: selectedTextColor,
                            fontWeight: '700',
                            flexShrink: 1,
                            textAlign: 'center',
                          },
                        ]}
                      >
                        {payLabel}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => setSnoozingItem(item)}
                      style={[
                        styles.occBtn,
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
                      onPress={() => setSkippingItem(item)}
                      style={[
                        styles.occBtn,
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
            })
          )}
        </>
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterStrip}>
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'expense', label: 'Expenses' },
                { key: 'income', label: 'Income' },
                { key: 'active', label: 'Active' },
                { key: 'paused', label: 'Paused' },
              ] as const
            ).map((f) => {
              const active = ruleFilter === f.key;
              return (
                <Pressable
                  key={f.key}
                  onPress={() => setRuleFilter(f.key)}
                  hitSlop={4}
                  style={[
                    styles.filterPill,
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
                      { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' },
                    ]}
                  >
                    {f.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {filteredRules.length === 0 ? (
            <View
              style={[
                tokens.elevation.sm,
                styles.emptyCard,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderRadius: tokens.radius.lg,
                  padding: tokens.spacing.xxl,
                },
              ]}
            >
              <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
                No recurring rules found
              </Text>
              <PrimaryButton
                label="+ New Recurring Rule"
                onPress={() => router.push('/recurring/new')}
                style={{ width: '100%' }}
              />
            </View>
          ) : (
            filteredRules.map((rule) => {
              const cat = categoryMap.get(rule.categoryId);
              const acc = accountMap.get(rule.accountId);
              const isAuto = rule.recordingMode === 'auto_record';
              const isEnded = rule.endDate !== null && rule.nextDueDate > rule.endDate;

              return (
                <Pressable
                  key={rule.id}
                  onPress={() =>
                    router.push({ pathname: '/recurring/[id]', params: { id: rule.id } })
                  }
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
                  <View style={styles.ruleTopRow}>
                    <Text
                      numberOfLines={1}
                      style={[tokens.typography.heading3, { color: tokens.colors.textPrimary, flex: 1 }]}
                    >
                      {rule.title}
                    </Text>
                    <Text
                      style={[
                        tokens.typography.monoAmountMd,
                        {
                          color:
                            rule.type === 'income' ? tokens.colors.income : tokens.colors.expense,
                        },
                      ]}
                    >
                      {formatMinorAmount(
                        rule.type === 'income' ? rule.amountMinor : -rule.amountMinor,
                        {
                          currencyCode: rule.currencyCode,
                          signMode: 'arithmetic',
                          showDecimals,
                          masked: balancesMasked,
                        },
                      )}
                    </Text>
                  </View>

                  <Text numberOfLines={1} style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    {formatRuleFrequencyLabel(rule)} • {cat?.name ?? 'Category'} • {acc?.name ?? 'Account'}
                  </Text>

                  <View style={styles.ruleBadgeRow}>
                    <View
                      style={[
                        styles.modeBadge,
                        {
                          backgroundColor: isAuto ? tokens.colors.warningBg : tokens.colors.infoBg,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          tokens.typography.caption,
                          {
                            fontSize: 11,
                            color: isAuto ? tokens.colors.warning : tokens.colors.info,
                            fontWeight: '700',
                          },
                        ]}
                      >
                        {isAuto ? 'Auto Record' : 'Manual Confirm'}
                      </Text>
                    </View>

                    {!rule.isActive ? (
                      <View
                        style={[
                          styles.modeBadge,
                          { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.full },
                        ]}
                      >
                        <Text style={[tokens.typography.caption, { fontSize: 11, color: tokens.colors.textMuted, fontWeight: '700' }]}>
                          Paused
                        </Text>
                      </View>
                    ) : null}

                    <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted, marginLeft: 'auto' }]}>
                      {isEnded ? 'Ended' : `Next: ${formatDisplayDate(rule.nextDueDate)}`}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}

          <PrimaryButton
            label="+ New Recurring Rule"
            onPress={() => router.push('/recurring/new')}
          />
        </>
      )}

      <MarkPaidSheet
        visible={payingItem !== null}
        item={payingItem}
        accounts={accounts}
        onConfirm={markOccurrencePaid}
        onClose={() => setPayingItem(null)}
      />

      <SnoozeSheet
        visible={snoozingItem !== null}
        item={snoozingItem}
        onConfirm={snoozeOccurrence}
        onClose={() => setSnoozingItem(null)}
      />

      <SkipConfirmationSheet
        visible={skippingItem !== null}
        item={skippingItem}
        onConfirm={(occId) => skipOccurrence(occId)}
        onClose={() => setSkippingItem(null)}
      />
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  addBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  segmentedTrack: { minHeight: 48, flexDirection: 'row', padding: 4, borderWidth: 1, gap: 4 },
  segmentedTab: { flex: 1, minHeight: 40, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  topUtilityRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  viewToggle: { flexDirection: 'row', padding: 3, borderWidth: 1, gap: 2 },
  viewToggleBtn: { minHeight: 44, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  calHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calStepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  weekdayRow: { flexDirection: 'row', justifyContent: 'space-between' },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCell: { width: '14.28%', minHeight: 44, alignItems: 'center', justifyContent: 'center', gap: 2 },
  dotRow: { flexDirection: 'row', gap: 3, minHeight: 6 },
  calDot: { width: 5, height: 5, borderRadius: 9999 },
  calFilterPill: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 },
  emptyCard: { alignItems: 'center', gap: 10 },
  dashedCard: { borderWidth: 1.5, borderStyle: 'dashed' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  catIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 2 },
  actionRow: { flexDirection: 'row', gap: 8 },
  occBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  filterStrip: { gap: 8, paddingVertical: 2 },
  filterPill: { minHeight: 44, paddingHorizontal: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  ruleTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  ruleBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  modeBadge: { paddingHorizontal: 10, paddingVertical: 3 },
});