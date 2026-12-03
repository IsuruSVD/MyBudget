import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { UpcomingRecurringItem } from '@/db';
import { getSelectedChipTextColor, useTheme, type ThemeTokens } from '@/theme';
import type { Account, IsoDateString, RecurringOccurrence, UUID } from '@/types';
import {
  addDaysToIsoDate,
  daysFromCivil,
  formatDisplayDate,
  formatMinorAmount,
  isValidCivilIsoDate,
  minorToEditableString,
  parseCivilDate,
  parseDecimalInputToMinor,
  sanitizeDecimalInput,
  todayIsoDate,
} from '@/utils';
import { ACCOUNT_TYPE_META } from './accountMeta';
import { AccountPickerSheet } from './AccountPickerSheet';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton, SecondaryButton } from './Buttons';
import { QuickDatePicker } from './QuickDatePicker';

export interface OccurrenceBadgeStyle {
  label: string;
  bgColor: string;
  textColor: string;
  borderColor: string;
}

export function getOccurrenceBadgeStyle(
  occurrence: RecurringOccurrence,
  today: IsoDateString,
  tokens: ThemeTokens,
): OccurrenceBadgeStyle {
  const due = occurrence.effectiveDueDate;
  if (due < today) {
    const dueParts = parseCivilDate(due);
    const todayParts = parseCivilDate(today);
    const diffDays = Math.max(
      1,
      daysFromCivil(todayParts.year, todayParts.month, todayParts.day) -
        daysFromCivil(dueParts.year, dueParts.month, dueParts.day),
    );
    return {
      label: `Overdue • ${diffDays}d`,
      bgColor: tokens.colors.expenseBg,
      textColor: tokens.colors.expense,
      borderColor: tokens.colors.expense,
    };
  }
  if (due === today) {
    return {
      label: 'Due Today',
      bgColor: tokens.colors.warningBg,
      textColor: tokens.colors.warning,
      borderColor: tokens.colors.warning,
    };
  }
  if (occurrence.status === 'snoozed') {
    return {
      label: `Snoozed • ${formatDisplayDate(due)}`,
      bgColor: tokens.colors.infoBg,
      textColor: tokens.colors.info,
      borderColor: tokens.colors.info,
    };
  }
  return {
    label: 'Scheduled',
    bgColor: tokens.colors.bgSurfaceMuted,
    textColor: tokens.colors.textSecondary,
    borderColor: tokens.colors.borderStrong,
  };
}

export interface MarkPaidSheetProps {
  visible: boolean;
  item: UpcomingRecurringItem | null;
  accounts: readonly Account[];
  onConfirm: (input: {
    occurrenceId: UUID;
    paidAmountMinor: number;
    paidDate: IsoDateString;
    accountId: UUID;
    notes: string | null;
  }) => Promise<unknown>;
  onClose: () => void;
}

export function MarkPaidSheet({
  visible,
  item,
  accounts,
  onConfirm,
  onClose,
}: MarkPaidSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState<UUID | null>(null);
  const [paidDate, setPaidDate] = useState<IsoDateString>(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.deletedAt === null),
    [accounts],
  );

  useEffect(() => {
    if (!visible || !item) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setAmountText(
        minorToEditableString(
          item.occurrence.expectedAmountMinor,
          item.occurrence.currencyCode,
        ),
      );
      setAccountId(item.accountId);
      setPaidDate(todayIsoDate());
      setNotes('');
      setError(null);
    });
    return () => {
      active = false;
    };
  }, [visible, item]);

  const selectedAccount = useMemo(
    () => activeAccounts.find((a) => a.id === accountId) ?? null,
    [activeAccounts, accountId],
  );

  if (!item) return null;

  const currency = item.occurrence.currencyCode;
  const parsedAmount = (() => {
    try {
      return amountText.trim() ? parseDecimalInputToMinor(amountText, currency) : 0;
    } catch {
      return 0;
    }
  })();

  const isOverdraft =
    item.type === 'expense' &&
    selectedAccount !== null &&
    parsedAmount > 0 &&
    parsedAmount > selectedAccount.currentBalanceMinor;

  const handleConfirm = async () => {
    let validMinor = 0;
    try {
      validMinor = parseDecimalInputToMinor(amountText, currency);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Enter a valid ${currency} amount.`);
      return;
    }
    if (validMinor <= 0) {
      setError(`Amount must be greater than ${currency} 0.00.`);
      return;
    }
    if (!selectedAccount) {
      setError('Select an account to post this transaction.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await onConfirm({
        occurrenceId: item.occurrence.id,
        paidAmountMinor: validMinor,
        paidDate,
        accountId: selectedAccount.id,
        notes: notes.trim() || null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm payment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title={item.type === 'income' ? 'Confirm Income Receipt' : 'Confirm Payment'}
        onClose={onClose}
        isSubmitting={isSubmitting}
        footer={
          <View style={styles.footerRow}>
            <SecondaryButton
              label="Cancel"
              disabled={isSubmitting}
              onPress={onClose}
              style={{ flex: 1 }}
            />
            <PrimaryButton
              label="Confirm & Record"
              loading={isSubmitting}
              onPress={handleConfirm}
              style={{ flex: 1.4 }}
            />
          </View>
        }
      >
        <View style={{ gap: tokens.spacing.md }}>
          <View
            style={[
              styles.summaryPill,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              {item.ruleTitle}
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Scheduled for {formatDisplayDate(item.occurrence.scheduledDate)} ({item.occurrence.scheduledDate})
            </Text>
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Actual Amount ({currency}) *
            </Text>
            <View
              style={[
                styles.amountBox,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: error ? tokens.colors.expense : tokens.colors.borderSubtle,
                  borderWidth: error ? 2 : 1,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Text style={[tokens.typography.heading3, { color: tokens.colors.textSecondary }]}>
                {currency}
              </Text>
              <TextInput
                value={amountText}
                onChangeText={(text) => {
                  setAmountText(sanitizeDecimalInput(text, currency));
                  if (error) setError(null);
                }}
                keyboardType="decimal-pad"
                style={[styles.amountInput, tokens.typography.monoAmountLg, { color: tokens.colors.textPrimary }]}
              />
            </View>
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Account
            </Text>
            <Pressable
              onPress={() => setAccountSheetOpen(true)}
              style={[
                styles.pickerBtn,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Ionicons
                name={
                  selectedAccount
                    ? ACCOUNT_TYPE_META[selectedAccount.accountType].icon
                    : 'wallet-outline'
                }
                size={18}
                color={selectedTextColor}
              />
              <View style={{ flex: 1 }}>
                <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  {selectedAccount?.name ?? 'Select account'}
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
          </View>

          {isOverdraft && selectedAccount ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: tokens.colors.warningBg,
                  borderColor: tokens.colors.warning,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.md,
                },
              ]}
            >
              <Ionicons name="warning" size={18} color={tokens.colors.warning} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                Amount exceeds {selectedAccount.name} balance. Account balance will go negative.
              </Text>
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.xs }}>
            <QuickDatePicker value={paidDate} onChange={setPaidDate} label="PAYMENT DATE" />
            {item.occurrence.scheduledDate !== todayIsoDate() ? (
              <Pressable
                onPress={() => setPaidDate(item.occurrence.scheduledDate)}
                hitSlop={4}
                style={[
                  styles.dueDateChip,
                  {
                    backgroundColor:
                      paidDate === item.occurrence.scheduledDate
                        ? tokens.colors.brandPrimarySoft
                        : tokens.colors.bgSurfaceMuted,
                    borderColor:
                      paidDate === item.occurrence.scheduledDate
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
                        paidDate === item.occurrence.scheduledDate
                          ? selectedTextColor
                          : tokens.colors.textSecondary,
                      fontWeight: '600',
                    },
                  ]}
                >
                  Use Scheduled Date ({item.occurrence.scheduledDate})
                </Text>
              </Pressable>
            ) : null}
          </View>

          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Optional payment note..."
            placeholderTextColor={tokens.colors.textMuted}
            style={[
              styles.noteInput,
              tokens.typography.body,
              {
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.sm,
              },
            ]}
          />

          <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
            Creates 1 completed transaction and marks this occurrence Paid.
          </Text>

          {error ? (
            <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
              {error}
            </Text>
          ) : null}
        </View>
      </BottomSheetModal>

      <AccountPickerSheet
        visible={accountSheetOpen}
        title="Select Account"
        accounts={activeAccounts}
        selectedAccountId={accountId}
        onSelect={(acc) => setAccountId(acc.id)}
        onClose={() => setAccountSheetOpen(false)}
      />
    </>
  );
}

export interface SkipConfirmationSheetProps {
  visible: boolean;
  item: UpcomingRecurringItem | null;
  onConfirm: (occurrenceId: UUID) => Promise<unknown>;
  onClose: () => void;
}

export function SkipConfirmationSheet({
  visible,
  item,
  onConfirm,
  onClose,
}: SkipConfirmationSheetProps) {
  const { tokens } = useTheme();
  const [isBusy, setIsBusy] = useState(false);

  if (!item) return null;

  const handleConfirm = async () => {
    setIsBusy(true);
    try {
      await onConfirm(item.occurrence.id);
      onClose();
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <BottomSheetModal
      visible={visible}
      title={`Skip ${item.ruleTitle}?`}
      onClose={onClose}
      isSubmitting={isBusy}
      maxHeight="52%"
      scrollable={false}
      footer={
        <View style={styles.footerRow}>
          <SecondaryButton label="Cancel" disabled={isBusy} onPress={onClose} style={{ flex: 1 }} />
          <PrimaryButton label="Skip Occurrence" loading={isBusy} onPress={handleConfirm} style={{ flex: 1.3 }} />
        </View>
      }
    >
      <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
        Marks the {formatDisplayDate(item.occurrence.effectiveDueDate)} occurrence as Skipped. No transaction will be recorded, and your next due date will advance normally.
      </Text>
    </BottomSheetModal>
  );
}

export interface SnoozeSheetProps {
  visible: boolean;
  item: UpcomingRecurringItem | null;
  onConfirm: (occurrenceId: UUID, snoozeUntilDate: IsoDateString) => Promise<unknown>;
  onClose: () => void;
}

export function SnoozeSheet({ visible, item, onConfirm, onClose }: SnoozeSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const today = todayIsoDate();
  const [selectedMode, setSelectedMode] = useState<'1d' | '3d' | '7d' | 'custom'>('3d');
  const [customDate, setCustomDate] = useState(addDaysToIsoDate(today, 3));
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!visible || !item) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const base = item.occurrence.effectiveDueDate >= today ? item.occurrence.effectiveDueDate : today;
      setSelectedMode('3d');
      setCustomDate(addDaysToIsoDate(base, 3));
      setError(null);
    });
    return () => {
      active = false;
    };
  }, [visible, item, today]);

  if (!item) return null;

  const baseDate = item.occurrence.effectiveDueDate >= today ? item.occurrence.effectiveDueDate : today;
  const targetDate =
    selectedMode === '1d'
      ? addDaysToIsoDate(baseDate, 1)
      : selectedMode === '3d'
        ? addDaysToIsoDate(baseDate, 3)
        : selectedMode === '7d'
          ? addDaysToIsoDate(baseDate, 7)
          : customDate.trim();

  const handleConfirm = async () => {
    if (!isValidCivilIsoDate(targetDate) || targetDate < today) {
      setError(`Snooze date must be a valid YYYY-MM-DD date on or after ${today}.`);
      return;
    }
    setIsBusy(true);
    setError(null);
    try {
      await onConfirm(item.occurrence.id, targetDate);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to snooze occurrence.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="Snooze Reminder & Due Date"
      onClose={onClose}
      isSubmitting={isBusy}
      maxHeight="72%"
      footer={
        <View style={styles.footerRow}>
          <SecondaryButton label="Cancel" disabled={isBusy} onPress={onClose} style={{ flex: 1 }} />
          <PrimaryButton label="Confirm Snooze" loading={isBusy} onPress={handleConfirm} style={{ flex: 1.4 }} />
        </View>
      }
    >
      <View style={{ gap: tokens.spacing.md }}>
        <View style={styles.snoozeGrid}>
          {(
            [
              { key: '1d', label: '+1 Day' },
              { key: '3d', label: '+3 Days' },
              { key: '7d', label: '+1 Week' },
              { key: 'custom', label: 'Custom Date...' },
            ] as const
          ).map((opt) => {
            const active = selectedMode === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => {
                  setSelectedMode(opt.key);
                  setError(null);
                }}
                style={[
                  styles.snoozeCell,
                  {
                    backgroundColor: active
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurfaceMuted,
                    borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                    borderWidth: active ? 2 : 1,
                    borderRadius: tokens.radius.md,
                  },
                ]}
              >
                <Text
                  style={[
                    tokens.typography.buttonLabel,
                    { color: active ? selectedTextColor : tokens.colors.textPrimary, fontSize: 14 },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {selectedMode === 'custom' ? (
          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Snooze Until (YYYY-MM-DD)
            </Text>
            <TextInput
              value={customDate}
              onChangeText={(t) => {
                setCustomDate(t);
                if (error) setError(null);
              }}
              placeholder="2026-12-10"
              placeholderTextColor={tokens.colors.textMuted}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              style={[
                styles.noteInput,
                tokens.typography.monoAmountMd,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: error ? tokens.colors.expense : tokens.colors.borderSubtle,
                  borderWidth: error ? 2 : 1,
                  borderRadius: tokens.radius.sm,
                },
              ]}
            />
          </View>
        ) : null}

        <View
          style={[
            styles.banner,
            {
              backgroundColor: tokens.colors.infoBg,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.md,
            },
          ]}
        >
          <Ionicons name="time-outline" size={18} color={tokens.colors.info} />
          <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
            New due & reminder date: {isValidCivilIsoDate(targetDate) ? `${formatDisplayDate(targetDate)} (${targetDate})` : 'Invalid date'}
          </Text>
        </View>

        {error ? (
          <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', gap: 12 },
  summaryPill: { gap: 2 },
  amountBox: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10,
  },
  amountInput: { flex: 1, paddingVertical: 10 },
  pickerBtn: {
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  dueDateChip: {
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    justifyContent: 'center',
  },
  noteInput: { minHeight: 48, paddingHorizontal: 14, borderWidth: 1 },
  snoozeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  snoozeCell: { width: '48%', minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});