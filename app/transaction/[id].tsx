import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  DeleteTransactionSheet,
  DestructiveButton,
  TransactionForm,
} from '@/components';
import { transactionRepository } from '@/db';
import { useAppStore } from '@/store';
import { useTheme } from '@/theme';
import type { Transaction } from '@/types';
import { formatDisplayDate, formatMinorAmount } from '@/utils';

export default function TransactionDetailScreen() {
  const { tokens } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const accounts = useAppStore((s) => s.accounts);
  const deleteTransaction = useAppStore((s) => s.deleteTransaction);

  const [transaction, setTransaction] = useState<Transaction | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (!id) return;
    let active = true;

    transactionRepository
      .getById(id)
      .then((tx) => {
        if (!active) return;
        setTransaction(tx);
        if (!tx) setLoadError('Transaction not found.');
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load transaction.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  const effectiveLoading = Boolean(id) && loading;
  const effectiveLoadError = !id ? 'Missing transaction ID.' : loadError;

  const account = useMemo(
    () => accounts.find((a) => a.id === transaction?.accountId) ?? null,
    [accounts, transaction?.accountId],
  );
  const counterpartyAccount = useMemo(
    () => accounts.find((a) => a.id === transaction?.counterpartyAccountId) ?? null,
    [accounts, transaction?.counterpartyAccountId],
  );

  const handleConfirmDelete = async () => {
    if (!transaction) return;
    setIsDeleting(true);
    try {
      await deleteTransaction(transaction.id);
      setDeleteOpen(false);
      router.back();
    } catch (err) {
      setDeleteOpen(false);
      setLoadError(err instanceof Error ? err.message : 'Failed to delete transaction.');
    } finally {
      setIsDeleting(false);
    }
  };

  if (effectiveLoading) {
    return (
      <View style={[styles.centerWrap, { backgroundColor: tokens.colors.bgCanvas }]}>
        <ActivityIndicator size="large" color={tokens.colors.brandPrimary} />
      </View>
    );
  }

  if (effectiveLoadError || !transaction) {
    return (
      <View style={[styles.centerWrap, { backgroundColor: tokens.colors.bgCanvas }]}>
        <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
          {loadError ?? 'Transaction not found.'}
        </Text>
      </View>
    );
  }

  if (transaction.type === 'internal_transfer') {
    const isDebit = transaction.transferLeg === 'debit';
    const fromName = isDebit ? account?.name ?? 'Source' : counterpartyAccount?.name ?? 'Source';
    const toName = isDebit ? counterpartyAccount?.name ?? 'Destination' : account?.name ?? 'Destination';

    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.colors.bgCanvas }}
        contentContainerStyle={{ padding: tokens.spacing.lg, gap: tokens.spacing.md }}
      >
        <View
          style={[
            styles.infoBanner,
            {
              backgroundColor: tokens.colors.infoBg,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.md,
            },
          ]}
        >
          <Ionicons name="swap-horizontal" size={20} color={tokens.colors.info} />
          <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
            Internal Transfer • Excluded from income & expense totals.
          </Text>
        </View>

        <View
          style={[
            tokens.elevation.md,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderRadius: tokens.radius.xl,
              padding: tokens.spacing.xl,
              gap: tokens.spacing.sm,
            },
          ]}
        >
          <Text style={[tokens.typography.overline, { color: tokens.colors.transfer }]}>
            INTERNAL TRANSFER
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[tokens.typography.displayHero, { color: tokens.colors.transfer }]}
          >
            {formatMinorAmount(transaction.amountMinor, {
              currencyCode: transaction.currencyCode,
              signMode: 'transfer',
            })}
          </Text>
          <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
            {fromName} → {toName}
          </Text>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            Date: {formatDisplayDate(transaction.transactionDate)} ({transaction.transactionDate})
          </Text>
          {transaction.notes ? (
            <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
              {transaction.notes}
            </Text>
          ) : null}
          <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted, marginTop: 6 }]}>
            Created: {transaction.createdAt}
          </Text>
        </View>

        <DestructiveButton label="Delete Internal Transfer" onPress={() => setDeleteOpen(true)} />

        <DeleteTransactionSheet
          visible={deleteOpen}
          transaction={transaction}
          account={account}
          counterpartyAccount={counterpartyAccount}
          isDeleting={isDeleting}
          onConfirm={handleConfirmDelete}
          onClose={() => setDeleteOpen(false)}
        />
      </ScrollView>
    );
  }

  return (
    <>
      <TransactionForm
        mode="edit"
        existingTransaction={transaction}
        onRequestDelete={() => setDeleteOpen(true)}
      />

      <DeleteTransactionSheet
        visible={deleteOpen}
        transaction={transaction}
        account={account}
        counterpartyAccount={counterpartyAccount}
        isDeleting={isDeleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1 },
});