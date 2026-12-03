import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LoanFormSheet, PrimaryButton, ScreenShell } from '@/components';
import { useAppStore } from '@/store';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { Bps, Loan, LoanDirection } from '@/types';
import { formatDisplayDate, formatMinorAmount, subtractMinor, todayIsoDate } from '@/utils';

type DirectionFilter = 'all' | LoanDirection;
type StatusFilter = 'active' | 'settled' | 'all';

const DIRECTION_TABS: ReadonlyArray<{ key: DirectionFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'borrowed', label: 'Borrowed' },
  { key: 'lent', label: 'Lent' },
];

const STATUS_FILTERS: ReadonlyArray<{ key: StatusFilter; label: string }> = [
  { key: 'active', label: 'Active' },
  { key: 'settled', label: 'Settled' },
  { key: 'all', label: 'All Statuses' },
];

function formatBpsPercent(bps: Bps): string {
  const whole = Math.floor(bps / 100);
  const rem = Math.abs(bps % 100);
  return rem === 0 ? `${whole}%` : `${whole}.${String(rem).padStart(2, '0')}%`;
}

function calcProgressPct(paidMinor: number, principalMinor: number): number {
  if (principalMinor <= 0) return 0;
  const pct = Number((BigInt(Math.max(0, paidMinor)) * 100n) / BigInt(principalMinor));
  return Math.min(100, Math.max(0, pct));
}

export default function LoansOverviewScreen() {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const router = useRouter();
  const today = todayIsoDate();

  const loans = useAppStore((s) => s.loans);
  const debtSummary = useAppStore((s) => s.debtSummary);
  const accounts = useAppStore((s) => s.accounts);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const toggleBalancesMasked = useAppStore((s) => s.toggleBalancesMasked);
  const isDbReady = useAppStore((s) => s.isDbReady);
  const refreshOverdueStatuses = useAppStore((s) => s.refreshOverdueStatuses);
  const createLoan = useAppStore((s) => s.createLoan);

  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    if (!isDbReady) return;
    void refreshOverdueStatuses().catch(() => {});
  }, [isDbReady, refreshOverdueStatuses]);

  const nonDeletedLoans = useMemo(
    () => loans.filter((l) => l.deletedAt === null),
    [loans],
  );

  const hasMixedCurrencies = useMemo(
    () =>
      nonDeletedLoans.some(
        (l) => l.status === 'active' && l.currencyCode !== primaryCurrency,
      ),
    [nonDeletedLoans, primaryCurrency],
  );

  const filteredLoans = useMemo(
    () =>
      nonDeletedLoans.filter((loan) => {
        if (directionFilter !== 'all' && loan.direction !== directionFilter) {
          return false;
        }
        if (statusFilter === 'active' && loan.status !== 'active') return false;
        if (statusFilter === 'settled' && loan.status !== 'settled') return false;
        return true;
      }),
    [nonDeletedLoans, directionFilter, statusFilter],
  );

  const borrowedOutstanding = debtSummary?.totalBorrowedOutstandingMinor ?? 0;
  const lentOutstanding = debtSummary?.totalLentOutstandingMinor ?? 0;
  const netPosition = debtSummary?.netDebtPositionMinor ?? 0;
  const nextDue = debtSummary?.nextInstallmentDue ?? null;
  const isNextOverdue = nextDue !== null && nextDue.dueDate < today;

  const getLoanStatusBadge = (status: Loan['status']) => {
    if (status === 'settled') {
      return { label: 'Settled', bg: tokens.colors.incomeBg, color: tokens.colors.income };
    }
    if (status === 'defaulted' || status === 'written_off') {
      return {
        label: status === 'defaulted' ? 'Defaulted' : 'Written Off',
        bg: tokens.colors.expenseBg,
        color: tokens.colors.expense,
      };
    }
    return { label: 'Active', bg: tokens.colors.brandPrimarySoft, color: selectedTextColor };
  };

  return (
    <ScreenShell
      title="Loans & Debts"
      subtitle="Borrowed obligations, lent receivables & schedules"
      rightSlot={
        <Pressable
          accessibilityLabel="Add loan or debt"
          onPress={() => setCreateOpen(true)}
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
      {/* Net Debt Position Hero Card */}
      <View
        style={[
          tokens.elevation.md,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.sm,
          },
        ]}
      >
        <View style={styles.heroHeaderRow}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            NET DEBT POSITION ({primaryCurrency})
          </Text>
          <Pressable
            accessibilityLabel={balancesMasked ? 'Show balances' : 'Hide balances'}
            onPress={toggleBalancesMasked}
            hitSlop={4}
            style={styles.eyeBtn}
          >
            <Ionicons
              name={balancesMasked ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={tokens.colors.textSecondary}
            />
          </Pressable>
        </View>

        <View style={styles.netHeroRow}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[
              tokens.typography.monoAmountLg,
              {
                color:
                  netPosition > 0
                    ? tokens.colors.income
                    : netPosition < 0
                      ? tokens.colors.expense
                      : tokens.colors.textPrimary,
              },
            ]}
          >
            {formatMinorAmount(netPosition, {
              currencyCode: primaryCurrency,
              signMode: 'arithmetic',
              showDecimals,
              masked: balancesMasked,
            })}
          </Text>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            {netPosition > 0
              ? '(Net Receivable)'
              : netPosition < 0
                ? '(Net Owed)'
                : '(Balanced)'}
          </Text>
        </View>

        <View style={styles.splitPillRow}>
          <View
            style={[
              styles.splitPill,
              { backgroundColor: tokens.colors.warningBg, borderRadius: tokens.radius.full },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.warning, fontWeight: '700' }]}>
              Borrowed:{' '}
              {formatMinorAmount(borrowedOutstanding, {
                currencyCode: primaryCurrency,
                showDecimals: false,
                masked: balancesMasked,
              })}
            </Text>
          </View>

          <View
            style={[
              styles.splitPill,
              { backgroundColor: tokens.colors.incomeBg, borderRadius: tokens.radius.full },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.income, fontWeight: '700' }]}>
              Lent:{' '}
              {formatMinorAmount(lentOutstanding, {
                currencyCode: primaryCurrency,
                showDecimals: false,
                masked: balancesMasked,
              })}
            </Text>
          </View>
        </View>

        {nextDue ? (
          <Pressable
            onPress={() =>
              router.push({ pathname: '/loans/[id]', params: { id: nextDue.loanId } })
            }
            hitSlop={4}
            style={[
              styles.nextDuePill,
              {
                backgroundColor: isNextOverdue
                  ? tokens.colors.expenseBg
                  : tokens.colors.warningBg,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <Ionicons
              name={isNextOverdue ? 'alert-circle' : 'time-outline'}
              size={16}
              color={isNextOverdue ? tokens.colors.expense : tokens.colors.warning}
            />
            <Text
              numberOfLines={1}
              style={[
                tokens.typography.caption,
                {
                  color: isNextOverdue ? tokens.colors.expense : tokens.colors.warning,
                  fontWeight: '700',
                  flex: 1,
                },
              ]}
            >
              {isNextOverdue ? 'Overdue' : `Next Due: ${formatDisplayDate(nextDue.dueDate)}`} •{' '}
              {nextDue.loanTitle} •{' '}
              {formatMinorAmount(nextDue.remainingScheduledMinor, {
                currencyCode: primaryCurrency,
                showDecimals: false,
                masked: balancesMasked,
              })}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={14}
              color={isNextOverdue ? tokens.colors.expense : tokens.colors.warning}
            />
          </Pressable>
        ) : null}

        {hasMixedCurrencies ? (
          <View
            style={[
              styles.infoBanner,
              {
                backgroundColor: tokens.colors.infoBg,
                borderColor: tokens.colors.info,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.sm,
              },
            ]}
          >
            <Ionicons name="information-circle" size={16} color={tokens.colors.info} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
              Summary reflects {primaryCurrency} loans only. Other currency loans are listed separately below.
            </Text>
          </View>
        ) : null}
      </View>

      {/* Direction Segmented Control */}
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
        {DIRECTION_TABS.map((tab) => {
          const active = directionFilter === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setDirectionFilter(tab.key)}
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

      {/* Status Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
      >
        {STATUS_FILTERS.map((opt) => {
          const active = statusFilter === opt.key;
          return (
            <Pressable
              key={opt.key}
              onPress={() => setStatusFilter(opt.key)}
              hitSlop={4}
              style={[
                styles.statusChip,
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
                numberOfLines={1}
                maxFontSizeMultiplier={1.35}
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

      {/* Loans List or Empty State */}
      {nonDeletedLoans.length === 0 ? (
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
            <Ionicons name="card-outline" size={28} color={selectedTextColor} />
          </View>
          <Text style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
            No loans or debts recorded
          </Text>
          <Text
            style={[
              tokens.typography.body,
              { color: tokens.colors.textSecondary, textAlign: 'center' },
            ]}
          >
            Track money you borrowed or lent with installment schedules and payment reminders.
          </Text>
          <PrimaryButton
            label="+ Add Loan / Debt"
            onPress={() => setCreateOpen(true)}
            style={{ width: '100%', marginTop: tokens.spacing.xs }}
          />
        </View>
      ) : filteredLoans.length === 0 ? (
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
            No loans match your filters
          </Text>
          <PrimaryButton
            label="Show All Loans"
            onPress={() => {
              setDirectionFilter('all');
              setStatusFilter('all');
            }}
            style={{ width: '100%', marginTop: tokens.spacing.xs }}
          />
        </View>
      ) : (
        <View style={{ gap: tokens.spacing.md }}>
          {filteredLoans.map((loan) => {
            const isBorrowed = loan.direction === 'borrowed';
            const paidPrincipalMinor = Math.max(
              0,
              subtractMinor(loan.principalMinor, loan.outstandingPrincipalMinor),
            );
            const pct = calcProgressPct(paidPrincipalMinor, loan.principalMinor);
            const statusBadge = getLoanStatusBadge(loan.status);

            return (
              <Pressable
                key={loan.id}
                onPress={() =>
                  router.push({ pathname: '/loans/[id]', params: { id: loan.id } })
                }
                style={({ pressed }) => [
                  tokens.elevation.sm,
                  styles.loanCard,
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
                <View style={styles.loanTopRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}
                    >
                      {loan.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}
                    >
                      {loan.counterpartyName} • {loan.repaymentFrequency.replace('_', ' ')} •{' '}
                      {loan.interestRateBps === 0
                        ? '0% Interest'
                        : `${formatBpsPercent(loan.interestRateBps)} APR`}
                    </Text>
                  </View>

                  <View style={styles.badgeCol}>
                    <View
                      style={[
                        styles.dirBadge,
                        {
                          backgroundColor: isBorrowed
                            ? tokens.colors.warningBg
                            : tokens.colors.infoBg,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Ionicons
                        name={isBorrowed ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
                        size={13}
                        color={isBorrowed ? tokens.colors.warning : tokens.colors.info}
                      />
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: isBorrowed ? tokens.colors.warning : tokens.colors.info,
                        }}
                      >
                        {isBorrowed ? 'Borrowed' : 'Lent'}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.smallStatusBadge,
                        { backgroundColor: statusBadge.bg, borderRadius: tokens.radius.full },
                      ]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: statusBadge.color }}>
                        {statusBadge.label}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.progressRow}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={[tokens.typography.caption, { color: tokens.colors.textSecondary, flex: 1 }]}
                  >
                    Paid:{' '}
                    <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                      {formatMinorAmount(paidPrincipalMinor, {
                        currencyCode: loan.currencyCode,
                        showDecimals: false,
                        masked: balancesMasked,
                      })}
                    </Text>{' '}
                    /{' '}
                    {formatMinorAmount(loan.principalMinor, {
                      currencyCode: loan.currencyCode,
                      showDecimals: false,
                      masked: balancesMasked,
                    })}
                  </Text>
                  <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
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
                          loan.status === 'settled'
                            ? tokens.colors.income
                            : isBorrowed
                              ? tokens.colors.warning
                              : tokens.colors.brandPrimary,
                      },
                    ]}
                  />
                </View>

                <View style={styles.loanBottomRow}>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Remaining:{' '}
                    <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                      {formatMinorAmount(loan.outstandingPrincipalMinor, {
                        currencyCode: loan.currencyCode,
                        showDecimals,
                        masked: balancesMasked,
                      })}
                    </Text>
                  </Text>
                  <View style={styles.metaIcons}>
                    {loan.reminderEnabled ? (
                      <Ionicons
                        name="notifications-outline"
                        size={16}
                        color={tokens.colors.brandPrimary}
                      />
                    ) : null}
                    <Ionicons name="chevron-forward" size={16} color={tokens.colors.textMuted} />
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      <LoanFormSheet
        visible={createOpen}
        accounts={accounts}
        primaryCurrency={primaryCurrency}
        onSave={createLoan}
        onClose={() => setCreateOpen(false)}
      />
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  addBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heroHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
  netHeroRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 },
  splitPillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  splitPill: { paddingHorizontal: 12, paddingVertical: 5 },
  nextDuePill: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  segmentedTrack: { minHeight: 52, flexDirection: 'row', padding: 4, borderWidth: 1, gap: 4 },
  segmentedTab: { flex: 1, minHeight: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  statusChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    justifyContent: 'center',
  },
  emptyCard: { alignItems: 'center', gap: 10 },
  emptyIconCircle: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  loanCard: {},
  loanTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  badgeCol: { alignItems: 'flex-end', gap: 4 },
  dirBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  smallStatusBadge: { paddingHorizontal: 8, paddingVertical: 2 },
  progressRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  progressTrack: { height: 8, borderRadius: 9999, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 9999 },
  loanBottomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  metaIcons: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
