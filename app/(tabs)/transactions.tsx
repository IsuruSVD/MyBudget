import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  PrimaryButton,
  TransactionFilterSheet,
  countActiveFilters,
  createDefaultActivityFilter,
  resolveCategoryIconName,
  resolveDateRangeFromFilter,
  type ActivityFilterState,
} from '@/components';
import { transactionRepository } from '@/db';
import { useAppStore } from '@/store';
import { getCategoryDisplayColor, useTheme } from '@/theme';
import type { MinorAmount, Transaction } from '@/types';
import {
  addMinor,
  formatDisplayDate,
  formatMinorAmount,
  parseDecimalInputToMinor,
  subtractMinor,
} from '@/utils';

interface DateSection {
  date: string;
  label: string;
  dailyNetMinor: MinorAmount;
  items: Transaction[];
}

export default function ActivityScreen() {
  const { tokens } = useTheme();
  const router = useRouter();

  const accounts = useAppStore((s) => s.accounts);
  const categories = useAppStore((s) => s.categories);
  const recentTransactions = useAppStore((s) => s.recentTransactions);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const isDbReady = useAppStore((s) => s.isDbReady);

  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState<ActivityFilterState>(createDefaultActivityFilter);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [rows, setRows] = useState<Transaction[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const activeFilterCount = useMemo(() => countActiveFilters(filters), [filters]);

  const loadTransactions = useCallback(async () => {
    if (!isDbReady) return;
    try {
      setLoadError(null);
      const { fromDate, toDate } = resolveDateRangeFromFilter(filters);
      const dbRows = await transactionRepository.list({
        type: filters.type === 'all' ? undefined : filters.type,
        accountId: filters.accountId ?? undefined,
        categoryId:
          filters.type === 'internal_transfer' ? undefined : filters.categoryId ?? undefined,
        fromDate,
        toDate,
        limit: 500,
      });
      setRows(dbRows);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load activity.');
    }
  }, [isDbReady, filters]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadTransactions();
    });
    return () => {
      active = false;
    };
  }, [loadTransactions, recentTransactions]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let minMinor: number | null = null;
    let maxMinor: number | null = null;

    if (filters.minAmountText.trim().length > 0) {
      try {
        minMinor = parseDecimalInputToMinor(filters.minAmountText, primaryCurrency);
      } catch {
        minMinor = null;
      }
    }
    if (filters.maxAmountText.trim().length > 0) {
      try {
        maxMinor = parseDecimalInputToMinor(filters.maxAmountText, primaryCurrency);
      } catch {
        maxMinor = null;
      }
    }

    return rows.filter((tx) => {
      if (minMinor !== null && tx.amountMinor < minMinor) return false;
      if (maxMinor !== null && tx.amountMinor > maxMinor) return false;
      if (!q) return true;

      const catName = tx.categoryId ? categoryMap.get(tx.categoryId)?.name.toLowerCase() ?? '' : '';
      const accName = accountMap.get(tx.accountId)?.name.toLowerCase() ?? '';
      return (
        tx.title.toLowerCase().includes(q) ||
        (tx.notes?.toLowerCase().includes(q) ?? false) ||
        (tx.sourceName?.toLowerCase().includes(q) ?? false) ||
        catName.includes(q) ||
        accName.includes(q)
      );
    });
  }, [rows, searchQuery, filters.minAmountText, filters.maxAmountText, primaryCurrency, categoryMap, accountMap]);

  const summary = useMemo(() => {
    let incomeMinor = 0;
    let expenseMinor = 0;
    let transferVolumeMinor = 0;
    const seenTransferGroups = new Set<string>();

    for (const tx of filteredTransactions) {
      if (tx.type === 'income') {
        incomeMinor = addMinor(incomeMinor, tx.amountMinor);
      } else if (tx.type === 'expense') {
        expenseMinor = addMinor(expenseMinor, tx.amountMinor);
      } else if (tx.type === 'internal_transfer') {
        if (tx.transferGroupId) {
          if (!seenTransferGroups.has(tx.transferGroupId)) {
            seenTransferGroups.add(tx.transferGroupId);
            transferVolumeMinor = addMinor(transferVolumeMinor, tx.amountMinor);
          }
        } else if (tx.transferLeg === 'debit') {
          transferVolumeMinor = addMinor(transferVolumeMinor, tx.amountMinor);
        }
      }
    }

    return {
      incomeMinor,
      expenseMinor,
      netMinor: subtractMinor(incomeMinor, expenseMinor),
      transferVolumeMinor,
    };
  }, [filteredTransactions]);

  const sections = useMemo<DateSection[]>(() => {
    const map = new Map<string, DateSection>();
    for (const tx of filteredTransactions) {
      let sec = map.get(tx.transactionDate);
      if (!sec) {
        sec = {
          date: tx.transactionDate,
          label: formatDisplayDate(tx.transactionDate),
          dailyNetMinor: 0,
          items: [],
        };
        map.set(tx.transactionDate, sec);
      }
      sec.items.push(tx);
      if (tx.type === 'income') {
        sec.dailyNetMinor = addMinor(sec.dailyNetMinor, tx.amountMinor);
      } else if (tx.type === 'expense') {
        sec.dailyNetMinor = subtractMinor(sec.dailyNetMinor, tx.amountMinor);
      }
    }
    return Array.from(map.values());
  }, [filteredTransactions]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; onDismiss: () => void }> = [];
    if (filters.type !== 'all') {
      const label =
        filters.type === 'income'
          ? 'Income'
          : filters.type === 'expense'
            ? 'Expense'
            : 'Transfer';
      chips.push({
        key: 'type',
        label,
        onDismiss: () => setFilters((p) => ({ ...p, type: 'all' })),
      });
    }
    if (filters.datePreset !== 'all_time') {
      const label =
        filters.datePreset === 'this_month'
          ? 'This Month'
          : filters.datePreset === 'last_month'
            ? 'Last Month'
            : filters.datePreset === 'last_30_days'
              ? 'Last 30 Days'
              : `${filters.customFromDate || '...'} to ${filters.customToDate || '...'}`;
      chips.push({
        key: 'date',
        label,
        onDismiss: () =>
          setFilters((p) => ({
            ...p,
            datePreset: 'all_time',
            customFromDate: '',
            customToDate: '',
          })),
      });
    }
    if (filters.accountId) {
      chips.push({
        key: 'account',
        label: accountMap.get(filters.accountId)?.name ?? 'Account',
        onDismiss: () => setFilters((p) => ({ ...p, accountId: null })),
      });
    }
    if (filters.categoryId && filters.type !== 'internal_transfer') {
      chips.push({
        key: 'category',
        label: categoryMap.get(filters.categoryId)?.name ?? 'Category',
        onDismiss: () => setFilters((p) => ({ ...p, categoryId: null })),
      });
    }
    if (filters.minAmountText.trim() || filters.maxAmountText.trim()) {
      chips.push({
        key: 'amount',
        label: `${primaryCurrency} ${filters.minAmountText || '0'}–${filters.maxAmountText || '∞'}`,
        onDismiss: () => setFilters((p) => ({ ...p, minAmountText: '', maxAmountText: '' })),
      });
    }
    return chips;
  }, [filters, accountMap, categoryMap, primaryCurrency]);

  const resetAll = () => {
    setSearchQuery('');
    setFilters(createDefaultActivityFilter());
  };

  const isFiltered = activeFilterCount > 0 || searchQuery.trim().length > 0;

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.safeArea, { backgroundColor: tokens.colors.bgCanvas }]}
    >
      <View
        style={[
          styles.header,
          { borderBottomColor: tokens.colors.borderSubtle, paddingHorizontal: tokens.spacing.lg },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[tokens.typography.heading1, { color: tokens.colors.textPrimary }]}>
            Activity
          </Text>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            Income, Expense & Transfer Ledger
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Add expense"
          onPress={() => router.push({ pathname: '/transaction/new', params: { type: 'expense' } })}
          style={[
            styles.addBtn,
            { backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.full },
          ]}
        >
          <Ionicons
            name="add"
            size={22}
            color={tokens.mode === 'dark' ? tokens.colors.textPrimary : tokens.colors.brandPrimary}
          />
        </Pressable>
      </View>

      <View
        style={[
          styles.stickyControls,
          {
            backgroundColor: tokens.colors.bgCanvas,
            borderBottomColor: tokens.colors.borderSubtle,
            paddingHorizontal: tokens.spacing.lg,
          },
        ]}
      >
        <View style={styles.searchRow}>
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.md,
                borderColor: tokens.colors.borderSubtle,
              },
            ]}
          >
            <Ionicons name="search" size={18} color={tokens.colors.textMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search notes, merchant, category..."
              placeholderTextColor={tokens.colors.textMuted}
              style={[styles.searchInput, tokens.typography.body, { color: tokens.colors.textPrimary }]}
            />
            {searchQuery.length > 0 ? (
              <Pressable
                accessibilityLabel="Clear search"
                onPress={() => setSearchQuery('')}
                hitSlop={12}
              >
                <Ionicons name="close-circle" size={18} color={tokens.colors.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filter transactions"
            onPress={() => setFilterSheetOpen(true)}
            style={[
              styles.filterBtn,
              {
                backgroundColor:
                  activeFilterCount > 0
                    ? tokens.colors.brandPrimarySoft
                    : tokens.colors.bgSurfaceMuted,
                borderColor:
                  activeFilterCount > 0 ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={22}
              color={
                activeFilterCount > 0
                  ? tokens.mode === 'dark'
                    ? tokens.colors.textPrimary
                    : tokens.colors.brandPrimary
                  : tokens.colors.textPrimary
              }
            />
            {activeFilterCount > 0 ? (
              <View
                style={[
                  styles.countBadge,
                  { backgroundColor: tokens.colors.brandPrimary, borderRadius: tokens.radius.full },
                ]}
              >
                <Text style={[styles.countBadgeText, { color: tokens.colors.textOnBrand }]}>
                  {activeFilterCount}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        {activeChips.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipStrip}
          >
            {activeChips.map((chip) => (
              <Pressable
                key={chip.key}
                onPress={chip.onDismiss}
                hitSlop={6}
                style={[
                  styles.activeChip,
                  {
                    backgroundColor: tokens.colors.bgSurfaceElevated,
                    borderColor: tokens.colors.borderStrong,
                    borderRadius: tokens.radius.full,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  maxFontSizeMultiplier={1.35}
                  style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flexShrink: 1 }]}
                >
                  {chip.label}
                </Text>
                <Ionicons name="close" size={14} color={tokens.colors.textSecondary} />
              </Pressable>
            ))}
            <Pressable onPress={resetAll} hitSlop={8} style={styles.clearAllBtn}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                maxFontSizeMultiplier={1.35}
                style={[tokens.typography.caption, { color: tokens.colors.expense, fontWeight: '600' }]}
              >
                Clear All
              </Text>
            </Pressable>
          </ScrollView>
        ) : null}

        <View
          style={[
            styles.summaryStrip,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
            },
          ]}
        >
          <View style={styles.summaryCell}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Income
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[tokens.typography.monoAmountSm, { color: tokens.colors.income }]}
            >
              {formatMinorAmount(summary.incomeMinor, {
                currencyCode: primaryCurrency,
                signMode: 'arithmetic',
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>

          <View style={styles.summaryCell}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Expense
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[tokens.typography.monoAmountSm, { color: tokens.colors.expense }]}
            >
              {formatMinorAmount(-summary.expenseMinor, {
                currencyCode: primaryCurrency,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>

          <View style={styles.summaryCell}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Net
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[
                tokens.typography.monoAmountSm,
                {
                  color:
                    summary.netMinor > 0
                      ? tokens.colors.income
                      : summary.netMinor < 0
                        ? tokens.colors.expense
                        : tokens.colors.textPrimary,
                },
              ]}
            >
              {formatMinorAmount(summary.netMinor, {
                currencyCode: primaryCurrency,
                signMode: 'arithmetic',
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>
        </View>

        {summary.transferVolumeMinor > 0 ? (
          <View
            style={[
              styles.transferNotice,
              { backgroundColor: tokens.colors.transferBg, borderRadius: tokens.radius.sm },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Transferred:{' '}
              {formatMinorAmount(summary.transferVolumeMinor, {
                currencyCode: primaryCurrency,
                signMode: 'transfer',
                showDecimals,
                masked: balancesMasked,
              })}{' '}
              • Excluded from totals
            </Text>
          </View>
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: tokens.spacing.lg,
          gap: tokens.spacing.md,
          paddingBottom: tokens.spacing.xxxl,
        }}
      >
        {loadError ? (
          <View
            style={[
              styles.errorCard,
              {
                backgroundColor: tokens.colors.expenseBg,
                borderColor: tokens.colors.expense,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
              },
            ]}
          >
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              {loadError}
            </Text>
            <PrimaryButton label="Retry" onPress={loadTransactions} />
          </View>
        ) : sections.length === 0 ? (
          <View
            style={[
              tokens.elevation.sm,
              styles.emptyCard,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.xxl,
              },
            ]}
          >
            <View
              style={[
                styles.emptyIcon,
                { backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.full },
              ]}
            >
              <Ionicons
                name={isFiltered ? 'search-outline' : 'receipt-outline'}
                size={26}
                color={tokens.mode === 'dark' ? tokens.colors.textPrimary : tokens.colors.brandPrimary}
              />
            </View>
            <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
              {isFiltered ? 'No transactions match your filters' : 'No transactions yet'}
            </Text>
            <Text
              style={[
                tokens.typography.caption,
                { color: tokens.colors.textSecondary, textAlign: 'center' },
              ]}
            >
              {isFiltered
                ? 'Try clearing your search or switching your date, account, or type filters.'
                : 'Your income, expenses, and internal transfers will appear here.'}
            </Text>
            <PrimaryButton
              label={isFiltered ? 'Reset Filters' : '+ Add Expense'}
              onPress={
                isFiltered
                  ? resetAll
                  : () => router.push({ pathname: '/transaction/new', params: { type: 'expense' } })
              }
              style={{ width: '100%' }}
            />
          </View>
        ) : (
          sections.map((section) => (
            <View key={section.date} style={{ gap: tokens.spacing.xs }}>
              <View style={styles.sectionHeader}>
                <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                  {section.label}
                </Text>
                <Text
                  style={[
                    tokens.typography.monoAmountSm,
                    {
                      color:
                        section.dailyNetMinor > 0
                          ? tokens.colors.income
                          : section.dailyNetMinor < 0
                            ? tokens.colors.expense
                            : tokens.colors.textMuted,
                    },
                  ]}
                >
                  {formatMinorAmount(section.dailyNetMinor, {
                    currencyCode: primaryCurrency,
                    signMode: 'arithmetic',
                    showDecimals,
                    masked: balancesMasked,
                  })}
                </Text>
              </View>

              <View
                style={[
                  tokens.elevation.sm,
                  {
                    backgroundColor: tokens.colors.bgSurface,
                    borderRadius: tokens.radius.lg,
                    overflow: 'hidden',
                  },
                ]}
              >
                {section.items.map((tx, idx) => {
                  const isTransfer = tx.type === 'internal_transfer';
                  const isIncome = tx.type === 'income';
                  const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : null;
                  const acc = accountMap.get(tx.accountId);
                  const counterparty = tx.counterpartyAccountId
                    ? accountMap.get(tx.counterpartyAccountId)
                    : null;

                  const iconBg = isTransfer
                    ? tokens.colors.transferBg
                    : `${cat?.colorToken ?? '#64748B'}24`;
                  const iconColor = isTransfer
                    ? tokens.colors.transfer
                    : getCategoryDisplayColor(cat?.colorToken ?? '#64748B', tokens.mode);

                  const amountColor = isTransfer
                    ? tokens.colors.transfer
                    : isIncome
                      ? tokens.colors.income
                      : tokens.colors.expense;

                  const formattedAmt = isTransfer
                    ? formatMinorAmount(tx.amountMinor, {
                        currencyCode: tx.currencyCode,
                        signMode: 'transfer',
                        showDecimals,
                        masked: balancesMasked,
                      })
                    : formatMinorAmount(isIncome ? tx.amountMinor : -tx.amountMinor, {
                        currencyCode: tx.currencyCode,
                        signMode: 'arithmetic',
                        showDecimals,
                        masked: balancesMasked,
                      });

                  return (
                    <Pressable
                      key={tx.id}
                      onPress={() =>
                        router.push({ pathname: '/transaction/[id]', params: { id: tx.id } })
                      }
                      style={({ pressed }) => [
                        styles.txRow,
                        {
                          backgroundColor: pressed
                            ? tokens.colors.bgSurfaceMuted
                            : tokens.colors.bgSurface,
                          borderBottomWidth: idx < section.items.length - 1 ? 1 : 0,
                          borderBottomColor: tokens.colors.borderSubtle,
                          paddingHorizontal: tokens.spacing.lg,
                        },
                      ]}
                    >
                      <View style={[styles.txIconCircle, { backgroundColor: iconBg }]}>
                        <Ionicons
                          name={
                            isTransfer
                              ? 'swap-horizontal-outline'
                              : resolveCategoryIconName(cat?.iconName)
                          }
                          size={20}
                          color={iconColor}
                        />
                      </View>

                      <View style={{ flex: 1, flexShrink: 1 }}>
                        <Text
                          numberOfLines={1}
                          ellipsizeMode="tail"
                          style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}
                        >
                          {tx.title}
                        </Text>
                        <Text
                          numberOfLines={1}
                          ellipsizeMode="tail"
                          style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}
                        >
                          {isTransfer
                            ? `Transfer • Excluded from totals${acc ? ` • ${acc.name}` : ''}${counterparty ? ` ↔ ${counterparty.name}` : ''}`
                            : `${cat?.name ?? 'Uncategorized'} • ${acc?.name ?? 'Account'}`}
                        </Text>
                      </View>

                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                        style={[tokens.typography.monoAmountMd, { color: amountColor, maxWidth: 145 }]}
                      >
                        {formattedAmt}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <TransactionFilterSheet
        visible={filterSheetOpen}
        value={filters}
        accounts={accounts}
        categories={categories}
        currencyCode={primaryCurrency}
        onApply={setFilters}
        onClose={() => setFilterSheetOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    minHeight: 56,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    gap: 12,
  },
  addBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stickyControls: { paddingTop: 10, paddingBottom: 10, gap: 8, borderBottomWidth: 1 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchBox: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    gap: 8,
  },
  searchInput: { flex: 1, paddingVertical: 10 },
  filterBtn: {
    width: 48,
    height: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  countBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: { fontSize: 11, fontWeight: '700' },
  chipStrip: { gap: 8, paddingVertical: 2, alignItems: 'center' },
  activeChip: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  clearAllBtn: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' },
  summaryStrip: {
    flexDirection: 'row',
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 8,
  },
  summaryCell: { flex: 1, alignItems: 'center', gap: 2 },
  transferNotice: { paddingHorizontal: 10, paddingVertical: 6, alignItems: 'center' },
  errorCard: { borderWidth: 1, gap: 10 },
  emptyCard: { alignItems: 'center', gap: 10 },
  emptyIcon: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  txRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  txIconCircle: { width: 40, height: 40, borderRadius: 9999, alignItems: 'center', justifyContent: 'center' },
});