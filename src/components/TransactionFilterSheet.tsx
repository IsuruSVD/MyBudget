import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getCategoryDisplayColor, getSelectedChipTextColor, useTheme } from '@/theme';
import type { Account, Category, CurrencyCode, IsoDateString, TransactionType, UUID } from '@/types';
import {
  getMonthDateRange,
  isValidCivilIsoDate,
  parseDecimalInputToMinor,
  sanitizeDecimalInput,
  toIsoDate,
  todayIsoDate,
} from '@/utils';
import { ACCOUNT_TYPE_META } from './accountMeta';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton, SecondaryButton } from './Buttons';

export type FilterDatePreset =
  | 'all_time'
  | 'this_month'
  | 'last_month'
  | 'last_30_days'
  | 'custom';

export interface ActivityFilterState {
  type: 'all' | TransactionType;
  datePreset: FilterDatePreset;
  customFromDate: string;
  customToDate: string;
  accountId: UUID | null;
  categoryId: UUID | null;
  minAmountText: string;
  maxAmountText: string;
}

export function createDefaultActivityFilter(): ActivityFilterState {
  return {
    type: 'all',
    datePreset: 'all_time',
    customFromDate: '',
    customToDate: '',
    accountId: null,
    categoryId: null,
    minAmountText: '',
    maxAmountText: '',
  };
}

export function countActiveFilters(filter: ActivityFilterState): number {
  let count = 0;
  if (filter.type !== 'all') count += 1;
  if (filter.datePreset !== 'all_time') count += 1;
  if (filter.accountId !== null) count += 1;
  if (filter.categoryId !== null && filter.type !== 'internal_transfer') count += 1;
  if (filter.minAmountText.trim().length > 0 || filter.maxAmountText.trim().length > 0) count += 1;
  return count;
}

export function resolveDateRangeFromFilter(filter: ActivityFilterState): {
  fromDate?: IsoDateString;
  toDate?: IsoDateString;
} {
  const now = new Date();
  if (filter.datePreset === 'this_month') {
    const r = getMonthDateRange(now.getFullYear(), now.getMonth() + 1);
    return { fromDate: r.fromDate, toDate: r.toDate };
  }
  if (filter.datePreset === 'last_month') {
    const prevMonth = now.getMonth() === 0 ? 12 : now.getMonth();
    const prevYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    const r = getMonthDateRange(prevYear, prevMonth);
    return { fromDate: r.fromDate, toDate: r.toDate };
  }
  if (filter.datePreset === 'last_30_days') {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { fromDate: toIsoDate(start), toDate: todayIsoDate() };
  }
  if (filter.datePreset === 'custom') {
    const fromDate = isValidCivilIsoDate(filter.customFromDate) ? filter.customFromDate.trim() : undefined;
    const toDate = isValidCivilIsoDate(filter.customToDate) ? filter.customToDate.trim() : undefined;
    return { fromDate, toDate };
  }
  return {};
}

export interface TransactionFilterSheetProps {
  visible: boolean;
  value: ActivityFilterState;
  accounts: readonly Account[];
  categories: readonly Category[];
  currencyCode: CurrencyCode;
  onApply: (next: ActivityFilterState) => void;
  onClose: () => void;
}

const TYPE_OPTIONS: ReadonlyArray<{ value: 'all' | TransactionType; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'income', label: 'Income' },
  { value: 'expense', label: 'Expense' },
  { value: 'internal_transfer', label: 'Transfer' },
];

const DATE_PRESET_OPTIONS: ReadonlyArray<{ value: FilterDatePreset; label: string }> = [
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'last_30_days', label: 'Last 30 Days' },
  { value: 'all_time', label: 'All Time' },
  { value: 'custom', label: 'Custom' },
];

export function TransactionFilterSheet({
  visible,
  value,
  accounts,
  categories,
  currencyCode,
  onApply,
  onClose,
}: TransactionFilterSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [draft, setDraft] = useState<ActivityFilterState>(value);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setDraft(value);
    });
    return () => {
      active = false;
    };
  }, [visible, value]);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.deletedAt === null),
    [accounts],
  );

  const visibleCategories = useMemo(() => {
    const base = categories.filter((c) => !c.isArchived && c.deletedAt === null);
    if (draft.type === 'income' || draft.type === 'expense') {
      return base.filter((c) => c.kind === draft.type);
    }
    return base;
  }, [categories, draft.type]);

  const dateValidationError = useMemo(() => {
    if (draft.datePreset !== 'custom') return null;
    const from = draft.customFromDate.trim();
    const to = draft.customToDate.trim();
    if (from.length > 0 && !isValidCivilIsoDate(from)) {
      return 'From date must be a valid YYYY-MM-DD calendar date.';
    }
    if (to.length > 0 && !isValidCivilIsoDate(to)) {
      return 'To date must be a valid YYYY-MM-DD calendar date.';
    }
    if (from.length > 0 && to.length > 0 && from > to) {
      return 'Start date must be on or before end date.';
    }
    if (from.length === 0 && to.length === 0) {
      return 'Enter at least one custom date (YYYY-MM-DD).';
    }
    return null;
  }, [draft.datePreset, draft.customFromDate, draft.customToDate]);

  const amountValidationError = useMemo(() => {
    const minStr = draft.minAmountText.trim();
    const maxStr = draft.maxAmountText.trim();
    let minMinor: number | null = null;
    let maxMinor: number | null = null;

    if (minStr.length > 0) {
      try {
        minMinor = parseDecimalInputToMinor(minStr, currencyCode);
      } catch (err) {
        return err instanceof Error ? err.message : 'Invalid min amount.';
      }
    }
    if (maxStr.length > 0) {
      try {
        maxMinor = parseDecimalInputToMinor(maxStr, currencyCode);
      } catch (err) {
        return err instanceof Error ? err.message : 'Invalid max amount.';
      }
    }
    if (minMinor !== null && maxMinor !== null && minMinor > maxMinor) {
      return 'Min amount cannot exceed Max amount.';
    }
    return null;
  }, [draft.minAmountText, draft.maxAmountText, currencyCode]);

  const hasValidationError = dateValidationError !== null || amountValidationError !== null;
  const isTransferType = draft.type === 'internal_transfer';

  const handleSelectType = (nextType: 'all' | TransactionType) => {
    setDraft((prev) => ({
      ...prev,
      type: nextType,
      categoryId:
        nextType === 'internal_transfer'
          ? null
          : nextType === 'income' || nextType === 'expense'
            ? categories.find((c) => c.id === prev.categoryId && c.kind === nextType)?.id ?? null
            : prev.categoryId,
    }));
  };

  const handleReset = () => {
    const fresh = createDefaultActivityFilter();
    setDraft(fresh);
  };

  const handleApply = () => {
    if (hasValidationError) return;
    onApply(draft);
    onClose();
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="Filter Transactions"
      onClose={onClose}
      footer={
        <View style={styles.footerRow}>
          <SecondaryButton label="Reset" onPress={handleReset} style={{ flex: 1 }} />
          <PrimaryButton
            label="Apply Filters"
            disabled={hasValidationError}
            onPress={handleApply}
            style={{ flex: 2 }}
          />
        </View>
      }
    >
      <View style={{ gap: tokens.spacing.xs }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          Transaction Type
        </Text>
        <View style={styles.wrapRow}>
          {TYPE_OPTIONS.map((opt) => {
            const selected = draft.type === opt.value;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => handleSelectType(opt.value)}
                style={[
                  styles.pill,
                  {
                    backgroundColor: selected
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurfaceMuted,
                    borderColor: selected ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.full,
                  },
                ]}
              >
                <Text
                  style={[
                    tokens.typography.caption,
                    {
                      color: selected ? selectedTextColor : tokens.colors.textSecondary,
                      fontWeight: '600',
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: tokens.spacing.xs }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          Date Range
        </Text>
        <View style={styles.wrapRow}>
          {DATE_PRESET_OPTIONS.map((opt) => {
            const selected = draft.datePreset === opt.value;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setDraft((p) => ({ ...p, datePreset: opt.value }))}
                style={[
                  styles.pill,
                  {
                    backgroundColor: selected
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurfaceMuted,
                    borderColor: selected ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.full,
                  },
                ]}
              >
                <Text
                  style={[
                    tokens.typography.caption,
                    {
                      color: selected ? selectedTextColor : tokens.colors.textSecondary,
                      fontWeight: '600',
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {draft.datePreset === 'custom' ? (
          <View style={{ gap: tokens.spacing.xs, marginTop: tokens.spacing.xs }}>
            <View style={styles.splitRow}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  From (YYYY-MM-DD)
                </Text>
                <TextInput
                  value={draft.customFromDate}
                  onChangeText={(t) => setDraft((p) => ({ ...p, customFromDate: t }))}
                  placeholder="2026-12-01"
                  placeholderTextColor={tokens.colors.textMuted}
                  keyboardType="numbers-and-punctuation"
                  maxLength={10}
                  style={[
                    styles.input,
                    tokens.typography.monoAmountSm,
                    {
                      color: tokens.colors.textPrimary,
                      backgroundColor: tokens.colors.bgSurfaceMuted,
                      borderColor: dateValidationError
                        ? tokens.colors.expense
                        : tokens.colors.borderSubtle,
                      borderWidth: dateValidationError ? 2 : 1,
                      borderRadius: tokens.radius.sm,
                    },
                  ]}
                />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  To (YYYY-MM-DD)
                </Text>
                <TextInput
                  value={draft.customToDate}
                  onChangeText={(t) => setDraft((p) => ({ ...p, customToDate: t }))}
                  placeholder="2026-12-31"
                  placeholderTextColor={tokens.colors.textMuted}
                  keyboardType="numbers-and-punctuation"
                  maxLength={10}
                  style={[
                    styles.input,
                    tokens.typography.monoAmountSm,
                    {
                      color: tokens.colors.textPrimary,
                      backgroundColor: tokens.colors.bgSurfaceMuted,
                      borderColor: dateValidationError
                        ? tokens.colors.expense
                        : tokens.colors.borderSubtle,
                      borderWidth: dateValidationError ? 2 : 1,
                      borderRadius: tokens.radius.sm,
                    },
                  ]}
                />
              </View>
            </View>
            {dateValidationError ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
                {dateValidationError}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={{ gap: tokens.spacing.xs }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          Account
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
          <Pressable
            onPress={() => setDraft((p) => ({ ...p, accountId: null }))}
            style={[
              styles.pill,
              {
                backgroundColor:
                  draft.accountId === null
                    ? tokens.colors.brandPrimarySoft
                    : tokens.colors.bgSurfaceMuted,
                borderColor:
                  draft.accountId === null ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text
              style={[
                tokens.typography.caption,
                {
                  color: draft.accountId === null ? selectedTextColor : tokens.colors.textSecondary,
                  fontWeight: '600',
                },
              ]}
            >
              All Accounts
            </Text>
          </Pressable>

          {activeAccounts.map((acc) => {
            const selected = draft.accountId === acc.id;
            const meta = ACCOUNT_TYPE_META[acc.accountType];
            return (
              <Pressable
                key={acc.id}
                onPress={() => setDraft((p) => ({ ...p, accountId: acc.id }))}
                style={[
                  styles.pill,
                  {
                    backgroundColor: selected
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurfaceMuted,
                    borderColor: selected ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.full,
                  },
                ]}
              >
                <Ionicons
                  name={meta.icon}
                  size={14}
                  color={selected ? selectedTextColor : tokens.colors.textSecondary}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    tokens.typography.caption,
                    {
                      color: selected ? selectedTextColor : tokens.colors.textSecondary,
                      fontWeight: '600',
                      maxWidth: 140,
                    },
                  ]}
                >
                  {acc.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={{ gap: tokens.spacing.xs, opacity: isTransferType ? 0.45 : 1 }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          Category
        </Text>
        {isTransferType ? (
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            Internal transfers do not use categories.
          </Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
            <Pressable
              onPress={() => setDraft((p) => ({ ...p, categoryId: null }))}
              style={[
                styles.pill,
                {
                  backgroundColor:
                    draft.categoryId === null
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurfaceMuted,
                  borderColor:
                    draft.categoryId === null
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
                      draft.categoryId === null ? selectedTextColor : tokens.colors.textSecondary,
                    fontWeight: '600',
                  },
                ]}
              >
                All Categories
              </Text>
            </Pressable>

            {visibleCategories.map((cat) => {
              const selected = draft.categoryId === cat.id;
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => setDraft((p) => ({ ...p, categoryId: cat.id }))}
                  style={[
                    styles.pill,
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
                  <View
                    style={[
                      styles.catDot,
                      { backgroundColor: getCategoryDisplayColor(cat.colorToken, tokens.mode) },
                    ]}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      tokens.typography.caption,
                      {
                        color: selected ? selectedTextColor : tokens.colors.textSecondary,
                        fontWeight: '600',
                        maxWidth: 140,
                      },
                    ]}
                  >
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      <View style={{ gap: tokens.spacing.xs }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          Amount Range ({currencyCode})
        </Text>
        <View style={styles.splitRow}>
          <TextInput
            value={draft.minAmountText}
            onChangeText={(t) =>
              setDraft((p) => ({ ...p, minAmountText: sanitizeDecimalInput(t, currencyCode) }))
            }
            placeholder={`Min ${currencyCode}`}
            placeholderTextColor={tokens.colors.textMuted}
            keyboardType="decimal-pad"
            style={[
              styles.input,
              tokens.typography.monoAmountSm,
              {
                flex: 1,
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderColor: amountValidationError
                  ? tokens.colors.expense
                  : tokens.colors.borderSubtle,
                borderWidth: amountValidationError ? 2 : 1,
                borderRadius: tokens.radius.sm,
              },
            ]}
          />
          <TextInput
            value={draft.maxAmountText}
            onChangeText={(t) =>
              setDraft((p) => ({ ...p, maxAmountText: sanitizeDecimalInput(t, currencyCode) }))
            }
            placeholder={`Max ${currencyCode}`}
            placeholderTextColor={tokens.colors.textMuted}
            keyboardType="decimal-pad"
            style={[
              styles.input,
              tokens.typography.monoAmountSm,
              {
                flex: 1,
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderColor: amountValidationError
                  ? tokens.colors.expense
                  : tokens.colors.borderSubtle,
                borderWidth: amountValidationError ? 2 : 1,
                borderRadius: tokens.radius.sm,
              },
            ]}
          />
        </View>
        {amountValidationError ? (
          <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
            {amountValidationError}
          </Text>
        ) : null}
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', gap: 12 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hScroll: { gap: 8, paddingVertical: 2 },
  pill: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  catDot: { width: 10, height: 10, borderRadius: 9999 },
  splitRow: { flexDirection: 'row', gap: 12 },
  input: { minHeight: 48, paddingHorizontal: 12 },
});