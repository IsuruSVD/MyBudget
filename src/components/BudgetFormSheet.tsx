import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getCategoryDisplayColor, getSelectedChipTextColor, useTheme } from '@/theme';
import type { Bps, BudgetWithUtilization, Category, CurrencyCode, MonthKey, UUID } from '@/types';
import {
  formatMonthLabel,
  minorToEditableString,
  parseDecimalInputToMinor,
  sanitizeDecimalInput,
} from '@/utils';
import { BottomSheetModal } from './BottomSheetModal';
import { DestructiveButton, PrimaryButton, SecondaryButton } from './Buttons';
import { resolveCategoryIconName } from './categoryIcons';

export interface BudgetFormSheetProps {
  visible: boolean;
  budgetMonth: MonthKey;
  currencyCode: CurrencyCode;
  existingBudget: BudgetWithUtilization | null;
  existingBudgetsForMonth: readonly BudgetWithUtilization[];
  categories: readonly Category[];
  defaultScopeCategoryId?: UUID | null;
  onSave: (input: {
    categoryId: UUID | null;
    budgetMonth: MonthKey;
    limitMinor: number;
    currencyCode: CurrencyCode;
    warningThresholdBps: Bps;
    rolloverEnabled: boolean;
    notes: string | null;
  }) => Promise<unknown>;
  onDelete?: (id: UUID) => Promise<void>;
  onClose: () => void;
}

const THRESHOLD_PRESETS: ReadonlyArray<{ bps: Bps; label: string }> = [
  { bps: 7000, label: '70%' },
  { bps: 8000, label: '80%' },
  { bps: 9000, label: '90%' },
];

export function BudgetFormSheet({
  visible,
  budgetMonth,
  currencyCode,
  existingBudget,
  existingBudgetsForMonth,
  categories,
  defaultScopeCategoryId = null,
  onSave,
  onDelete,
  onClose,
}: BudgetFormSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [selectedCategoryId, setSelectedCategoryId] = useState<UUID | null>(null);
  const [limitText, setLimitText] = useState('');
  const [warningBps, setWarningBps] = useState<Bps>(8000);
  const [rolloverEnabled, setRolloverEnabled] = useState(false);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const availableScopes = useMemo(() => {
    const usedIds = new Set(existingBudgetsForMonth.map((b) => b.categoryId));
    const hasOverall = usedIds.has(null);
    const expenseCategories = categories.filter(
      (c) => c.kind === 'expense' && !c.isArchived && c.deletedAt === null,
    );

    const scopes: Array<{ id: UUID | null; name: string; iconName: string; colorToken: string }> = [];
    if (!hasOverall || existingBudget?.categoryId === null) {
      scopes.push({
        id: null,
        name: 'Overall Monthly Budget',
        iconName: 'shield-checkmark-outline',
        colorToken: tokens.colors.brandPrimary,
      });
    }
    for (const cat of expenseCategories) {
      if (!usedIds.has(cat.id) || existingBudget?.categoryId === cat.id) {
        scopes.push({
          id: cat.id,
          name: cat.name,
          iconName: cat.iconName,
          colorToken: cat.colorToken,
        });
      }
    }
    return scopes;
  }, [existingBudgetsForMonth, existingBudget, categories, tokens.colors.brandPrimary]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (existingBudget) {
        setSelectedCategoryId(existingBudget.categoryId);
        setLimitText(minorToEditableString(existingBudget.limitMinor, currencyCode));
        setWarningBps(existingBudget.warningThresholdBps);
        setRolloverEnabled(existingBudget.rolloverEnabled);
        setNotes(existingBudget.notes ?? '');
      } else {
        const initialScope =
          defaultScopeCategoryId !== undefined &&
          availableScopes.some((s) => s.id === defaultScopeCategoryId)
            ? defaultScopeCategoryId
            : (availableScopes[0]?.id ?? null);
        setSelectedCategoryId(initialScope);
        setLimitText('');
        setWarningBps(8000);
        setRolloverEnabled(false);
        setNotes('');
      }
      setFormError(null);
      setConfirmDeleteOpen(false);
    });
    return () => {
      active = false;
    };
  }, [visible, existingBudget, defaultScopeCategoryId, availableScopes, currencyCode]);

  const handleStepThreshold = (deltaBps: number) => {
    setWarningBps((prev) => Math.max(5000, Math.min(9500, prev + deltaBps)));
  };

  const handleSubmit = async () => {
    let limitMinor = 0;
    try {
      limitMinor = parseDecimalInputToMinor(limitText, currencyCode);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : `Enter a valid ${currencyCode} limit.`);
      return;
    }

    if (limitMinor <= 0) {
      setFormError(`Budget limit must be greater than ${currencyCode} 0.00.`);
      return;
    }

    setIsBusy(true);
    setFormError(null);
    try {
      await onSave({
        categoryId: existingBudget ? existingBudget.categoryId : selectedCategoryId,
        budgetMonth,
        limitMinor,
        currencyCode,
        warningThresholdBps: warningBps,
        rolloverEnabled,
        notes: notes.trim() || null,
      });
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save budget.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!existingBudget || !onDelete) return;
    setIsBusy(true);
    setFormError(null);
    try {
      await onDelete(existingBudget.id);
      setConfirmDeleteOpen(false);
      onClose();
    } catch (err) {
      setConfirmDeleteOpen(false);
      setFormError(err instanceof Error ? err.message : 'Failed to delete budget.');
    } finally {
      setIsBusy(false);
    }
  };

  const scopeDisplayName = existingBudget
    ? existingBudget.categoryName ?? 'Overall Monthly Budget'
    : availableScopes.find((s) => s.id === selectedCategoryId)?.name ?? 'Budget';

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title={existingBudget ? `Edit Budget (${formatMonthLabel(budgetMonth)})` : `New Budget (${formatMonthLabel(budgetMonth)})`}
        onClose={onClose}
        isSubmitting={isBusy}
        footer={
          <View style={{ gap: tokens.spacing.sm }}>
            <PrimaryButton
              label="Save Budget"
              loading={isBusy}
              disabled={!existingBudget && availableScopes.length === 0}
              onPress={handleSubmit}
            />
            {existingBudget && onDelete ? (
              <DestructiveButton
                label="Delete Budget"
                disabled={isBusy}
                onPress={() => setConfirmDeleteOpen(true)}
              />
            ) : null}
          </View>
        }
      >
        <View style={{ gap: tokens.spacing.md }}>
          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Budget Scope
            </Text>
            {existingBudget ? (
              <View
                style={[
                  styles.lockedScope,
                  {
                    backgroundColor: tokens.colors.bgSurfaceMuted,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                  },
                ]}
              >
                <Ionicons name="lock-closed-outline" size={16} color={tokens.colors.textSecondary} />
                <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  {scopeDisplayName}
                </Text>
              </View>
            ) : availableScopes.length === 0 ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                All expense categories already have budgets set for {formatMonthLabel(budgetMonth)}.
              </Text>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.scopeScroll}
              >
                {availableScopes.map((scope) => {
                  const selected = selectedCategoryId === scope.id;
                  return (
                    <Pressable
                      key={scope.id ?? '__overall__'}
                      onPress={() => setSelectedCategoryId(scope.id)}
                      style={[
                        styles.scopePill,
                        {
                          backgroundColor: selected
                            ? tokens.colors.brandPrimarySoft
                            : tokens.colors.bgSurfaceMuted,
                          borderColor: selected
                            ? tokens.colors.brandPrimary
                            : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Ionicons
                        name={
                          scope.id === null
                            ? 'shield-checkmark-outline'
                            : resolveCategoryIconName(scope.iconName)
                        }
                        size={16}
                        color={
                          selected
                            ? selectedTextColor
                            : getCategoryDisplayColor(scope.colorToken, tokens.mode)
                        }
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          tokens.typography.caption,
                          {
                            color: selected ? selectedTextColor : tokens.colors.textPrimary,
                            fontWeight: '600',
                          },
                        ]}
                      >
                        {scope.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Monthly Limit ({currencyCode}) *
            </Text>
            <View
              style={[
                styles.amountBox,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: formError ? tokens.colors.expense : tokens.colors.borderSubtle,
                  borderWidth: formError ? 2 : 1,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Text style={[tokens.typography.heading3, { color: tokens.colors.textSecondary }]}>
                {currencyCode}
              </Text>
              <TextInput
                value={limitText}
                onChangeText={(text) => {
                  setLimitText(sanitizeDecimalInput(text, currencyCode));
                  if (formError) setFormError(null);
                }}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={tokens.colors.textMuted}
                style={[styles.amountInput, tokens.typography.monoAmountLg, { color: tokens.colors.textPrimary }]}
              />
            </View>
            {formError ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
                {formError}
              </Text>
            ) : null}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Warning Threshold ({Math.round(warningBps / 100)}%)
            </Text>
            <View style={styles.thresholdRow}>
              {THRESHOLD_PRESETS.map((preset) => {
                const active = warningBps === preset.bps;
                return (
                  <Pressable
                    key={preset.bps}
                    onPress={() => setWarningBps(preset.bps)}
                    hitSlop={4}
                    style={[
                      styles.thresholdPill,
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
                        {
                          color: active ? selectedTextColor : tokens.colors.textSecondary,
                          fontWeight: '600',
                        },
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}

              <Pressable
                accessibilityLabel="Decrease warning threshold 5 percent"
                onPress={() => handleStepThreshold(-500)}
                hitSlop={4}
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: tokens.colors.bgSurfaceMuted,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                  },
                ]}
              >
                <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '700' }]}>
                  -5%
                </Text>
              </Pressable>

              <Pressable
                accessibilityLabel="Increase warning threshold 5 percent"
                onPress={() => handleStepThreshold(500)}
                hitSlop={4}
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: tokens.colors.bgSurfaceMuted,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                  },
                ]}
              >
                <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '700' }]}>
                  +5%
                </Text>
              </Pressable>
            </View>
          </View>

          <View
            style={[
              styles.switchRow,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.md,
                paddingHorizontal: tokens.spacing.md,
              },
            ]}
          >
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                Rollover Context
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Carry context of unspent/overspent amounts into monthly budget notes & comparisons.
              </Text>
            </View>
            <Switch
              value={rolloverEnabled}
              onValueChange={setRolloverEnabled}
              trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
            />
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Notes (Optional)
            </Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Optional budget notes..."
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.notesInput,
                tokens.typography.body,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.sm,
                },
              ]}
            />
          </View>
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={confirmDeleteOpen}
        title="Delete Budget?"
        onClose={() => setConfirmDeleteOpen(false)}
        isSubmitting={isBusy}
        maxHeight="52%"
        scrollable={false}
        footer={
          <View style={styles.footerRow}>
            <SecondaryButton
              label="Cancel"
              disabled={isBusy}
              onPress={() => setConfirmDeleteOpen(false)}
              style={{ flex: 1 }}
            />
            <DestructiveButton
              label="Delete"
              loading={isBusy}
              onPress={handleConfirmDelete}
              style={{ flex: 1 }}
            />
          </View>
        }
      >
        <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
          Remove budget limit for {scopeDisplayName} ({formatMonthLabel(budgetMonth)})? Your recorded expenses will not be changed.
        </Text>
      </BottomSheetModal>
    </>
  );
}

const styles = StyleSheet.create({
  lockedScope: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
  },
  scopeScroll: { gap: 8, paddingVertical: 2 },
  scopePill: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  amountBox: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10,
  },
  amountInput: { flex: 1, paddingVertical: 10 },
  thresholdRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  thresholdPill: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtn: {
    minHeight: 44,
    minWidth: 48,
    paddingHorizontal: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  notesInput: { minHeight: 48, paddingHorizontal: 14, borderWidth: 1 },
  footerRow: { flexDirection: 'row', gap: 12 },
});