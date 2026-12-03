import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { Account, IsoDateString, MinorAmount, SavingsGoal, UUID } from '@/types';
import { formatMinorAmount, parseDecimalInputToMinor, todayIsoDate } from '@/utils';
import { AccountPickerSheet } from './AccountPickerSheet';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton, SecondaryButton } from './Buttons';
import { QuickDatePicker } from './QuickDatePicker';

export interface GoalContributionSheetProps {
  visible: boolean;
  goal: SavingsGoal | null;
  accounts: readonly Account[];
  onConfirm: (input: {
    savingsGoalId: UUID;
    contributionType: 'deposit' | 'withdrawal';
    amountMinor: MinorAmount;
    contributionDate: IsoDateString;
    sourceAccountId?: UUID | null;
    destinationAccountId?: UUID | null;
    transferFundsBetweenAccounts?: boolean;
    notes?: string | null;
  }) => Promise<unknown>;
  onClose: () => void;
}

export function GoalContributionSheet({
  visible,
  goal,
  accounts,
  onConfirm,
  onClose,
}: GoalContributionSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [contributionType, setContributionType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [amountText, setAmountText] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState<UUID | null>(null);
  const [transferFunds, setTransferFunds] = useState(false);
  const [contributionDate, setContributionDate] = useState<IsoDateString>(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const matchingAccounts = useMemo(() => {
    if (!goal) return [];
    return accounts.filter(
      (a) => !a.isArchived && a.deletedAt === null && a.currencyCode === goal.currencyCode,
    );
  }, [accounts, goal]);

  const linkedAccount = useMemo(
    () => matchingAccounts.find((a) => a.id === goal?.linkedAccountId) ?? null,
    [matchingAccounts, goal],
  );

  const otherAccounts = useMemo(
    () => matchingAccounts.filter((a) => a.id !== goal?.linkedAccountId),
    [matchingAccounts, goal],
  );

  const canTransferBetweenAccounts = linkedAccount !== null && otherAccounts.length > 0;

  useEffect(() => {
    if (!visible || !goal) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setContributionType('deposit');
      setAmountText('');
      setContributionDate(todayIsoDate());
      setNotes('');
      setErrorText(null);
      setIsSubmitting(false);

      const firstOther = otherAccounts[0];
      if (linkedAccount && firstOther) {
        setSelectedAccountId(firstOther.id);
        setTransferFunds(true);
      } else {
        setSelectedAccountId(matchingAccounts[0]?.id ?? null);
        setTransferFunds(false);
      }
    });
    return () => {
      active = false;
    };
  }, [visible, goal, linkedAccount, otherAccounts, matchingAccounts]);

  const selectedCounterpartyAccount = useMemo(
    () => matchingAccounts.find((a) => a.id === selectedAccountId) ?? null,
    [matchingAccounts, selectedAccountId],
  );

  const showTransferToggle =
    canTransferBetweenAccounts &&
    selectedAccountId !== null &&
    goal?.linkedAccountId !== null &&
    selectedAccountId !== goal?.linkedAccountId;

  const liveAmountCheck = useMemo(() => {
    if (!goal || !amountText.trim()) return { amountMinor: null as number | null, withdrawalTooHigh: false };
    try {
      const parsed = parseDecimalInputToMinor(amountText, goal.currencyCode);
      return {
        amountMinor: parsed,
        withdrawalTooHigh: contributionType === 'withdrawal' && parsed > goal.currentSavedMinor,
      };
    } catch {
      return { amountMinor: null, withdrawalTooHigh: false };
    }
  }, [goal, amountText, contributionType]);

  if (!goal) return null;

  const handleSave = async () => {
    if (isSubmitting) return;
    setErrorText(null);

    let amountMinor: MinorAmount;
    try {
      amountMinor = parseDecimalInputToMinor(amountText, goal.currencyCode);
      if (amountMinor <= 0) {
        setErrorText('Enter a positive amount greater than zero.');
        return;
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Invalid amount.');
      return;
    }

    if (contributionType === 'withdrawal' && amountMinor > goal.currentSavedMinor) {
      setErrorText(
        `Cannot withdraw more than currently saved (${formatMinorAmount(goal.currentSavedMinor, {
          currencyCode: goal.currencyCode,
        })}).`,
      );
      return;
    }

    const willTransfer = Boolean(showTransferToggle && transferFunds);
    if (willTransfer && (!selectedAccountId || !goal.linkedAccountId)) {
      setErrorText('Select a counterparty account to complete the internal transfer.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onConfirm({
        savingsGoalId: goal.id,
        contributionType,
        amountMinor,
        contributionDate,
        sourceAccountId:
          contributionType === 'deposit'
            ? selectedAccountId
            : goal.linkedAccountId ?? selectedAccountId,
        destinationAccountId:
          contributionType === 'deposit'
            ? goal.linkedAccountId ?? selectedAccountId
            : selectedAccountId,
        transferFundsBetweenAccounts: willTransfer,
        notes: notes.trim() || null,
      });
      onClose();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Could not record contribution.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inlineWarning = liveAmountCheck.withdrawalTooHigh
    ? `Cannot withdraw more than currently saved (${formatMinorAmount(goal.currentSavedMinor, {
        currencyCode: goal.currencyCode,
      })}).`
    : errorText;

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title={`Update: ${goal.name}`}
        onClose={onClose}
        isSubmitting={isSubmitting}
        maxHeight="90%"
        footer={
          <View style={styles.footerRow}>
            <SecondaryButton label="Cancel" onPress={onClose} style={{ flex: 1 }} />
            <PrimaryButton
              label={contributionType === 'deposit' ? 'Save Deposit' : 'Save Withdrawal'}
              onPress={handleSave}
              loading={isSubmitting}
              style={{ flex: 1.5 }}
            />
          </View>
        }
      >
        <View style={{ gap: tokens.spacing.md }}>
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
                { key: 'deposit', label: 'Deposit (+)' },
                { key: 'withdrawal', label: 'Withdrawal (−)' },
              ] as const
            ).map((opt) => {
              const active = contributionType === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setContributionType(opt.key);
                    setErrorText(null);
                  }}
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
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View
            style={[
              styles.savedSummary,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.sm,
              },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Current Saved
            </Text>
            <Text style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary }]}>
              {formatMinorAmount(goal.currentSavedMinor, { currencyCode: goal.currencyCode })} /{' '}
              {formatMinorAmount(goal.targetAmountMinor, { currencyCode: goal.currencyCode })}
            </Text>
          </View>

          {inlineWarning ? (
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
                {inlineWarning}
              </Text>
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              AMOUNT ({goal.currencyCode})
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
                {goal.currencyCode}
              </Text>
              <TextInput
                value={amountText}
                onChangeText={setAmountText}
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
              {contributionType === 'deposit' ? 'SOURCE ACCOUNT' : 'DESTINATION ACCOUNT'}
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
                  {selectedCounterpartyAccount?.name ?? 'Select account (optional)'}
                </Text>
                {selectedCounterpartyAccount ? (
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Balance:{' '}
                    {formatMinorAmount(selectedCounterpartyAccount.currentBalanceMinor, {
                      currencyCode: selectedCounterpartyAccount.currencyCode,
                    })}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-down" size={18} color={tokens.colors.textMuted} />
            </Pressable>
          </View>

          {showTransferToggle ? (
            <View style={{ gap: tokens.spacing.xs }}>
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                    Also move funds between accounts (Internal Transfer)
                  </Text>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    {contributionType === 'deposit'
                      ? `${selectedCounterpartyAccount?.name} -> ${linkedAccount?.name}`
                      : `${linkedAccount?.name} -> ${selectedCounterpartyAccount?.name}`}
                  </Text>
                </View>
                <Switch
                  value={transferFunds}
                  onValueChange={setTransferFunds}
                  trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimarySoft }}
                  thumbColor={transferFunds ? tokens.colors.brandPrimary : tokens.colors.bgSurface}
                />
              </View>

              <View
                style={[
                  styles.banner,
                  {
                    backgroundColor: transferFunds
                      ? tokens.colors.infoBg
                      : tokens.colors.bgSurfaceMuted,
                    borderColor: transferFunds
                      ? tokens.colors.info
                      : tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                    padding: tokens.spacing.sm,
                  },
                ]}
              >
                <Ionicons
                  name="swap-horizontal-outline"
                  size={18}
                  color={transferFunds ? tokens.colors.info : selectedTextColor}
                />
                <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                  {transferFunds
                    ? 'Creates an internal transfer between accounts. Updates your goal progress WITHOUT counting as Income or Expense.'
                    : 'Tracks progress toward this goal without altering account balances or Income/Expense totals.'}
                </Text>
              </View>
            </View>
          ) : (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.sm,
                },
              ]}
            >
              <Ionicons name="information-circle-outline" size={18} color={tokens.colors.textSecondary} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, flex: 1 }]}>
                Tracks progress toward this goal without altering account balances or Income/Expense totals.
              </Text>
            </View>
          )}

          <QuickDatePicker value={contributionDate} onChange={setContributionDate} label="DATE" />

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              NOTES (OPTIONAL)
            </Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Bonus transfer, monthly savings..."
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
        title={
          contributionType === 'deposit'
            ? 'Select Source Account'
            : 'Select Destination Account'
        }
        accounts={matchingAccounts}
        selectedAccountId={selectedAccountId}
        disabledAccountId={goal.linkedAccountId}
        disabledHint="Linked Goal Account"
        onSelect={(acc) => {
          setSelectedAccountId(acc.id);
          setAccountPickerOpen(false);
        }}
        onClose={() => setAccountPickerOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', gap: 10 },
  segmentedTrack: { minHeight: 48, flexDirection: 'row', padding: 4, borderWidth: 1, gap: 4 },
  segmentedTab: { flex: 1, minHeight: 40, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  savedSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  amountWrap: {
    minHeight: 54,
    paddingHorizontal: 14,
    borderWidth: 1,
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
  switchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  noteInput: { minHeight: 48, paddingHorizontal: 14, borderWidth: 1 },
});
