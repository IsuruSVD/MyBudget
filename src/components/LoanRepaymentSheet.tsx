import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { Account, IsoDateString, Loan, LoanInstallment, MinorAmount, UUID } from '@/types';
import {
  formatDisplayDate,
  formatMinorAmount,
  minorToEditableString,
  parseDecimalInputToMinor,
  sanitizeDecimalInput,
  todayIsoDate,
} from '@/utils';
import { AccountPickerSheet } from './AccountPickerSheet';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton, SecondaryButton } from './Buttons';
import { QuickDatePicker } from './QuickDatePicker';

export interface LoanRepaymentSheetProps {
  visible: boolean;
  loan: Loan | null;
  installment: LoanInstallment | null;
  accounts: readonly Account[];
  onConfirm: (input: {
    installmentId: UUID;
    accountId: UUID;
    amountMinor: MinorAmount;
    principalPortionMinor?: MinorAmount;
    paymentDate: IsoDateString;
    notes?: string | null;
  }) => Promise<unknown>;
  onClose: () => void;
}

function divRoundHalfUpBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) return 0;
  const absNum = numerator < 0n ? -numerator : numerator;
  const quotient = (absNum * 2n + denominator) / (denominator * 2n);
  return Number(numerator < 0n ? -quotient : quotient);
}

export function LoanRepaymentSheet({
  visible,
  loan,
  installment,
  accounts,
  onConfirm,
  onClose,
}: LoanRepaymentSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState<UUID | null>(null);
  const [paymentDate, setPaymentDate] = useState<IsoDateString>(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const matchingAccounts = useMemo(() => {
    if (!loan) return [];
    return accounts.filter(
      (a) => !a.isArchived && a.deletedAt === null && a.currencyCode === loan.currencyCode,
    );
  }, [accounts, loan]);

  const remainingOnInstallmentMinor = useMemo(() => {
    if (!installment) return 0;
    return Math.max(0, installment.scheduledTotalMinor - installment.paidAmountMinor);
  }, [installment]);

  useEffect(() => {
    if (!visible || !loan || !installment) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const rem = Math.max(0, installment.scheduledTotalMinor - installment.paidAmountMinor);
      setAmountText(minorToEditableString(rem, loan.currencyCode));
      const defaultAcc =
        matchingAccounts.find((a) => a.id === loan.linkedAccountId) ?? matchingAccounts[0] ?? null;
      setAccountId(defaultAcc?.id ?? null);
      setPaymentDate(todayIsoDate());
      setNotes('');
      setSubmitError(null);
      setIsSubmitting(false);
    });
    return () => {
      active = false;
    };
  }, [visible, loan, installment, matchingAccounts]);

  const selectedAccount = useMemo(
    () => matchingAccounts.find((a) => a.id === accountId) ?? null,
    [matchingAccounts, accountId],
  );

  const validationState = useMemo(() => {
    if (!loan || !installment) {
      return {
        parsedAmount: 0,
        principalPortion: 0,
        interestPortion: 0,
        overpaymentError: null as string | null,
        hasParseError: true,
      };
    }
    if (!amountText.trim()) {
      return {
        parsedAmount: 0,
        principalPortion: 0,
        interestPortion: 0,
        overpaymentError: null,
        hasParseError: true,
      };
    }

    let parsedAmount: MinorAmount;
    try {
      parsedAmount = parseDecimalInputToMinor(amountText, loan.currencyCode);
    } catch {
      return {
        parsedAmount: 0,
        principalPortion: 0,
        interestPortion: 0,
        overpaymentError: 'Enter a valid numeric payment amount.',
        hasParseError: true,
      };
    }

    if (parsedAmount <= 0) {
      return {
        parsedAmount,
        principalPortion: 0,
        interestPortion: 0,
        overpaymentError: 'Payment amount must be greater than zero.',
        hasParseError: true,
      };
    }

    if (parsedAmount > remainingOnInstallmentMinor) {
      return {
        parsedAmount,
        principalPortion: 0,
        interestPortion: 0,
        overpaymentError: `Amount exceeds remaining installment balance (${formatMinorAmount(
          remainingOnInstallmentMinor,
          { currencyCode: loan.currencyCode },
        )}).`,
        hasParseError: true,
      };
    }

    let principalPortion: MinorAmount;
    if (
      installment.paidAmountMinor === 0 &&
      parsedAmount === installment.scheduledTotalMinor
    ) {
      principalPortion = installment.scheduledPrincipalMinor;
    } else {
      const prevPrincipal = divRoundHalfUpBigInt(
        BigInt(installment.paidAmountMinor) * BigInt(installment.scheduledPrincipalMinor),
        BigInt(installment.scheduledTotalMinor),
      );
      const nextTotalPaid = installment.paidAmountMinor + parsedAmount;
      const nextPrincipal =
        nextTotalPaid >= installment.scheduledTotalMinor
          ? installment.scheduledPrincipalMinor
          : divRoundHalfUpBigInt(
              BigInt(nextTotalPaid) * BigInt(installment.scheduledPrincipalMinor),
              BigInt(installment.scheduledTotalMinor),
            );
      principalPortion = Math.max(0, nextPrincipal - prevPrincipal);
    }

    if (principalPortion > loan.outstandingPrincipalMinor) {
      return {
        parsedAmount,
        principalPortion,
        interestPortion: Math.max(0, parsedAmount - principalPortion),
        overpaymentError: `Principal portion exceeds outstanding loan principal (${formatMinorAmount(
          loan.outstandingPrincipalMinor,
          { currencyCode: loan.currencyCode },
        )}).`,
        hasParseError: true,
      };
    }

    return {
      parsedAmount,
      principalPortion,
      interestPortion: Math.max(0, parsedAmount - principalPortion),
      overpaymentError: null,
      hasParseError: false,
    };
  }, [loan, installment, amountText, remainingOnInstallmentMinor]);

  if (!loan || !installment) return null;

  const isBorrowed = loan.direction === 'borrowed';
  const showOverdraftWarning =
    isBorrowed &&
    selectedAccount !== null &&
    !validationState.hasParseError &&
    validationState.parsedAmount > selectedAccount.currentBalanceMinor;

  const canConfirm =
    !isSubmitting &&
    !validationState.hasParseError &&
    validationState.overpaymentError === null &&
    selectedAccount !== null;

  const handleConfirm = async () => {
    if (!canConfirm || !accountId) return;
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      await onConfirm({
        installmentId: installment.id,
        accountId,
        amountMinor: validationState.parsedAmount,
        principalPortionMinor: validationState.principalPortion,
        paymentDate,
        notes: notes.trim() || null,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not record installment payment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const today = todayIsoDate();

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title={isBorrowed ? 'Record Repayment' : 'Record Receipt'}
        onClose={onClose}
        isSubmitting={isSubmitting}
        maxHeight="92%"
        footer={
          <View style={styles.footerRow}>
            <SecondaryButton label="Cancel" onPress={onClose} style={{ flex: 1 }} />
            <PrimaryButton
              label={isBorrowed ? 'Confirm Payment' : 'Confirm Receipt'}
              onPress={handleConfirm}
              disabled={!canConfirm}
              loading={isSubmitting}
              style={{ flex: 1.5 }}
            />
          </View>
        }
      >
        <View style={{ gap: tokens.spacing.md }}>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            {loan.title} • Installment #{installment.installmentNumber} • Due{' '}
            {formatDisplayDate(installment.dueDate)}
          </Text>

          {/* Remaining Due Summary */}
          <View
            style={[
              styles.summaryCard,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <View style={styles.summaryRow}>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Scheduled Total
              </Text>
              <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                {formatMinorAmount(installment.scheduledTotalMinor, {
                  currencyCode: loan.currencyCode,
                })}
              </Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Already Paid
              </Text>
              <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.income }]}>
                {formatMinorAmount(installment.paidAmountMinor, {
                  currencyCode: loan.currencyCode,
                })}
              </Text>
            </View>
            <View style={[styles.summaryRow, { marginTop: 2 }]}>
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                Remaining on Installment
              </Text>
              <Text style={[tokens.typography.monoAmountMd, { color: tokens.colors.brandPrimary }]}>
                {formatMinorAmount(remainingOnInstallmentMinor, {
                  currencyCode: loan.currencyCode,
                })}
              </Text>
            </View>
          </View>

          {submitError ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: tokens.colors.expenseBg,
                  borderColor: tokens.colors.expense,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.sm,
                },
              ]}
            >
              <Ionicons name="alert-circle" size={18} color={tokens.colors.expense} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                {submitError}
              </Text>
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              PAYMENT AMOUNT ({loan.currencyCode})
            </Text>
            <View
              style={[
                styles.amountWrap,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: validationState.overpaymentError
                    ? tokens.colors.expense
                    : tokens.colors.borderSubtle,
                  borderWidth: validationState.overpaymentError ? 2 : 1,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textSecondary }]}>
                {loan.currencyCode}
              </Text>
              <TextInput
                value={amountText}
                onChangeText={(txt) =>
                  setAmountText(sanitizeDecimalInput(txt, loan.currencyCode))
                }
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={tokens.colors.textMuted}
                style={[
                  styles.amountInput,
                  tokens.typography.monoAmountLg,
                  { color: tokens.colors.textPrimary },
                ]}
              />
            </View>

            {validationState.overpaymentError ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.expense, fontWeight: '600' }]}>
                {validationState.overpaymentError}
              </Text>
            ) : !validationState.hasParseError ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Split Preview — Principal:{' '}
                {formatMinorAmount(validationState.principalPortion, {
                  currencyCode: loan.currencyCode,
                })}{' '}
                • Interest:{' '}
                {formatMinorAmount(validationState.interestPortion, {
                  currencyCode: loan.currencyCode,
                })}
              </Text>
            ) : null}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              {isBorrowed ? 'PAY FROM ACCOUNT' : 'DEPOSIT TO ACCOUNT'}
            </Text>
            <Pressable
              onPress={() => setAccountPickerOpen(true)}
              style={[
                styles.pickerBtn,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Ionicons name="wallet-outline" size={18} color={tokens.colors.brandPrimary} />
              <View style={{ flex: 1 }}>
                <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  {selectedAccount ? selectedAccount.name : `Select ${loan.currencyCode} account`}
                </Text>
                {selectedAccount ? (
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Balance:{' '}
                    {formatMinorAmount(selectedAccount.currentBalanceMinor, {
                      currencyCode: selectedAccount.currencyCode,
                    })}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-down" size={18} color={tokens.colors.textMuted} />
            </Pressable>

            {showOverdraftWarning && selectedAccount ? (
              <View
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
                <Ionicons name="warning" size={18} color={tokens.colors.warning} />
                <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                  Payment exceeds {selectedAccount.name} balance. Account balance will go negative.
                </Text>
              </View>
            ) : null}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <QuickDatePicker value={paymentDate} onChange={setPaymentDate} label="PAYMENT DATE" />
            {installment.dueDate !== today ? (
              <Pressable
                onPress={() => setPaymentDate(installment.dueDate)}
                hitSlop={4}
                style={[
                  styles.dueChip,
                  {
                    backgroundColor:
                      paymentDate === installment.dueDate
                        ? tokens.colors.brandPrimarySoft
                        : tokens.colors.bgSurfaceMuted,
                    borderColor:
                      paymentDate === installment.dueDate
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
                      color:
                        paymentDate === installment.dueDate
                          ? selectedTextColor
                          : tokens.colors.textSecondary,
                      fontWeight: '600',
                    },
                  ]}
                >
                  Due Date ({installment.dueDate})
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              NOTES (OPTIONAL)
            </Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Receipt number, transfer reference..."
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.noteInput,
                tokens.typography.body,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.md,
                  color: tokens.colors.textPrimary,
                },
              ]}
            />
          </View>
        </View>
      </BottomSheetModal>

      <AccountPickerSheet
        visible={accountPickerOpen}
        title={isBorrowed ? 'Select Source Account' : 'Select Destination Account'}
        accounts={matchingAccounts}
        selectedAccountId={accountId}
        onSelect={(acc) => {
          setAccountId(acc.id);
          setAccountPickerOpen(false);
        }}
        onClose={() => setAccountPickerOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', gap: 10 },
  summaryCard: { gap: 6 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  amountWrap: {
    minHeight: 54,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  amountInput: { flex: 1, paddingVertical: 8 },
  pickerBtn: {
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dueChip: {
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    justifyContent: 'center',
  },
  noteInput: { minHeight: 48, paddingHorizontal: 14, borderWidth: 1 },
});
