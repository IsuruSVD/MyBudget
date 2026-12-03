import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppStore } from '@/store';
import { getCategoryDisplayColor, getSelectedChipTextColor, useTheme } from '@/theme';
import type { Transaction, UUID } from '@/types';
import {
  addMinor,
  formatMinorAmount,
  minorToEditableString,
  parseDecimalInputToMinor,
  sanitizeDecimalInput,
  todayIsoDate,
} from '@/utils';
import { ACCOUNT_TYPE_META } from './accountMeta';
import { AccountPickerSheet } from './AccountPickerSheet';
import { DestructiveButton, PrimaryButton } from './Buttons';
import { resolveCategoryIconName } from './categoryIcons';
import { CategoryPickerSheet } from './CategoryPickerSheet';
import { QuickDatePicker } from './QuickDatePicker';

export interface TransactionFormProps {
  mode: 'create' | 'edit';
  initialType?: 'income' | 'expense';
  initialAccountId?: UUID;
  existingTransaction?: Transaction;
  onRequestDelete?: () => void;
}

const QUICK_LKR_INCREMENTS_MINOR = [50000, 100000, 500000] as const;

export function TransactionForm({
  mode,
  initialType = 'expense',
  initialAccountId,
  existingTransaction,
  onRequestDelete,
}: TransactionFormProps) {
  const { tokens } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const accounts = useAppStore((s) => s.accounts);
  const categories = useAppStore((s) => s.categories);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const createCategory = useAppStore((s) => s.createCategory);
  const createIncomeOrExpense = useAppStore((s) => s.createIncomeOrExpense);
  const updateIncomeOrExpense = useAppStore((s) => s.updateIncomeOrExpense);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.deletedAt === null),
    [accounts],
  );

  const [txType, setTxType] = useState<'income' | 'expense'>(
    existingTransaction?.type === 'income' || existingTransaction?.type === 'expense'
      ? existingTransaction.type
      : initialType,
  );
  const [amountText, setAmountText] = useState(
    existingTransaction
      ? minorToEditableString(existingTransaction.amountMinor, existingTransaction.currencyCode)
      : '',
  );
  const [selectedAccountId, setSelectedAccountId] = useState<UUID | null>(
    existingTransaction?.accountId ?? initialAccountId ?? null,
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<UUID | null>(
    existingTransaction?.categoryId ?? null,
  );
  const [transactionDate, setTransactionDate] = useState(
    existingTransaction?.transactionDate ?? todayIsoDate(),
  );
  const [title, setTitle] = useState(existingTransaction?.title ?? '');
  const [sourceName, setSourceName] = useState(existingTransaction?.sourceName ?? '');
  const [notes, setNotes] = useState(existingTransaction?.notes ?? '');

  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [receiptToast, setReceiptToast] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (selectedAccountId && activeAccounts.some((a) => a.id === selectedAccountId)) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (initialAccountId && activeAccounts.some((a) => a.id === initialAccountId)) {
        setSelectedAccountId(initialAccountId);
        return;
      }
      setSelectedAccountId(activeAccounts[0]?.id ?? null);
    });
    return () => {
      active = false;
    };
  }, [activeAccounts, initialAccountId, selectedAccountId]);

  useEffect(() => {
    const validForKind = categories.filter(
      (c) => c.kind === txType && !c.isArchived && c.deletedAt === null,
    );
    if (selectedCategoryId && validForKind.some((c) => c.id === selectedCategoryId)) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setSelectedCategoryId(validForKind[0]?.id ?? null);
    });
    return () => {
      active = false;
    };
  }, [categories, txType, selectedCategoryId]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId],
  );
  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId],
  );

  const activeCurrency = selectedAccount?.currencyCode ?? primaryCurrency;

  const parsedAmountMinor = useMemo(() => {
    const trimmed = amountText.trim();
    if (!trimmed) return 0;
    try {
      return parseDecimalInputToMinor(trimmed, activeCurrency);
    } catch {
      return 0;
    }
  }, [amountText, activeCurrency]);

  const isOverdraft =
    txType === 'expense' &&
    selectedAccount !== null &&
    parsedAmountMinor > 0 &&
    parsedAmountMinor > selectedAccount.currentBalanceMinor;

  const handleQuickAddMinor = (deltaMinor: number) => {
    const nextMinor = addMinor(parsedAmountMinor, deltaMinor);
    setAmountText(minorToEditableString(nextMinor, activeCurrency));
    setAmountError(null);
  };

  const handleSave = async () => {
    let validMinor = 0;
    try {
      validMinor = parseDecimalInputToMinor(amountText, activeCurrency);
    } catch (err) {
      setAmountError(err instanceof Error ? err.message : `Enter a valid ${activeCurrency} amount.`);
      return;
    }

    if (validMinor <= 0) {
      setAmountError(`Enter an amount greater than ${formatMinorAmount(0, { currencyCode: activeCurrency })}.`);
      return;
    }
    if (!selectedAccount) {
      setSubmitError('Please create or select an account first.');
      return;
    }
    if (!selectedCategory) {
      setSubmitError('Please select a category.');
      return;
    }

    const resolvedTitle =
      title.trim() ||
      (txType === 'income' && sourceName.trim() ? sourceName.trim() : selectedCategory.name);

    setIsSubmitting(true);
    setAmountError(null);
    setSubmitError(null);

    try {
      if (mode === 'create') {
        await createIncomeOrExpense({
          type: txType,
          accountId: selectedAccount.id,
          categoryId: selectedCategory.id,
          amountMinor: validMinor,
          transactionDate,
          title: resolvedTitle,
          notes: notes.trim() || null,
          sourceName: txType === 'income' ? sourceName.trim() || null : null,
        });
      } else if (existingTransaction) {
        await updateIncomeOrExpense(existingTransaction.id, {
          accountId: selectedAccount.id,
          categoryId: selectedCategory.id,
          amountMinor: validMinor,
          transactionDate,
          title: resolvedTitle,
          notes: notes.trim() || null,
          sourceName: txType === 'income' ? sourceName.trim() || null : null,
        });
      }
      router.back();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not save transaction.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.flex, { backgroundColor: tokens.colors.bgCanvas }]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: tokens.spacing.lg,
          gap: tokens.spacing.md,
          paddingBottom: tokens.spacing.xxxl,
        }}
      >
        {mode === 'create' ? (
          <View
            style={[
              styles.segmentedTrack,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.md,
                borderColor: tokens.colors.borderSubtle,
              },
            ]}
          >
            {(
              [
                { key: 'expense', label: 'Expense', color: tokens.colors.expense },
                { key: 'income', label: 'Income', color: tokens.colors.income },
              ] as const
            ).map((opt) => {
              const active = txType === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setTxType(opt.key)}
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
                        color: active ? opt.color : tokens.colors.textSecondary,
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
        ) : null}

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            AMOUNT ({activeCurrency})
          </Text>
          <View
            style={[
              styles.amountBox,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.md,
                borderColor: amountError ? tokens.colors.expense : tokens.colors.borderSubtle,
                borderWidth: amountError ? 2 : 1,
              },
            ]}
          >
            <Text
              style={[
                tokens.typography.heading2,
                { color: txType === 'income' ? tokens.colors.income : tokens.colors.expense },
              ]}
            >
              {txType === 'income' ? '+' : '−'} {activeCurrency}
            </Text>
            <TextInput
              autoFocus={mode === 'create'}
              value={amountText}
              onChangeText={(text) => {
                setAmountText(sanitizeDecimalInput(text, activeCurrency));
                if (amountError) setAmountError(null);
              }}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={tokens.colors.textMuted}
              style={[styles.amountInput, tokens.typography.displayHero, { color: tokens.colors.textPrimary }]}
            />
          </View>
          {amountError ? (
            <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
              {amountError}
            </Text>
          ) : null}

          <View style={styles.quickChipRow}>
            {QUICK_LKR_INCREMENTS_MINOR.map((inc) => (
              <Pressable
                key={inc}
                onPress={() => handleQuickAddMinor(inc)}
                hitSlop={4}
                style={({ pressed }) => [
                  styles.quickChip,
                  {
                    backgroundColor: pressed
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurface,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.full,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  maxFontSizeMultiplier={1.35}
                  style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary, flexShrink: 1 }]}
                >
                  +{formatMinorAmount(inc, {
                    currencyCode: activeCurrency,
                    labelStyle: 'none',
                    showDecimals: false,
                  })}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            CATEGORY *
          </Text>
          <Pressable
            onPress={() => setCategorySheetOpen(true)}
            style={[
              styles.pickerField,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            {selectedCategory ? (
              <View
                style={[
                  styles.catIconDot,
                  {
                    backgroundColor: `${selectedCategory.colorToken}26`,
                    borderColor: `${selectedCategory.colorToken}55`,
                  },
                ]}
              >
                <Ionicons
                  name={resolveCategoryIconName(selectedCategory.iconName)}
                  size={18}
                  color={getCategoryDisplayColor(selectedCategory.colorToken, tokens.mode)}
                />
              </View>
            ) : null}
            <Text
              numberOfLines={1}
              style={[
                tokens.typography.bodyMedium,
                {
                  flex: 1,
                  color: selectedCategory ? tokens.colors.textPrimary : tokens.colors.textMuted,
                },
              ]}
            >
              {selectedCategory ? selectedCategory.name : 'Select category'}
            </Text>
            <Ionicons name="chevron-down" size={18} color={tokens.colors.textMuted} />
          </Pressable>
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            ACCOUNT *
          </Text>
          <Pressable
            onPress={() => setAccountSheetOpen(true)}
            style={[
              styles.pickerField,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <Ionicons
              name={selectedAccount ? ACCOUNT_TYPE_META[selectedAccount.accountType].icon : 'wallet-outline'}
              size={20}
              color={selectedTextColor}
            />
            <View style={{ flex: 1, flexShrink: 1 }}>
              <Text
                numberOfLines={1}
                style={[
                  tokens.typography.bodyMedium,
                  { color: selectedAccount ? tokens.colors.textPrimary : tokens.colors.textMuted },
                ]}
              >
                {selectedAccount ? selectedAccount.name : 'Add or select account'}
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

          {selectedAccount?.accountType === 'savings' && txType === 'expense' ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: tokens.colors.infoBg,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.sm,
                  padding: tokens.spacing.sm,
                },
              ]}
            >
              <Ionicons name="information-circle" size={16} color={tokens.colors.info} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                Spending from a Savings account.
              </Text>
            </View>
          ) : null}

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
                Exceeds {selectedAccount.name} balance (
                {formatMinorAmount(selectedAccount.currentBalanceMinor, {
                  currencyCode: selectedAccount.currencyCode,
                })}
                ). Projected balance:{' '}
                {formatMinorAmount(selectedAccount.currentBalanceMinor - parsedAmountMinor, {
                  currencyCode: selectedAccount.currencyCode,
                })}
                .
              </Text>
            </View>
          ) : null}
        </View>

        <QuickDatePicker value={transactionDate} onChange={setTransactionDate} />

        {txType === 'income' ? (
          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              INCOME SOURCE / PAYER (OPTIONAL)
            </Text>
            <TextInput
              value={sourceName}
              onChangeText={setSourceName}
              placeholder="e.g. TechknowLK, Client Name, Bank Interest"
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
                tokens.typography.body,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurface,
                  borderRadius: tokens.radius.sm,
                  borderColor: tokens.colors.borderSubtle,
                },
              ]}
            />
          </View>
        ) : null}

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            {txType === 'income' ? 'TITLE / DESCRIPTION' : 'MERCHANT / TITLE'}
          </Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder={
              txType === 'income'
                ? 'e.g. December Salary (defaults to source/category)'
                : 'e.g. Keells Super (defaults to category)'
            }
            placeholderTextColor={tokens.colors.textMuted}
            style={[
              styles.input,
              tokens.typography.body,
              {
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.sm,
                borderColor: tokens.colors.borderSubtle,
              },
            ]}
          />
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            NOTES (OPTIONAL)
          </Text>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
            placeholder="Optional details..."
            placeholderTextColor={tokens.colors.textMuted}
            style={[
              styles.notesInput,
              tokens.typography.body,
              {
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.sm,
                borderColor: tokens.colors.borderSubtle,
              },
            ]}
          />
        </View>

        {txType === 'expense' ? (
          <View style={{ gap: tokens.spacing.xs }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: true }}
              onPress={() =>
                setReceiptToast('Receipt attachments will be available in a future update.')
              }
              style={[
                styles.receiptSlot,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: tokens.colors.borderStrong,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Ionicons name="attach-outline" size={20} color={tokens.colors.textMuted} />
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textSecondary, flex: 1 }]}>
                Attach Receipt
              </Text>
              <View
                style={[
                  styles.comingPill,
                  {
                    backgroundColor: tokens.colors.bgSurface,
                    borderColor: tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.full,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.35}
                  style={[tokens.typography.overline, { color: tokens.colors.textMuted, fontSize: 10 }]}
                >
                  Coming Soon
                </Text>
              </View>
            </Pressable>
            {receiptToast ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.info }]}>
                {receiptToast}
              </Text>
            ) : null}
          </View>
        ) : null}

        {mode === 'edit' && existingTransaction ? (
          <View style={{ gap: 4, paddingTop: 4 }}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
              Created: {existingTransaction.createdAt}
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
              Last Updated: {existingTransaction.updatedAt}
            </Text>
            {onRequestDelete ? (
              <DestructiveButton
                label="Delete Transaction"
                onPress={onRequestDelete}
                style={{ marginTop: tokens.spacing.sm }}
              />
            ) : null}
          </View>
        ) : null}

        {submitError ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: tokens.colors.expenseBg,
                borderColor: tokens.colors.expense,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <Ionicons name="alert-circle" size={18} color={tokens.colors.expense} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
              {submitError}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderTopColor: tokens.colors.borderSubtle,
            paddingBottom: Math.max(insets.bottom, tokens.spacing.lg),
          },
        ]}
      >
        <PrimaryButton
          label={
            mode === 'edit'
              ? 'Save Changes'
              : txType === 'income'
                ? 'Save Income'
                : 'Save Expense'
          }
          loading={isSubmitting}
          onPress={handleSave}
        />
      </View>

      <AccountPickerSheet
        visible={accountSheetOpen}
        title="Select Account"
        accounts={activeAccounts}
        selectedAccountId={selectedAccountId}
        onSelect={(acc) => setSelectedAccountId(acc.id)}
        onAddAccountPress={() => router.push('/accounts/new')}
        onClose={() => setAccountSheetOpen(false)}
      />

      <CategoryPickerSheet
        visible={categorySheetOpen}
        kind={txType}
        categories={categories}
        selectedCategoryId={selectedCategoryId}
        onSelect={(cat) => setSelectedCategoryId(cat.id)}
        onCreateCategory={createCategory}
        onClose={() => setCategorySheetOpen(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  segmentedTrack: { minHeight: 48, flexDirection: 'row', padding: 4, borderWidth: 1, gap: 4 },
  segmentedTab: { flex: 1, minHeight: 40, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  amountBox: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10,
  },
  amountInput: { flex: 1, paddingVertical: 10 },
  quickChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  quickChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerField: {
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  catIconDot: {
    width: 34,
    height: 34,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderWidth: 1 },
  input: { minHeight: 48, paddingHorizontal: 14, borderWidth: 1 },
  notesInput: {
    minHeight: 84,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    textAlignVertical: 'top',
  },
  receiptSlot: {
    minHeight: 52,
    borderWidth: 1,
    borderStyle: 'dashed',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  comingPill: { paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1 },
  stickyFooter: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
});