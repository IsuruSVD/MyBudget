import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  DestructiveButton,
  LoanRepaymentSheet,
  PrimaryButton,
  ScreenShell,
  SecondaryButton,
} from '@/components';
import { loanRepository } from '@/db';
import { initializeNotificationsHookAsync } from '@/services';
import { useAppStore } from '@/store';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { Bps, Loan, LoanInstallment, LoanInstallmentStatus } from '@/types';
import { formatDisplayDate, formatMinorAmount, subtractMinor } from '@/utils';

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

export default function LoanDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const router = useRouter();

  const loans = useAppStore((s) => s.loans);
  const accounts = useAppStore((s) => s.accounts);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const updateLoan = useAppStore((s) => s.updateLoan);
  const settleLoanEarly = useAppStore((s) => s.settleLoanEarly);
  const softDeleteLoan = useAppStore((s) => s.softDeleteLoan);
  const recordInstallmentPayment = useAppStore((s) => s.recordInstallmentPayment);

  const storeLoan = useMemo(() => loans.find((l) => l.id === id) ?? null, [loans, id]);
  const [fallbackLoan, setFallbackLoan] = useState<Loan | null>(null);
  const [installments, setInstallments] = useState<LoanInstallment[]>([]);
  const [payingInstallment, setPayingInstallment] = useState<LoanInstallment | null>(null);
  const [reminderDeniedHint, setReminderDeniedHint] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const loan = storeLoan ?? fallbackLoan;
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    try {
      const [loadedLoan, list] = await Promise.all([
        loanRepository.getLoanById(id),
        loanRepository.listInstallments(id),
      ]);
      if (loadedLoan) setFallbackLoan(loadedLoan);
      setInstallments(list);
    } catch {
      // Safe fallback; keep UI responsive.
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
  }, [loadDetail, storeLoan?.updatedAt]);

  if (!loan) {
    return (
      <ScreenShell title="Loan Details">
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
          <Ionicons name="card-outline" size={28} color={tokens.colors.textMuted} />
          <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
            Loan record not found
          </Text>
          <PrimaryButton label="Back to Loans" onPress={() => router.back()} style={{ width: '100%' }} />
        </View>
      </ScreenShell>
    );
  }

  const isBorrowed = loan.direction === 'borrowed';
  const linkedAccount = loan.linkedAccountId ? accountMap.get(loan.linkedAccountId) ?? null : null;
  const paidPrincipalMinor = Math.max(
    0,
    subtractMinor(loan.principalMinor, loan.outstandingPrincipalMinor),
  );
  const pct = calcProgressPct(paidPrincipalMinor, loan.principalMinor);

  const handleToggleReminder = async (next: boolean) => {
    setReminderDeniedHint(false);
    if (next) {
      const perm = await initializeNotificationsHookAsync({ promptIfUndetermined: true });
      if (perm === 'denied') {
        setReminderDeniedHint(true);
      }
    }
    await updateLoan(loan.id, { reminderEnabled: next });
  };

  const executeSettleLoan = async () => {
    if (actionBusy || loan.status === 'settled') return;
    setActionBusy(true);
    try {
      await settleLoanEarly(loan.id);
      await loadDetail();
    } finally {
      setActionBusy(false);
    }
  };

  const handleMarkSettled = () => {
    if (actionBusy || loan.status === 'settled') return;
    if (loan.outstandingPrincipalMinor > 0) {
      Alert.alert(
        'Settle Loan Early?',
        'Settling early will waive all remaining unpaid, partial, and overdue installments and set remaining principal to 0 without adding a cash payment transaction or changing account balances.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Settle Early',
            style: 'destructive',
            onPress: () => void executeSettleLoan(),
          },
        ],
      );
      return;
    }
    void executeSettleLoan();
  };

  const handleDeleteLoan = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await softDeleteLoan(loan.id);
      router.back();
    } finally {
      setActionBusy(false);
    }
  };

  const getInstallmentStatusMeta = (status: LoanInstallmentStatus) => {
    switch (status) {
      case 'paid':
        return {
          label: 'Paid',
          icon: 'checkmark-circle' as const,
          bg: tokens.colors.incomeBg,
          color: tokens.colors.income,
        };
      case 'partial':
        return {
          label: 'Partial',
          icon: 'pie-chart-outline' as const,
          bg: tokens.colors.infoBg,
          color: tokens.colors.info,
        };
      case 'overdue':
        return {
          label: 'Overdue',
          icon: 'alert-circle' as const,
          bg: tokens.colors.expenseBg,
          color: tokens.colors.expense,
        };
      case 'waived':
        return {
          label: 'Waived',
          icon: 'remove-circle-outline' as const,
          bg: tokens.colors.bgSurfaceMuted,
          color: tokens.colors.textMuted,
        };
      case 'pending':
      default:
        return {
          label: 'Pending',
          icon: 'time-outline' as const,
          bg: tokens.colors.bgSurfaceMuted,
          color: tokens.colors.textSecondary,
        };
    }
  };

  return (
    <ScreenShell title={loan.title} subtitle={`${loan.counterpartyName} • Installment Schedule`}>
      {/* Summary Card */}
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
        <View style={styles.headerBadgeRow}>
          <View
            style={[
              styles.dirBadge,
              {
                backgroundColor: isBorrowed ? tokens.colors.warningBg : tokens.colors.infoBg,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Ionicons
              name={isBorrowed ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
              size={14}
              color={isBorrowed ? tokens.colors.warning : tokens.colors.info}
            />
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: isBorrowed ? tokens.colors.warning : tokens.colors.info,
              }}
            >
              {isBorrowed ? 'Borrowed' : 'Lent'}
            </Text>
          </View>

          <View
            style={[
              styles.metaChip,
              {
                backgroundColor:
                  loan.status === 'settled'
                    ? tokens.colors.incomeBg
                    : loan.status === 'defaulted' || loan.status === 'written_off'
                      ? tokens.colors.expenseBg
                      : tokens.colors.brandPrimarySoft,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                textTransform: 'capitalize',
                color:
                  loan.status === 'settled'
                    ? tokens.colors.income
                    : loan.status === 'defaulted' || loan.status === 'written_off'
                      ? tokens.colors.expense
                      : selectedTextColor,
              }}
            >
              {loan.status.replace('_', ' ')}
            </Text>
          </View>

          <View
            style={[
              styles.metaChip,
              { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.full },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, fontWeight: '600' }]}>
              {loan.interestRateBps === 0
                ? 'Zero-Interest (0%)'
                : `Interest-Bearing (${formatBpsPercent(loan.interestRateBps)})`}
            </Text>
          </View>
        </View>

        {linkedAccount ? (
          <View style={styles.linkedRow}>
            <Ionicons name="business-outline" size={15} color={tokens.colors.textSecondary} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Linked Account: {linkedAccount.name}
            </Text>
          </View>
        ) : null}

        <View style={styles.principalPair}>
          <View style={{ flex: 1 }}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Paid Principal
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[tokens.typography.monoAmountMd, { color: tokens.colors.income }]}
            >
              {formatMinorAmount(paidPrincipalMinor, {
                currencyCode: loan.currencyCode,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>

          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Remaining Principal
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary }]}
            >
              {formatMinorAmount(loan.outstandingPrincipalMinor, {
                currencyCode: loan.currencyCode,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>
        </View>

        <View style={{ gap: 4 }}>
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
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            {balancesMasked ? '••%' : `${pct}%`} repaid of{' '}
            {formatMinorAmount(loan.principalMinor, {
              currencyCode: loan.currencyCode,
              showDecimals,
              masked: balancesMasked,
            })}
          </Text>
        </View>

        {/* Reminder Toggle */}
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Installment Due Reminders
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Scheduled on Loan Repayment channel
            </Text>
          </View>
          <Switch
            value={loan.reminderEnabled}
            onValueChange={handleToggleReminder}
            trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimarySoft }}
            thumbColor={loan.reminderEnabled ? tokens.colors.brandPrimary : tokens.colors.bgSurface}
          />
        </View>

        {reminderDeniedHint ? (
          <Pressable
            onPress={() => void Linking.openSettings()}
            hitSlop={4}
            style={[
              styles.banner,
              {
                backgroundColor: tokens.colors.warningBg,
                borderColor: tokens.colors.warning,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.sm,
              },
            ]}
          >
            <Ionicons name="notifications-off-outline" size={18} color={tokens.colors.warning} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
              Notification permissions are off in OS Settings. Tap to enable reminders.
            </Text>
          </Pressable>
        ) : null}

        {loan.notes ? (
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            Notes: {loan.notes}
          </Text>
        ) : null}

        {/* Settle / Soft-Delete Controls */}
        {confirmDelete ? (
          <View
            style={[
              styles.confirmBox,
              {
                backgroundColor: tokens.colors.expenseBg,
                borderColor: tokens.colors.expense,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary }]}>
              Archive this loan and cancel pending reminders? Previously recorded payment transactions stay in your ledger.
            </Text>
            <View style={styles.actionBtnRow}>
              <SecondaryButton
                label="Cancel"
                onPress={() => setConfirmDelete(false)}
                style={{ flex: 1 }}
              />
              <DestructiveButton
                label="Delete Loan"
                onPress={handleDeleteLoan}
                loading={actionBusy}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        ) : (
          <View style={styles.actionBtnRow}>
            {loan.status === 'active' ? (
              <SecondaryButton
                label="Mark Settled"
                onPress={handleMarkSettled}
                disabled={actionBusy}
                style={{ flex: 1 }}
              />
            ) : null}
            <DestructiveButton
              label="Delete Loan"
              onPress={() => setConfirmDelete(true)}
              style={{ flex: 1 }}
            />
          </View>
        )}
      </View>

      {/* Numbered Installment Schedule */}
      <View style={{ gap: tokens.spacing.sm }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          INSTALLMENT SCHEDULE ({installments.length})
        </Text>

        {installments.map((inst) => {
          const meta = getInstallmentStatusMeta(inst.status);
          const remaining = Math.max(0, inst.scheduledTotalMinor - inst.paidAmountMinor);
          const canPay =
            loan.status === 'active' &&
            (inst.status === 'pending' || inst.status === 'partial' || inst.status === 'overdue');

          return (
            <View
              key={inst.id}
              style={[
                tokens.elevation.sm,
                styles.instCard,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderColor:
                    inst.status === 'overdue' ? tokens.colors.expense : tokens.colors.borderSubtle,
                  borderWidth: inst.status === 'overdue' ? 1.5 : 1,
                  borderRadius: tokens.radius.lg,
                  padding: tokens.spacing.md,
                },
              ]}
            >
              <View style={styles.instMainRow}>
                <View style={styles.instLeft}>
                  <View
                    style={[
                      styles.numCircle,
                      { backgroundColor: tokens.colors.bgSurfaceMuted },
                    ]}
                  >
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '700' }]}>
                      #{inst.installmentNumber}
                    </Text>
                  </View>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    {inst.dueDate}
                  </Text>
                </View>

                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary }]}>
                    {formatMinorAmount(inst.scheduledTotalMinor, {
                      currencyCode: loan.currencyCode,
                      showDecimals,
                      masked: balancesMasked,
                    })}
                  </Text>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Principal:{' '}
                    {formatMinorAmount(inst.scheduledPrincipalMinor, {
                      currencyCode: loan.currencyCode,
                      showDecimals: false,
                      masked: balancesMasked,
                    })}{' '}
                    • Interest:{' '}
                    {formatMinorAmount(inst.scheduledInterestMinor, {
                      currencyCode: loan.currencyCode,
                      showDecimals: false,
                      masked: balancesMasked,
                    })}
                  </Text>
                  {inst.status === 'partial' ? (
                    <Text style={[tokens.typography.caption, { color: tokens.colors.info, fontWeight: '600' }]}>
                      Paid:{' '}
                      {formatMinorAmount(inst.paidAmountMinor, {
                        currencyCode: loan.currencyCode,
                        showDecimals: false,
                        masked: balancesMasked,
                      })}{' '}
                      • Left:{' '}
                      {formatMinorAmount(remaining, {
                        currencyCode: loan.currencyCode,
                        showDecimals: false,
                        masked: balancesMasked,
                      })}
                    </Text>
                  ) : null}
                </View>

                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: meta.bg, borderRadius: tokens.radius.full },
                  ]}
                >
                  <Ionicons name={meta.icon} size={13} color={meta.color} />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: meta.color }}>
                    {meta.label}
                  </Text>
                </View>
              </View>

              {canPay ? (
                <Pressable
                  onPress={() => setPayingInstallment(inst)}
                  hitSlop={4}
                  style={[
                    styles.instActionBtn,
                    {
                      backgroundColor:
                        inst.status === 'overdue'
                          ? tokens.colors.expenseBg
                          : tokens.colors.brandPrimarySoft,
                      borderRadius: tokens.radius.md,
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
                        fontSize: 13,
                        flexShrink: 1,
                        textAlign: 'center',
                        color:
                          inst.status === 'overdue' ? tokens.colors.expense : selectedTextColor,
                      },
                    ]}
                  >
                    {inst.status === 'overdue'
                      ? 'Pay Now'
                      : inst.status === 'partial'
                        ? 'Pay Remaining'
                        : isBorrowed
                          ? 'Record Payment'
                          : 'Record Receipt'}
                  </Text>
                </Pressable>
              ) : inst.status === 'paid' && inst.linkedTransactionId ? (
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/transaction/[id]',
                      params: { id: inst.linkedTransactionId! },
                    })
                  }
                  hitSlop={4}
                  style={[
                    styles.instActionBtn,
                    {
                      backgroundColor: tokens.colors.incomeBg,
                      borderRadius: tokens.radius.md,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    maxFontSizeMultiplier={1.35}
                    style={[
                      tokens.typography.caption,
                      {
                        color: tokens.colors.income,
                        fontWeight: '700',
                        flexShrink: 1,
                        textAlign: 'center',
                      },
                    ]}
                  >
                    View Tx →
                  </Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>

      <LoanRepaymentSheet
        visible={payingInstallment !== null}
        loan={loan}
        installment={payingInstallment}
        accounts={accounts}
        onConfirm={async (input) => {
          const result = await recordInstallmentPayment(input);
          await loadDetail();
          return result;
        }}
        onClose={() => setPayingInstallment(null)}
      />
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  emptyCard: { alignItems: 'center', gap: 12 },
  headerBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  dirBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  metaChip: { paddingHorizontal: 10, paddingVertical: 4 },
  linkedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  principalPair: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  progressTrack: { height: 8, borderRadius: 9999, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 9999 },
  switchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  confirmBox: { borderWidth: 1, gap: 10 },
  actionBtnRow: { flexDirection: 'row', gap: 10 },
  instCard: { minHeight: 68, gap: 10 },
  instMainRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  instLeft: { alignItems: 'center', gap: 4, width: 72 },
  numCircle: {
    width: 36,
    height: 36,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  instActionBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
