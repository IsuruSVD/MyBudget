import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  MarkPaidSheet,
  PrimaryButton,
  SecondaryButton,
  SkipConfirmationSheet,
  SnoozeSheet,
  getOccurrenceBadgeStyle,
} from '@/components';
import { recurringRepository, type UpcomingRecurringItem } from '@/db';
import { useAppStore } from '@/store';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { RecurringOccurrence } from '@/types';
import { formatDisplayDate, formatMinorAmount, todayIsoDate } from '@/utils';
import { formatRuleFrequencyLabel } from './index';

export default function RecurringRuleDetailScreen() {
  const { tokens } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const recurringRules = useAppStore((s) => s.recurringRules);
  const upcomingOccurrences = useAppStore((s) => s.upcomingOccurrences);
  const accounts = useAppStore((s) => s.accounts);
  const categories = useAppStore((s) => s.categories);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const toggleRecurringRuleActive = useAppStore((s) => s.toggleRecurringRuleActive);
  const markOccurrencePaid = useAppStore((s) => s.markOccurrencePaid);
  const skipOccurrence = useAppStore((s) => s.skipOccurrence);
  const snoozeOccurrence = useAppStore((s) => s.snoozeOccurrence);

  const rule = useMemo(() => recurringRules.find((r) => r.id === id) ?? null, [recurringRules, id]);
  const account = useMemo(
    () => accounts.find((a) => a.id === rule?.accountId) ?? null,
    [accounts, rule?.accountId],
  );
  const category = useMemo(
    () => categories.find((c) => c.id === rule?.categoryId) ?? null,
    [categories, rule?.categoryId],
  );

  const [history, setHistory] = useState<RecurringOccurrence[]>([]);
  const [payingItem, setPayingItem] = useState<UpcomingRecurringItem | null>(null);
  const [skippingItem, setSkippingItem] = useState<UpcomingRecurringItem | null>(null);
  const [snoozingItem, setSnoozingItem] = useState<UpcomingRecurringItem | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  const today = todayIsoDate();

  const loadHistory = useCallback(async () => {
    if (!id) return;
    try {
      const rows = await recurringRepository.listPaymentHistory(id);
      setHistory(rows);
    } catch {
      // Safe fallback.
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadHistory();
    });
    return () => {
      active = false;
    };
  }, [loadHistory, upcomingOccurrences]);

  const ruleUpcoming = useMemo(
    () => upcomingOccurrences.filter((item) => item.occurrence.recurringRuleId === id).slice(0, 3),
    [upcomingOccurrences, id],
  );

  const terminalHistory = useMemo(
    () =>
      history.filter(
        (occ) => occ.status === 'paid' || occ.status === 'skipped' || occ.status === 'cancelled',
      ),
    [history],
  );

  const handleToggleActive = async () => {
    if (!rule) return;
    setIsToggling(true);
    try {
      await toggleRecurringRuleActive(rule.id, !rule.isActive);
    } finally {
      setIsToggling(false);
    }
  };

  if (!rule) {
    return (
      <View style={[styles.centerWrap, { backgroundColor: tokens.colors.bgCanvas }]}>
        <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
          Recurring rule not found.
        </Text>
      </View>
    );
  }

  const isAuto = rule.recordingMode === 'auto_record';

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.colors.bgCanvas }}
      contentContainerStyle={{
        padding: tokens.spacing.lg,
        gap: tokens.spacing.md,
        paddingBottom: tokens.spacing.xxxl,
      }}
    >
      <View
        style={[
          tokens.elevation.md,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.xl,
            padding: tokens.spacing.xl,
            gap: tokens.spacing.xs,
          },
        ]}
      >
        <View style={styles.badgeRow}>
          <View
            style={[
              styles.badge,
              {
                backgroundColor: isAuto ? tokens.colors.warningBg : tokens.colors.infoBg,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text
              style={[
                tokens.typography.caption,
                { fontSize: 11, color: isAuto ? tokens.colors.warning : tokens.colors.info, fontWeight: '700' },
              ]}
            >
              {isAuto ? 'Auto Record' : 'Manual Confirm'}
            </Text>
          </View>

          {!rule.isActive ? (
            <View
              style={[
                styles.badge,
                { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.full },
              ]}
            >
              <Text style={[tokens.typography.caption, { fontSize: 11, color: tokens.colors.textMuted, fontWeight: '700' }]}>
                Paused
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
          {rule.title}
        </Text>

        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={[
            tokens.typography.displayHero,
            { color: rule.type === 'income' ? tokens.colors.income : tokens.colors.expense },
          ]}
        >
          {formatMinorAmount(rule.type === 'income' ? rule.amountMinor : -rule.amountMinor, {
            currencyCode: rule.currencyCode,
            signMode: 'arithmetic',
            showDecimals,
            masked: balancesMasked,
          })}
        </Text>

        <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
          {formatRuleFrequencyLabel(rule)} • {category?.name ?? 'Category'} • {account?.name ?? 'Account'}
        </Text>

        <View style={styles.actionRow}>
          <PrimaryButton
            label="Edit Rule"
            onPress={() => router.push({ pathname: '/recurring/new', params: { id: rule.id } })}
            style={{ flex: 1 }}
          />
          <SecondaryButton
            label={rule.isActive ? 'Pause' : 'Resume'}
            loading={isToggling}
            onPress={handleToggleActive}
            style={{ flex: 1 }}
          />
        </View>
      </View>

      <View style={{ gap: tokens.spacing.sm }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          UPCOMING OCCURRENCES ({ruleUpcoming.length})
        </Text>
        {ruleUpcoming.length === 0 ? (
          <View
            style={[
              tokens.elevation.sm,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
              },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              No pending upcoming occurrences for this rule.
            </Text>
          </View>
        ) : (
          ruleUpcoming.map((item) => {
            const badge = getOccurrenceBadgeStyle(item.occurrence, today, tokens);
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
                <View style={styles.occTop}>
                  <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                    Due {formatDisplayDate(item.occurrence.effectiveDueDate)}
                  </Text>
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: badge.bgColor, borderRadius: tokens.radius.full },
                    ]}
                  >
                    <Text style={[tokens.typography.caption, { fontSize: 11, color: badge.textColor, fontWeight: '700' }]}>
                      {badge.label}
                    </Text>
                  </View>
                </View>

                <View style={styles.actionRow}>
                  <Pressable
                    onPress={() => setPayingItem(item)}
                    style={[
                      styles.occBtn,
                      { flex: 1.3, backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.sm },
                    ]}
                  >
                    <Text style={[tokens.typography.caption, { color: selectedTextColor, fontWeight: '700' }]}>
                      {rule.type === 'income' ? 'Confirm Receipt' : 'Mark Paid'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setSnoozingItem(item)}
                    style={[
                      styles.occBtn,
                      { flex: 1, backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.sm },
                    ]}
                  >
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, fontWeight: '600' }]}>
                      Snooze
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setSkippingItem(item)}
                    style={[
                      styles.occBtn,
                      { flex: 0.9, backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.sm },
                    ]}
                  >
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, fontWeight: '600' }]}>
                      Skip
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </View>

      <View style={{ gap: tokens.spacing.sm }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          PAYMENT HISTORY ({terminalHistory.length})
        </Text>
        {terminalHistory.length === 0 ? (
          <View
            style={[
              tokens.elevation.sm,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
              },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              No paid, skipped, or cancelled occurrences yet.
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
            {terminalHistory.map((occ, idx) => {
              const isPaid = occ.status === 'paid';
              const isSkipped = occ.status === 'skipped';
              const actualAmount = occ.paidAmountMinor ?? occ.expectedAmountMinor;
              const amountChanged = isPaid && occ.paidAmountMinor !== null && occ.paidAmountMinor !== occ.expectedAmountMinor;

              return (
                <View
                  key={occ.id}
                  style={[
                    styles.historyRow,
                    {
                      borderBottomWidth: idx < terminalHistory.length - 1 ? 1 : 0,
                      borderBottomColor: tokens.colors.borderSubtle,
                      paddingHorizontal: tokens.spacing.lg,
                    },
                  ]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.badgeRow}>
                      <View
                        style={[
                          styles.badge,
                          {
                            backgroundColor: isPaid
                              ? tokens.colors.incomeBg
                              : tokens.colors.bgSurfaceMuted,
                            borderRadius: tokens.radius.full,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            tokens.typography.caption,
                            {
                              fontSize: 11,
                              color: isPaid
                                ? tokens.colors.income
                                : isSkipped
                                  ? tokens.colors.textSecondary
                                  : tokens.colors.textMuted,
                              fontWeight: '700',
                            },
                          ]}
                        >
                          {isPaid ? 'Paid' : isSkipped ? 'Skipped' : 'Cancelled'}
                        </Text>
                      </View>
                      <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                        {formatDisplayDate(occ.scheduledDate)}
                      </Text>
                    </View>

                    {isPaid ? (
                      <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                        {formatMinorAmount(actualAmount, {
                          currencyCode: occ.currencyCode,
                          showDecimals,
                          masked: balancesMasked,
                        })}
                        {amountChanged
                          ? ` (expected ${formatMinorAmount(occ.expectedAmountMinor, {
                              currencyCode: occ.currencyCode,
                              showDecimals,
                              masked: balancesMasked,
                            })})`
                          : ''}
                      </Text>
                    ) : null}
                  </View>

                  {isPaid && occ.linkedTransactionId ? (
                    <Pressable
                      onPress={() =>
                        router.push({
                          pathname: '/transaction/[id]',
                          params: { id: occ.linkedTransactionId as string },
                        })
                      }
                      hitSlop={8}
                      style={styles.txLinkBtn}
                    >
                      <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary, fontWeight: '700' }]}>
                        View Tx →
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </View>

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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { paddingHorizontal: 10, paddingVertical: 3 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  dashedCard: { borderWidth: 1.5, borderStyle: 'dashed' },
  occTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  occBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  historyRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 10 },
  txLinkBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
});