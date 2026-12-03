import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PrimaryButton, ScreenShell, resolveCategoryIconName } from '@/components';
import { transactionRepository } from '@/db';
import { useAppStore } from '@/store';
import { getCategoryDisplayColor, getSelectedChipTextColor, useTheme } from '@/theme';
import type { MonthlyPeriodBucket, Transaction } from '@/types';
import {
  addMinor,
  formatDisplayDate,
  formatMinorAmount,
  formatMonthLabel,
  getMonthDateRange,
} from '@/utils';

export default function IncomeSummaryScreen() {
  const { tokens } = useTheme();
  const router = useRouter();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const categories = useAppStore((s) => s.categories);
  const accounts = useAppStore((s) => s.accounts);
  const recentTransactions = useAppStore((s) => s.recentTransactions);

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number | null>(now.getMonth() + 1);
  const [monthlyBuckets, setMonthlyBuckets] = useState<MonthlyPeriodBucket[]>([]);
  const [incomeEntries, setIncomeEntries] = useState<Transaction[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const loadIncomeSummary = useCallback(async () => {
    try {
      setLoadError(null);
      const buckets = await transactionRepository.getMonthlySummary({
        year,
        currencyCode: primaryCurrency,
      });
      setMonthlyBuckets(buckets);

      const range =
        selectedMonth !== null
          ? getMonthDateRange(year, selectedMonth)
          : { fromDate: `${year}-01-01`, toDate: `${year}-12-31` };

      const allRows: Transaction[] = [];
      let offset = 0;
      const pageSize = 1000;
      while (true) {
        const batch = await transactionRepository.list({
          type: 'income',
          currencyCode: primaryCurrency,
          fromDate: range.fromDate,
          toDate: range.toDate,
          limit: pageSize,
          offset,
        });
        allRows.push(...batch);
        if (batch.length < pageSize) break;
        offset += pageSize;
      }
      setIncomeEntries(allRows);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load income summary.');
    }
  }, [year, selectedMonth, primaryCurrency]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadIncomeSummary();
    });
    return () => {
      active = false;
    };
  }, [loadIncomeSummary, recentTransactions]);

  const yearlyIncomeMinor = useMemo(
    () => monthlyBuckets.reduce((acc, b) => addMinor(acc, b.totalIncomeMinor), 0),
    [monthlyBuckets],
  );

  const selectedPeriodIncomeMinor = useMemo(() => {
    if (selectedMonth === null) return yearlyIncomeMinor;
    const key = `${year}-${String(selectedMonth).padStart(2, '0')}`;
    return monthlyBuckets.find((b) => b.month === key)?.totalIncomeMinor ?? 0;
  }, [monthlyBuckets, selectedMonth, year, yearlyIncomeMinor]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    for (const tx of incomeEntries) {
      const key = tx.categoryId ?? 'uncategorized';
      totals.set(key, addMinor(totals.get(key) ?? 0, tx.amountMinor));
    }
    return Array.from(totals.entries())
      .map(([catId, amountMinor]) => ({
        category: categoryMap.get(catId) ?? null,
        catId,
        amountMinor,
      }))
      .sort((a, b) => b.amountMinor - a.amountMinor);
  }, [incomeEntries, categoryMap]);

  return (
    <ScreenShell
      title="Income Summary"
      subtitle="Monthly & Yearly Income (Transfers Excluded)"
      rightSlot={
        <Pressable
          accessibilityLabel="Add income"
          onPress={() => router.push({ pathname: '/transaction/new', params: { type: 'income' } })}
          style={[
            styles.addBtn,
            { backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.full },
          ]}
        >
          <Ionicons name="add" size={22} color={selectedTextColor} />
        </Pressable>
      }
    >
      <View
        style={[
          styles.yearBar,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.full,
            borderColor: tokens.colors.borderSubtle,
          },
        ]}
      >
        <Pressable
          accessibilityLabel="Previous year"
          onPress={() => setYear((y) => y - 1)}
          style={styles.yearStepBtn}
        >
          <Ionicons name="chevron-back" size={20} color={tokens.colors.textPrimary} />
        </Pressable>
        <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
          {year}
        </Text>
        <Pressable
          accessibilityLabel="Next year"
          disabled={year >= now.getFullYear()}
          onPress={() => setYear((y) => y + 1)}
          style={[styles.yearStepBtn, { opacity: year >= now.getFullYear() ? 0.35 : 1 }]}
        >
          <Ionicons name="chevron-forward" size={20} color={tokens.colors.textPrimary} />
        </Pressable>
      </View>

      <View
        style={[
          tokens.elevation.md,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.xl,
            padding: tokens.spacing.xl,
            gap: tokens.spacing.xs,
          },
        ]}
      >
        <Text style={[tokens.typography.overline, { color: tokens.colors.income }]}>
          {selectedMonth !== null
            ? `${formatMonthLabel(`${year}-${String(selectedMonth).padStart(2, '0')}`)} INCOME`
            : `${year} TOTAL INCOME`}
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={[tokens.typography.displayHero, { color: tokens.colors.income }]}
        >
          {formatMinorAmount(selectedPeriodIncomeMinor, {
            currencyCode: primaryCurrency,
            signMode: 'arithmetic',
            showDecimals,
            masked: balancesMasked,
          })}
        </Text>
        <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
          Full Year {year}:{' '}
          {formatMinorAmount(yearlyIncomeMinor, {
            currencyCode: primaryCurrency,
            showDecimals,
            masked: balancesMasked,
          })}{' '}
          • Internal transfers excluded
        </Text>
      </View>

      {loadError ? (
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
          <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary }]}>
            {loadError}
          </Text>
        </View>
      ) : null}

      <View style={{ gap: tokens.spacing.xs }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          Filter by Month
        </Text>
        <View style={styles.monthGrid}>
          <Pressable
            onPress={() => setSelectedMonth(null)}
            hitSlop={4}
            style={[
              styles.monthChip,
              {
                backgroundColor:
                  selectedMonth === null
                    ? tokens.colors.brandPrimarySoft
                    : tokens.colors.bgSurface,
                borderColor:
                  selectedMonth === null ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text
              style={[
                tokens.typography.caption,
                {
                  color: selectedMonth === null ? selectedTextColor : tokens.colors.textSecondary,
                  fontWeight: '600',
                },
              ]}
            >
              All {year}
            </Text>
          </Pressable>

          {monthlyBuckets.map((bucket, idx) => {
            const monthNum = idx + 1;
            const active = selectedMonth === monthNum;
            const shortLabel = formatMonthLabel(bucket.month).split(' ')[0] ?? bucket.month;
            return (
              <Pressable
                key={bucket.month}
                onPress={() => setSelectedMonth(monthNum)}
                hitSlop={4}
                style={[
                  styles.monthChip,
                  {
                    backgroundColor: active
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurface,
                    borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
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
                  {shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: tokens.spacing.sm }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          By Income Category
        </Text>
        {categoryBreakdown.length === 0 ? (
          <View
            style={[
              tokens.elevation.sm,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
                gap: tokens.spacing.sm,
              },
            ]}
          >
            <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
              No income recorded for this period yet.
            </Text>
            <PrimaryButton
              label="+ Add Income"
              onPress={() =>
                router.push({ pathname: '/transaction/new', params: { type: 'income' } })
              }
            />
          </View>
        ) : (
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
            {categoryBreakdown.map((item, idx) => {
              const colorToken = item.category?.colorToken ?? '#059669';
              return (
                <View
                  key={item.catId}
                  style={[
                    styles.row,
                    {
                      borderBottomWidth: idx < categoryBreakdown.length - 1 ? 1 : 0,
                      borderBottomColor: tokens.colors.borderSubtle,
                      paddingHorizontal: tokens.spacing.lg,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.iconDot,
                      {
                        backgroundColor: `${colorToken}24`,
                        borderColor: `${colorToken}55`,
                      },
                    ]}
                  >
                    <Ionicons
                      name={resolveCategoryIconName(item.category?.iconName)}
                      size={18}
                      color={getCategoryDisplayColor(colorToken, tokens.mode)}
                    />
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[tokens.typography.bodyMedium, { flex: 1, color: tokens.colors.textPrimary }]}
                  >
                    {item.category?.name ?? 'Uncategorized'}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[tokens.typography.monoAmountMd, { color: tokens.colors.income }]}
                  >
                    {formatMinorAmount(item.amountMinor, {
                      currencyCode: primaryCurrency,
                      signMode: 'arithmetic',
                      showDecimals,
                      masked: balancesMasked,
                    })}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {incomeEntries.length > 0 ? (
        <View style={{ gap: tokens.spacing.sm }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            Income Entries ({incomeEntries.length})
          </Text>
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
            {incomeEntries.map((tx, idx) => {
              const acc = accountMap.get(tx.accountId);
              const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : null;
              return (
                <Pressable
                  key={tx.id}
                  onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: tx.id } })}
                  style={({ pressed }) => [
                    styles.row,
                    {
                      backgroundColor: pressed ? tokens.colors.bgSurfaceMuted : tokens.colors.bgSurface,
                      borderBottomWidth: idx < incomeEntries.length - 1 ? 1 : 0,
                      borderBottomColor: tokens.colors.borderSubtle,
                      paddingHorizontal: tokens.spacing.lg,
                    },
                  ]}
                >
                  <View style={{ flex: 1, flexShrink: 1 }}>
                    <Text numberOfLines={1} style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                      {tx.title}
                    </Text>
                    <Text numberOfLines={1} style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                      {tx.sourceName ? `${tx.sourceName} • ` : ''}
                      {cat?.name ?? 'Income'} • {acc?.name ?? 'Account'} • {formatDisplayDate(tx.transactionDate)}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[tokens.typography.monoAmountMd, { color: tokens.colors.income }]}
                  >
                    {formatMinorAmount(tx.amountMinor, {
                      currencyCode: tx.currencyCode,
                      signMode: 'arithmetic',
                      showDecimals,
                      masked: balancesMasked,
                    })}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  addBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  yearBar: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    paddingHorizontal: 6,
  },
  yearStepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  banner: { borderWidth: 1 },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  monthChip: { minHeight: 44, paddingHorizontal: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  iconDot: {
    width: 36,
    height: 36,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});