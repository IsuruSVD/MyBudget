import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { savingsGoalRepository } from '@/db';
import {
  CATEGORY_PALETTE,
  getCategoryDisplayColor,
  getSelectedChipTextColor,
  getSwatchCheckColor,
  useTheme,
} from '@/theme';
import type { Account, CurrencyCode, MinorAmount, SavingsGoal, UUID } from '@/types';
import {
  formatMinorAmount,
  formatMonthLabel,
  isValidCivilIsoDate,
  parseDecimalInputToMinor,
  todayIsoDate,
} from '@/utils';
import { AccountPickerSheet } from './AccountPickerSheet';
import { BottomSheetModal } from './BottomSheetModal';
import { DestructiveButton, PrimaryButton, SecondaryButton } from './Buttons';
import { CURATED_CATEGORY_ICONS, resolveCategoryIconName } from './categoryIcons';

export interface GoalFormSheetProps {
  visible: boolean;
  goal: SavingsGoal | null;
  accounts: readonly Account[];
  primaryCurrency: CurrencyCode;
  onSave: (payload: {
    goalId?: UUID;
    name: string;
    linkedAccountId: UUID | null;
    targetAmountMinor: MinorAmount;
    currencyCode: CurrencyCode;
    targetDate: string | null;
    monthlyContributionTargetMinor: MinorAmount | null;
    iconName: string;
    colorToken: string;
    notes: string | null;
  }) => Promise<void>;
  onDelete?: (goalId: UUID) => Promise<void>;
  onClose: () => void;
}

const GOAL_ICON_NAMES: ReadonlySet<string> = new Set([
  'trending-up-outline',
  'cash-outline',
  'home-outline',
  'car-outline',
  'airplane-outline',
  'school-outline',
  'medkit-outline',
  'gift-outline',
  'laptop-outline',
  'briefcase-outline',
  'wallet-outline',
  'bag-handle-outline',
]);

function minorToEditString(minor: MinorAmount, currencyCode: CurrencyCode): string {
  const whole = Math.floor(minor / 100);
  const frac = minor % 100;
  if (currencyCode === 'JPY') return String(minor);
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0')}`;
}

export function GoalFormSheet({
  visible,
  goal,
  accounts,
  primaryCurrency,
  onSave,
  onDelete,
  onClose,
}: GoalFormSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [name, setName] = useState('');
  const [targetAmountText, setTargetAmountText] = useState('');
  const [monthlyTargetText, setMonthlyTargetText] = useState('');
  const [hasTargetDate, setHasTargetDate] = useState(false);
  const [targetDateText, setTargetDateText] = useState(todayIsoDate());
  const [linkedAccountId, setLinkedAccountId] = useState<UUID | null>(null);
  const [iconName, setIconName] = useState<string>('trending-up-outline');
  const defaultGoalColor = CATEGORY_PALETTE[0] ?? '#0F766E';
  const [colorToken, setColorToken] = useState<string>(defaultGoalColor);
  const [notes, setNotes] = useState('');
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const goalIcons = useMemo(
    () => CURATED_CATEGORY_ICONS.filter((item) => GOAL_ICON_NAMES.has(item.name)),
    [],
  );

  const sortedAccounts = useMemo(() => {
    const active = accounts.filter((a) => !a.isArchived && a.deletedAt === null);
    return [...active].sort((a, b) => {
      if (a.accountType === 'savings' && b.accountType !== 'savings') return -1;
      if (b.accountType === 'savings' && a.accountType !== 'savings') return 1;
      return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
    });
  }, [accounts]);

  const selectedAccount = useMemo(
    () => sortedAccounts.find((a) => a.id === linkedAccountId) ?? null,
    [sortedAccounts, linkedAccountId],
  );

  const currencyCode = goal?.currencyCode ?? primaryCurrency;

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (goal) {
        setName(goal.name);
        setTargetAmountText(minorToEditString(goal.targetAmountMinor, goal.currencyCode));
        setMonthlyTargetText(
          goal.monthlyContributionTargetMinor !== null
            ? minorToEditString(goal.monthlyContributionTargetMinor, goal.currencyCode)
            : '',
        );
        setHasTargetDate(goal.targetDate !== null);
        setTargetDateText(goal.targetDate ?? todayIsoDate());
        setLinkedAccountId(goal.linkedAccountId);
        setIconName(goal.iconName ?? 'trending-up-outline');
        setColorToken(goal.colorToken ?? defaultGoalColor);
        setNotes(goal.notes ?? '');
      } else {
        setName('');
        setTargetAmountText('');
        setMonthlyTargetText('');
        setHasTargetDate(false);
        setTargetDateText(todayIsoDate());
        const defaultSavings = sortedAccounts.find((a) => a.accountType === 'savings');
        setLinkedAccountId(defaultSavings?.id ?? null);
        setIconName('trending-up-outline');
        setColorToken(defaultGoalColor);
        setNotes('');
      }
      setConfirmDelete(false);
      setFormError(null);
      setIsSubmitting(false);
    });
    return () => {
      active = false;
    };
  }, [visible, goal, sortedAccounts]);

  const liveEtaPreview = useMemo(() => {
    try {
      const targetMinor = parseDecimalInputToMinor(targetAmountText || '0', currencyCode);
      const monthlyMinor = monthlyTargetText.trim()
        ? parseDecimalInputToMinor(monthlyTargetText, currencyCode)
        : 0;
      if (targetMinor <= 0 || monthlyMinor <= 0) return null;

      const syntheticGoal: SavingsGoal = goal
        ? {
            ...goal,
            targetAmountMinor: targetMinor,
            monthlyContributionTargetMinor: monthlyMinor,
          }
        : {
            id: 'preview',
            name: name.trim() || 'Goal',
            linkedAccountId: null,
            targetAmountMinor: targetMinor,
            currentSavedMinor: 0,
            currencyCode,
            targetDate: null,
            monthlyContributionTargetMinor: monthlyMinor,
            status: 'active',
            iconName,
            colorToken,
            notes: null,
            createdAt: '',
            updatedAt: '',
            deletedAt: null,
            syncStatus: 'dirty',
            syncVersion: 1,
            lastSyncedAt: null,
            deviceId: null,
          };

      return savingsGoalRepository.estimateGoalCompletion(syntheticGoal, todayIsoDate());
    } catch {
      return null;
    }
  }, [targetAmountText, monthlyTargetText, currencyCode, goal, name, iconName, colorToken]);

  const handleSave = async () => {
    if (isSubmitting) return;
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Enter a name for this savings goal.');
      return;
    }
    if (trimmedName.length > 40) {
      setFormError('Goal name cannot exceed 40 characters.');
      return;
    }

    let targetMinor: MinorAmount;
    try {
      targetMinor = parseDecimalInputToMinor(targetAmountText, currencyCode);
      if (targetMinor <= 0) {
        setFormError('Target amount must be greater than zero.');
        return;
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Enter a valid target amount.');
      return;
    }

    let monthlyMinor: MinorAmount | null = null;
    if (monthlyTargetText.trim()) {
      try {
        monthlyMinor = parseDecimalInputToMinor(monthlyTargetText, currencyCode);
        if (monthlyMinor <= 0) {
          setFormError('Monthly contribution target must be greater than zero.');
          return;
        }
      } catch (err) {
        setFormError(
          err instanceof Error ? err.message : 'Enter a valid monthly contribution target.',
        );
        return;
      }
    }

    let validTargetDate: string | null = null;
    if (hasTargetDate) {
      const cleanedDate = targetDateText.trim();
      if (!isValidCivilIsoDate(cleanedDate)) {
        setFormError('Target date must use a valid calendar YYYY-MM-DD format.');
        return;
      }
      validTargetDate = cleanedDate;
    }

    setIsSubmitting(true);
    try {
      await onSave({
        goalId: goal?.id,
        name: trimmedName,
        linkedAccountId,
        targetAmountMinor: targetMinor,
        currencyCode,
        targetDate: validTargetDate,
        monthlyContributionTargetMinor: monthlyMinor,
        iconName,
        colorToken,
        notes: notes.trim() || null,
      });
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save savings goal.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!goal || !onDelete || isSubmitting) return;
    setIsSubmitting(true);
    setFormError(null);
    try {
      await onDelete(goal.id);
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not delete savings goal.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title={goal ? 'Edit Savings Goal' : 'New Savings Goal'}
        onClose={onClose}
        isSubmitting={isSubmitting}
        maxHeight="92%"
        footer={
          <View style={styles.footerRow}>
            <SecondaryButton label="Cancel" onPress={onClose} style={{ flex: 1 }} />
            <PrimaryButton
              label={goal ? 'Save Changes' : 'Create Goal'}
              onPress={handleSave}
              loading={isSubmitting}
              style={{ flex: 1.5 }}
            />
          </View>
        }
      >
        <View style={{ gap: tokens.spacing.md }}>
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
              GOAL NAME (MAX 40 CHARS)
            </Text>
            <TextInput
              value={name}
              onChangeText={setName}
              maxLength={40}
              placeholder="e.g., Emergency Fund"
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
              TARGET AMOUNT ({currencyCode})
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
                {currencyCode}
              </Text>
              <TextInput
                value={targetAmountText}
                onChangeText={setTargetAmountText}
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
              MONTHLY CONTRIBUTION TARGET (OPTIONAL)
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
                {currencyCode}
              </Text>
              <TextInput
                value={monthlyTargetText}
                onChangeText={setMonthlyTargetText}
                keyboardType="decimal-pad"
                placeholder="Optional monthly pace"
                placeholderTextColor={tokens.colors.textMuted}
                style={[
                  styles.amountInput,
                  tokens.typography.monoAmountMd,
                  { color: tokens.colors.textPrimary },
                ]}
              />
            </View>
            {liveEtaPreview ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.brandPrimary }]}>
                {liveEtaPreview.isTargetMet
                  ? 'Target reached based on current saved balance.'
                  : liveEtaPreview.monthsNeeded !== null && liveEtaPreview.estimatedCompletionMonth
                    ? `Est. completion: ${liveEtaPreview.monthsNeeded} ${liveEtaPreview.monthsNeeded === 1 ? 'month' : 'months'} (${formatMonthLabel(liveEtaPreview.estimatedCompletionMonth)})`
                    : null}
              </Text>
            ) : null}
          </View>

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
                <Ionicons name="business-outline" size={18} color={tokens.colors.brandPrimary} />
                <View style={{ flex: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}
                  >
                    {selectedAccount ? selectedAccount.name : 'No linked account (Virtual track)'}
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
                  onPress={() => setLinkedAccountId(null)}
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
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  Set Target Completion Date
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Optional calendar deadline (YYYY-MM-DD)
                </Text>
              </View>
              <Switch
                value={hasTargetDate}
                onValueChange={setHasTargetDate}
                trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimarySoft }}
                thumbColor={hasTargetDate ? tokens.colors.brandPrimary : tokens.colors.bgSurface}
              />
            </View>

            {hasTargetDate ? (
              <TextInput
                value={targetDateText}
                onChangeText={setTargetDateText}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={tokens.colors.textMuted}
                autoCapitalize="none"
                style={[
                  styles.input,
                  tokens.typography.monoAmountSm,
                  {
                    backgroundColor: tokens.colors.bgSurfaceMuted,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                    color: tokens.colors.textPrimary,
                  },
                ]}
              />
            ) : null}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              ICON
            </Text>
            <View style={styles.iconGrid}>
              {goalIcons.map((item) => {
                const active = iconName === item.name;
                return (
                  <Pressable
                    key={item.name}
                    accessibilityLabel={item.label}
                    onPress={() => setIconName(item.name)}
                    style={[
                      styles.iconTile,
                      {
                        backgroundColor: active
                          ? tokens.colors.brandPrimarySoft
                          : tokens.colors.bgSurfaceMuted,
                        borderColor: active
                          ? tokens.colors.brandPrimary
                          : tokens.colors.borderSubtle,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Ionicons
                      name={resolveCategoryIconName(item.name)}
                      size={20}
                      color={active ? selectedTextColor : tokens.colors.textSecondary}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              COLOR SWATCH
            </Text>
            <View style={styles.colorGrid}>
              {CATEGORY_PALETTE.map((hex) => {
                const active = colorToken.toUpperCase() === hex.toUpperCase();
                const displayHex = getCategoryDisplayColor(hex, tokens.mode);
                return (
                  <Pressable
                    key={hex}
                    accessibilityLabel={`Color ${hex}`}
                    onPress={() => setColorToken(hex)}
                    style={[
                      styles.colorSwatch,
                      {
                        backgroundColor: displayHex,
                        borderColor: active ? tokens.colors.textPrimary : 'transparent',
                        borderWidth: active ? 2.5 : 0,
                      },
                    ]}
                  >
                    {active ? (
                      <Ionicons name="checkmark" size={18} color={getSwatchCheckColor(hex)} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              NOTES (OPTIONAL)
            </Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Purpose, milestone notes..."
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

          {goal && onDelete ? (
            <View style={{ gap: tokens.spacing.xs, marginTop: tokens.spacing.xs }}>
              {confirmDelete ? (
                <View
                  style={[
                    styles.confirmDeleteCard,
                    {
                      backgroundColor: tokens.colors.expenseBg,
                      borderColor: tokens.colors.expense,
                      borderRadius: tokens.radius.md,
                      padding: tokens.spacing.md,
                    },
                  ]}
                >
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary }]}>
                    Archive and hide this savings goal and its contribution history? Past linked account
                    transfers remain in your ledger.
                  </Text>
                  <View style={styles.footerRow}>
                    <SecondaryButton
                      label="Keep Goal"
                      onPress={() => setConfirmDelete(false)}
                      style={{ flex: 1 }}
                    />
                    <DestructiveButton
                      label="Delete Goal"
                      onPress={handleConfirmDelete}
                      loading={isSubmitting}
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              ) : (
                <DestructiveButton label="Delete Savings Goal" onPress={() => setConfirmDelete(true)} />
              )}
            </View>
          ) : null}
        </View>
      </BottomSheetModal>

      <AccountPickerSheet
        visible={accountPickerOpen}
        title="Select Linked Savings Account"
        accounts={sortedAccounts}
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
  switchRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconTile: {
    width: 48,
    height: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  colorSwatch: {
    width: 44,
    height: 44,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDeleteCard: {
    borderWidth: 1,
    gap: 10,
  },
});
