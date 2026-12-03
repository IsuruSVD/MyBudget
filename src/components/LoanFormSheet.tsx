import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  computeLoanSchedulePreview,
  getPeriodsPerYear,
  initializeNotificationsHookAsync,
} from '@/services';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type {
  Account,
  Bps,
  CurrencyCode,
  IsoDateString,
  Loan,
  LoanDirection,
  LoanScheduleMethod,
  MinorAmount,
  UUID,
} from '@/types';
import {
  formatMinorAmount,
  parseDecimalInputToMinor,
  sanitizeDecimalInput,
  todayIsoDate,
} from '@/utils';
import { AccountPickerSheet } from './AccountPickerSheet';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton, SecondaryButton } from './Buttons';
import { QuickDatePicker } from './QuickDatePicker';

export interface LoanFormSheetProps {
  visible: boolean;
  accounts: readonly Account[];
  primaryCurrency: CurrencyCode;
  onSave: (input: {
    direction: LoanDirection;
    counterpartyName: string;
    title: string;
    linkedAccountId: UUID | null;
    principalMinor: MinorAmount;
    interestRateBps: Bps;
    currencyCode: CurrencyCode;
    startDate: IsoDateString;
    repaymentFrequency: Loan['repaymentFrequency'];
    totalInstallments: number;
    scheduleMethod: LoanScheduleMethod;
    reminderEnabled: boolean;
    notes: string | null;
    recordDisbursementTransaction: boolean;
  }) => Promise<unknown>;
  onClose: () => void;
}

const FREQUENCIES: ReadonlyArray<{ key: Loan['repaymentFrequency']; label: string }> = [
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'quarterly', label: 'Quarterly' },
  { key: 'yearly', label: 'Yearly' },
  { key: 'lump_sum', label: 'Lump Sum' },
];

const SCHEDULE_METHODS: ReadonlyArray<{ key: LoanScheduleMethod; label: string }> = [
  { key: 'zero_interest', label: 'Zero-Interest (0%)' },
  { key: 'amortized_emi', label: 'Amortized (EMI)' },
  { key: 'flat_interest', label: 'Flat Interest' },
];

function parseRatePercentToBps(raw: string): Bps {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) return 0;
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!m) {
    throw new Error('Enter a valid annual interest percentage (up to 2 decimals, e.g. 12.5).');
  }
  const whole = Number(m[1] ?? '0');
  const frac = (m[2] ?? '').padEnd(2, '0');
  const bps = whole * 100 + Number(frac);
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 100000) {
    throw new Error('Annual interest rate is out of bounds.');
  }
  return bps;
}

export function LoanFormSheet({
  visible,
  accounts,
  primaryCurrency,
  onSave,
  onClose,
}: LoanFormSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [direction, setDirection] = useState<LoanDirection>('borrowed');
  const [title, setTitle] = useState('');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [principalText, setPrincipalText] = useState('');
  const [scheduleMethod, setScheduleMethod] = useState<LoanScheduleMethod>('zero_interest');
  const [rateText, setRateText] = useState('12');
  const [frequency, setFrequency] = useState<Loan['repaymentFrequency']>('monthly');
  const [termCount, setTermCount] = useState(12);
  const [startDate, setStartDate] = useState<IsoDateString>(todayIsoDate());
  const [linkedAccountId, setLinkedAccountId] = useState<UUID | null>(null);
  const [recordDisbursement, setRecordDisbursement] = useState(false);
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderDeniedHint, setReminderDeniedHint] = useState(false);
  const [notes, setNotes] = useState('');
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeCurrencyAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => !a.isArchived && a.deletedAt === null && a.currencyCode === primaryCurrency,
      ),
    [accounts, primaryCurrency],
  );

  const selectedAccount = useMemo(
    () => activeCurrencyAccounts.find((a) => a.id === linkedAccountId) ?? null,
    [activeCurrencyAccounts, linkedAccountId],
  );

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setDirection('borrowed');
      setTitle('');
      setCounterpartyName('');
      setPrincipalText('');
      setScheduleMethod('zero_interest');
      setRateText('12');
      setFrequency('monthly');
      setTermCount(12);
      setStartDate(todayIsoDate());
      setLinkedAccountId(null);
      setRecordDisbursement(false);
      setReminderEnabled(true);
      setReminderDeniedHint(false);
      setNotes('');
      setFormError(null);
      setIsSubmitting(false);
    });
    return () => {
      active = false;
    };
  }, [visible]);

  const effectiveTermCount = frequency === 'lump_sum' ? 1 : termCount;

  const schedulePreview = useMemo(() => {
    try {
      if (!principalText.trim()) return null;
      const principalMinor = parseDecimalInputToMinor(principalText, primaryCurrency);
      if (principalMinor <= 0) return null;
      const rateBps =
        scheduleMethod === 'zero_interest' ? 0 : parseRatePercentToBps(rateText || '0');
      return computeLoanSchedulePreview({
        principalMinor,
        annualInterestRateBps: rateBps,
        termMonths: effectiveTermCount,
        repaymentMethod: scheduleMethod,
        periodsPerYear: getPeriodsPerYear(frequency),
      });
    } catch {
      return null;
    }
  }, [principalText, primaryCurrency, scheduleMethod, rateText, effectiveTermCount, frequency]);

  const handleReminderToggle = async (next: boolean) => {
    setReminderDeniedHint(false);
    setReminderEnabled(next);
    if (next) {
      const status = await initializeNotificationsHookAsync({ promptIfUndetermined: true });
      if (status === 'denied') {
        setReminderDeniedHint(true);
      }
    }
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    setFormError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Enter a loan or debt title.');
      return;
    }
    const trimmedCounterparty = counterpartyName.trim();
    if (!trimmedCounterparty) {
      setFormError(
        direction === 'borrowed'
          ? 'Enter the lender or institution name.'
          : 'Enter the borrower name.',
      );
      return;
    }

    let principalMinor: MinorAmount;
    try {
      principalMinor = parseDecimalInputToMinor(principalText, primaryCurrency);
      if (principalMinor <= 0) {
        setFormError('Principal amount must be greater than zero.');
        return;
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Enter a valid principal amount.');
      return;
    }

    let interestRateBps: Bps = 0;
    if (scheduleMethod !== 'zero_interest') {
      try {
        interestRateBps = parseRatePercentToBps(rateText);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Enter a valid interest rate.');
        return;
      }
    }

    if (recordDisbursement && !linkedAccountId) {
      setFormError('Select a linked account to record the initial disbursement transaction.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSave({
        direction,
        counterpartyName: trimmedCounterparty,
        title: trimmedTitle,
        linkedAccountId,
        principalMinor,
        interestRateBps,
        currencyCode: primaryCurrency,
        startDate,
        repaymentFrequency: frequency,
        totalInstallments: effectiveTermCount,
        scheduleMethod,
        reminderEnabled,
        notes: notes.trim() || null,
        recordDisbursementTransaction: Boolean(linkedAccountId && recordDisbursement),
      });
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save loan.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title="New Loan / Debt"
        onClose={onClose}
        isSubmitting={isSubmitting}
        maxHeight="92%"
        footer={
          <View style={styles.footerRow}>
            <SecondaryButton label="Cancel" onPress={onClose} style={{ flex: 1 }} />
            <PrimaryButton
              label="Save Loan"
              onPress={handleSave}
              loading={isSubmitting}
              style={{ flex: 1.5 }}
            />
          </View>
        }
      >
        <View style={{ gap: tokens.spacing.md }}>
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
            {(
              [
                { key: 'borrowed', label: 'I Borrowed (Debt)' },
                { key: 'lent', label: 'I Lent (Receivable)' },
              ] as const
            ).map((opt) => {
              const active = direction === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setDirection(opt.key)}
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
                    minimumFontScale={0.78}
                    maxFontSizeMultiplier={1.35}
                    style={[
                      tokens.typography.caption,
                      {
                        color: active ? tokens.colors.textPrimary : tokens.colors.textSecondary,
                        fontWeight: active ? '700' : '600',
                        flexShrink: 1,
                        textAlign: 'center',
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {formError ? (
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
                {formError}
              </Text>
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              LOAN TITLE
            </Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              maxLength={60}
              placeholder={direction === 'borrowed' ? 'e.g., Car Lease' : 'e.g., Personal Loan to Nimal'}
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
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

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              {direction === 'borrowed' ? 'LENDER / INSTITUTION' : 'BORROWER NAME'}
            </Text>
            <TextInput
              value={counterpartyName}
              onChangeText={setCounterpartyName}
              maxLength={60}
              placeholder={direction === 'borrowed' ? 'e.g., Sampath Finance' : 'e.g., Nimal Perera'}
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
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

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              PRINCIPAL AMOUNT ({primaryCurrency})
            </Text>
            <View
              style={[
                styles.amountWrap,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textSecondary }]}>
                {primaryCurrency}
              </Text>
              <TextInput
                value={principalText}
                onChangeText={(txt) =>
                  setPrincipalText(sanitizeDecimalInput(txt, primaryCurrency))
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
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              SCHEDULE METHOD
            </Text>
            <View style={styles.chipRow}>
              {SCHEDULE_METHODS.map((m) => {
                const active = scheduleMethod === m.key;
                return (
                  <Pressable
                    key={m.key}
                    onPress={() => setScheduleMethod(m.key)}
                    hitSlop={4}
                    style={[
                      styles.chip,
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
                        { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' },
                      ]}
                    >
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {scheduleMethod !== 'zero_interest' ? (
            <View style={{ gap: tokens.spacing.xs }}>
              <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                ANNUAL INTEREST RATE (%)
              </Text>
              <TextInput
                value={rateText}
                onChangeText={(txt) => setRateText(sanitizeDecimalInput(txt, 'LKR'))}
                keyboardType="decimal-pad"
                placeholder="e.g., 12.5"
                placeholderTextColor={tokens.colors.textMuted}
                style={[
                  styles.input,
                  tokens.typography.monoAmountMd,
                  {
                    backgroundColor: tokens.colors.bgSurfaceMuted,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                    color: tokens.colors.textPrimary,
                  },
                ]}
              />
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              REPAYMENT FREQUENCY
            </Text>
            <View style={styles.chipRow}>
              {FREQUENCIES.map((f) => {
                const active = frequency === f.key;
                return (
                  <Pressable
                    key={f.key}
                    onPress={() => setFrequency(f.key)}
                    hitSlop={4}
                    style={[
                      styles.chip,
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
                        { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' },
                      ]}
                    >
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.termRow}>
            <View style={{ flex: 1 }}>
              <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                INSTALLMENTS
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                {frequency === 'lump_sum'
                  ? 'Single lump-sum maturity'
                  : `${effectiveTermCount} scheduled ${frequency} payments`}
              </Text>
            </View>
            <View style={styles.stepperWrap}>
              <Pressable
                accessibilityLabel="Decrease installments"
                disabled={frequency === 'lump_sum' || termCount <= 1}
                onPress={() => setTermCount((c) => Math.max(1, c - 1))}
                hitSlop={4}
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: tokens.colors.bgSurfaceMuted,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                    opacity: frequency === 'lump_sum' || termCount <= 1 ? 0.4 : 1,
                  },
                ]}
              >
                <Ionicons name="remove" size={18} color={tokens.colors.textPrimary} />
              </Pressable>
              <Text style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary, minWidth: 34, textAlign: 'center' }]}>
                {effectiveTermCount}
              </Text>
              <Pressable
                accessibilityLabel="Increase installments"
                disabled={frequency === 'lump_sum' || termCount >= 600}
                onPress={() => setTermCount((c) => Math.min(600, c + 1))}
                hitSlop={4}
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: tokens.colors.bgSurfaceMuted,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                    opacity: frequency === 'lump_sum' || termCount >= 600 ? 0.4 : 1,
                  },
                ]}
              >
                <Ionicons name="add" size={18} color={tokens.colors.textPrimary} />
              </Pressable>
            </View>
          </View>

          <QuickDatePicker value={startDate} onChange={setStartDate} label="START DATE" />

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              LINKED ACCOUNT (OPTIONAL)
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={() => setAccountPickerOpen(true)}
                style={[
                  styles.pickerBtn,
                  {
                    flex: 1,
                    backgroundColor: tokens.colors.bgSurfaceMuted,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                  },
                ]}
              >
                <Ionicons name="wallet-outline" size={18} color={tokens.colors.brandPrimary} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                    {selectedAccount ? selectedAccount.name : 'No linked account (Track only)'}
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

              {linkedAccountId ? (
                <Pressable
                  accessibilityLabel="Clear linked account"
                  onPress={() => {
                    setLinkedAccountId(null);
                    setRecordDisbursement(false);
                  }}
                  style={[
                    styles.clearBtn,
                    {
                      backgroundColor: tokens.colors.bgSurfaceMuted,
                      borderColor: tokens.colors.borderSubtle,
                      borderRadius: tokens.radius.md,
                    },
                  ]}
                >
                  <Ionicons name="close" size={18} color={tokens.colors.textSecondary} />
                </Pressable>
              ) : null}
            </View>

            {linkedAccountId ? (
              <View style={{ gap: 6, marginTop: 4 }}>
                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                      Record Initial Disbursement in Ledger
                    </Text>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                      {direction === 'borrowed'
                        ? `Adds loan principal to ${selectedAccount?.name}`
                        : `Deducts lent funds from ${selectedAccount?.name}`}
                    </Text>
                  </View>
                  <Switch
                    value={recordDisbursement}
                    onValueChange={setRecordDisbursement}
                    trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimarySoft }}
                    thumbColor={recordDisbursement ? tokens.colors.brandPrimary : tokens.colors.bgSurface}
                  />
                </View>
              </View>
            ) : null}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  Repayment Reminders
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Notify on upcoming installment due dates
                </Text>
              </View>
              <Switch
                value={reminderEnabled}
                onValueChange={handleReminderToggle}
                trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimarySoft }}
                thumbColor={reminderEnabled ? tokens.colors.brandPrimary : tokens.colors.bgSurface}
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
                  Notifications disabled in OS Settings. Tap here to open Settings.
                </Text>
              </Pressable>
            ) : null}
          </View>

          {schedulePreview ? (
            <View
              style={[
                styles.previewBox,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.md,
                },
              ]}
            >
              <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                LIVE SCHEDULE PREVIEW
              </Text>
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                {effectiveTermCount} {frequency === 'lump_sum' ? 'lump-sum' : frequency} installment
                {effectiveTermCount === 1 ? '' : 's'} • Est.{' '}
                {formatMinorAmount(schedulePreview.monthlyEmiMinor, {
                  currencyCode: primaryCurrency,
                })}
                {effectiveTermCount > 1 ? ' / payment' : ''}
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Principal:{' '}
                {formatMinorAmount(schedulePreview.totalPrincipalMinor, {
                  currencyCode: primaryCurrency,
                })}{' '}
                • Total Interest:{' '}
                {formatMinorAmount(schedulePreview.totalInterestMinor, {
                  currencyCode: primaryCurrency,
                })}
              </Text>
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              NOTES (OPTIONAL)
            </Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Contract reference, guarantor notes..."
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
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
        title="Select Linked Account"
        accounts={activeCurrencyAccounts}
        selectedAccountId={linkedAccountId}
        onSelect={(acc) => {
          setLinkedAccountId(acc.id);
          setAccountPickerOpen(false);
        }}
        onClose={() => setAccountPickerOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', gap: 10 },
  segmentedTrack: { minHeight: 52, flexDirection: 'row', padding: 4, borderWidth: 1, gap: 4 },
  segmentedTab: { flex: 1, minHeight: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  input: { minHeight: 48, paddingHorizontal: 14, borderWidth: 1 },
  amountWrap: {
    minHeight: 54,
    paddingHorizontal: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  amountInput: { flex: 1, paddingVertical: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderWidth: 1, justifyContent: 'center' },
  termRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepperWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: { width: 44, height: 44, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pickerBtn: {
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  clearBtn: {
    width: 48,
    minHeight: 54,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  previewBox: { gap: 4 },
});
