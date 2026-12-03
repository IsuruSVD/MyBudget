import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { TransactionForm } from '@/components';

export default function NewTransactionScreen() {
  const params = useLocalSearchParams<{ type?: string; accountId?: string }>();
  const initialType = params.type === 'income' ? 'income' : 'expense';

  return (
    <TransactionForm
      mode="create"
      initialType={initialType}
      initialAccountId={params.accountId}
    />
  );
}