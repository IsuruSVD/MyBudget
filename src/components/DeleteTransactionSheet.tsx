import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/theme';
import type { Account, Transaction } from '@/types';
import { formatMinorAmount } from '@/utils';
import { BottomSheetModal } from './BottomSheetModal';
import { DestructiveButton, SecondaryButton } from './Buttons';

export interface DeleteTransactionSheetProps {
  visible: boolean;
  transaction: Transaction | null;
  account: Account | null;
  counterpartyAccount?: Account | null;
  isDeleting?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function DeleteTransactionSheet({
  visible,
  transaction,
  account,
  counterpartyAccount,
  isDeleting = false,
  onConfirm,
  onClose,
}: DeleteTransactionSheetProps) {
  const { tokens } = useTheme();

  if (!transaction) {
    return null;
  }

  const formattedAmount = formatMinorAmount(transaction.amountMinor, {
    currencyCode: transaction.currencyCode,
  });

  const typeLabel =
    transaction.type === 'income'
      ? 'Income'
      : transaction.type === 'expense'
        ? 'Expense'
        : 'Internal Transfer';

  const accountName = account?.name ?? 'account';
  const counterpartyName = counterpartyAccount?.name ?? 'linked account';

  let impactMessage = `Deletes this entry and reverses ${formattedAmount}.`;
  if (transaction.type === 'expense') {
    impactMessage = `Restores ${formattedAmount} to ${accountName}.`;
  } else if (transaction.type === 'income') {
    impactMessage = `Deducts ${formattedAmount} from ${accountName}.`;
  } else if (transaction.type === 'internal_transfer') {
    impactMessage = `Reverses ${formattedAmount} transfer between ${accountName} and ${counterpartyName}.`;
  }

  return (
    <BottomSheetModal
      visible={visible}
      title={`Delete ${typeLabel}?`}
      onClose={onClose}
      isSubmitting={isDeleting}
      maxHeight="60%"
      scrollable={false}
      footer={
        <View style={styles.footerRow}>
          <SecondaryButton
            label="Cancel"
            disabled={isDeleting}
            onPress={onClose}
            style={{ flex: 1 }}
          />
          <DestructiveButton
            label="Delete"
            loading={isDeleting}
            onPress={onConfirm}
            style={{ flex: 1 }}
          />
        </View>
      }
    >
      <View
        style={[
          styles.impactBox,
          {
            backgroundColor: tokens.colors.expenseBg,
            borderColor: tokens.colors.expense,
            borderRadius: tokens.radius.md,
            padding: tokens.spacing.md,
          },
        ]}
      >
        <Ionicons name="alert-circle" size={20} color={tokens.colors.expense} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
            {impactMessage}
          </Text>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            Account balances update immediately inside an atomic database transaction.
          </Text>
        </View>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  impactBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 1,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 12,
  },
});